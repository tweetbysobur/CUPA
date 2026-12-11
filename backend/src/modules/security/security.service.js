// Security API service (Phases 5, 6 and 9). Runs in the API process and only reads,
// except for enqueueing an assessment the owner asked for.
//
// Every response keeps the three classes apart (PRD 8.3):
//   findings          confirmed findings and potential risks, from security_finding
//   unavailableChecks the unavailable checks linked to the latest assessment
//   score             from risk_assessment, never computed here
import { noopAudit } from '../audit/audit.js';
import { AuthenticationRequiredError, NotFoundError, ValidationError } from '../../utils/errors.js';
import { enqueueAssessment, securityAssessKey } from './jobs.js';
import { NOT_APPLICABLE_REASONS, stateFor } from './scoring-v2.js';
import { coverageNote } from './coverage.js';

const iso = (d) => d?.toISOString() ?? null;

function requireUser(auth) {
  if (!auth?.userId) throw new AuthenticationRequiredError();
  return auth.userId;
}

const SEVERITY_RANK = { critical: 0, high: 1, medium: 2, low: 3, informational: 4 };

export function findingDto(f, network = null, wallet = null) {
  return {
    id: f.id,
    networkId: f.networkId,
    networkName: network?.name ?? null,
    walletId: wallet?.id ?? null,
    walletLabel: wallet?.label ?? null,
    walletAddress: wallet?.address ?? null,
    classification: f.classification,
    severity: f.severity,
    title: f.title,
    uncertaintyNote: f.uncertaintyNote,
    status: f.status,
    checkId: f.findingKey.split(':')[0],
    targetType: f.findingKey.split(':')[1] ?? null,
    targetRef: f.findingKey.split(':').slice(2).join(':'),
    firstSeenAt: iso(f.firstSeenAt),
    lastSeenAt: iso(f.lastSeenAt),
    resolvedAt: iso(f.resolvedAt),
  };
}

function checkDto(c) {
  return {
    id: c.id,
    checkId: c.checkId,
    targetType: c.targetType,
    targetRef: c.targetRef,
    status: c.status,
    outcome: c.outcome,
    unavailableReason: c.unavailableReason,
    confidence: c.confidence,
    detail: c.detail,
    retrievedAt: iso(c.retrievedAt),
    createdAt: iso(c.createdAt),
  };
}

// The assessment as the API shows it. Every v1 field stays. D-19 adds engine, state, atLeast, coverage and contributions.
// An assessment made before coverage was recorded has no coverage. A zero score there is never shown as "no risk".
// Whether the stored assessment was made under the scoring version that is active now. A stored assessment is never
// rewritten, so after an activation the older ones stay as history and say so. activeVersion null means it could not be read.
export function versionCurrency(assessmentVersion, activeVersion) {
  if (!activeVersion) return { activeScoringVersion: null, isCurrentVersion: null, supersededByActiveVersion: null };
  const current = assessmentVersion === activeVersion;
  return { activeScoringVersion: activeVersion, isCurrentVersion: current, supersededByActiveVersion: !current };
}

export function assessmentDto(a, activeVersion) {
  // The shadow score (a second scoring version run for comparison, D-19) is internal. It never reaches the API,
  // the interface or the investigator.
  const e = { ...(a.explanation ?? {}) };
  delete e.shadow;
  const engine = e.engine ?? 'v1';
  const coverage = e.coverage ?? null;
  const st = coverage ? stateFor(a.score, coverage) : { state: a.score > 0 ? 'findings' : 'no_indicators_unknown_coverage', atLeast: null };
  return {
    id: a.id,
    score: a.score,
    category: a.category,
    scoringVersion: a.scoringVersionId,
    engine,
    provisional: e.provisional !== false,
    calculatedAt: iso(a.calculatedAt),
    ...versionCurrency(a.scoringVersionId, activeVersion),
    state: st.state,
    atLeast: st.atLeast,
    coverage,
    coverageNote: coverage ? coverageNote(coverage.level, coverage.tokens?.skipped ?? 0) : null,
    contributions: e.contributions ?? [],
    expiredContributions: e.expiredContributions ?? [],
    capApplied: e.capApplied ?? false,
    explanation: e,
  };
}

export function createSecurityService({ prisma, queue, audit = noopAudit }) {
  async function ownedWallet(userId, walletId) {
    const wallet = await prisma.wallet.findFirst({
      where: { id: walletId, userId, removedAt: null },
      include: { walletNetworks: { where: { monitoringSelected: true }, include: { network: true }, orderBy: [{ createdAt: 'asc' }, { networkId: 'asc' }] } },
    });
    if (!wallet) throw new NotFoundError('Wallet not found.');
    return wallet;
  }

  async function activeVersionId() {
    try {
      const row = await prisma.scoringActivation.findFirst({ orderBy: { seq: 'desc' }, select: { scoringVersionId: true } });
      return row?.scoringVersionId ?? null;
    } catch {
      return null;
    }
  }

  async function networkSummary(wn, activeVersion = null) {
    const assessment = await prisma.riskAssessment.findFirst({ where: { walletNetworkId: wn.id }, orderBy: { calculatedAt: 'desc' } });
    let checks = [];
    if (assessment) {
      const links = await prisma.riskAssessmentCheck.findMany({ where: { riskAssessmentId: assessment.id } });
      const byId = new Map(links.map((l) => [l.securityCheckId, l.role]));
      const rows = await prisma.securityCheck.findMany({ where: { id: { in: [...byId.keys()] } }, orderBy: { createdAt: 'asc' } });
      checks = rows.map((c) => ({ ...checkDto(c), role: byId.get(c.id) }));
    } else {
      // No assessment means no check completed. Show the latest run's checks so the
      // network reads as unavailable with reasons, not as never checked.
      const last = await prisma.securityCheck.findFirst({ where: { walletNetworkId: wn.id }, orderBy: { createdAt: 'desc' }, select: { runKey: true } });
      if (last) {
        const runId = last.runKey.split(':')[0];
        const rows = await prisma.securityCheck.findMany({ where: { walletNetworkId: wn.id, runKey: { startsWith: `${runId}:` } }, orderBy: { createdAt: 'asc' } });
        checks = rows.filter((c) => c.status === 'unavailable').map((c) => ({ ...checkDto(c), role: 'unavailable' }));
      }
    }
    const findings = await prisma.securityFinding.findMany({ where: { walletNetworkId: wn.id, status: 'open' }, orderBy: [{ lastSeenAt: 'desc' }] });
    const pending = await prisma.job.findFirst({ where: { dedupKey: { in: [securityAssessKey(wn.id), securityAssessKey(wn.id, true)] }, status: { in: ['pending', 'running'] } }, select: { status: true } });
    const unavailable = checks.filter((c) => c.role === 'unavailable');
    const notApplicable = unavailable.filter((c) => NOT_APPLICABLE_REASONS.has(c.unavailableReason));
    return {
      networkId: wn.networkId,
      name: wn.network.name,
      assessment: assessment && assessmentDto(assessment, activeVersion),
      findings: findings.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]).map((f) => findingDto(f, wn.network)),
      unavailableChecks: unavailable.filter((c) => !NOT_APPLICABLE_REASONS.has(c.unavailableReason)),
      notApplicableChecks: notApplicable,
      completedChecks: checks.filter((c) => c.role !== 'unavailable').length,
      assessmentPending: pending?.status ?? null,
    };
  }

  return {
    async walletSecurity(auth, walletId) {
      const wallet = await ownedWallet(requireUser(auth), walletId);
      const networks = [];
      const activeVersion = await activeVersionId();
      for (const wn of wallet.walletNetworks) networks.push(await networkSummary(wn, activeVersion));
      return { walletId, networks };
    },

    /** Queue a fresh assessment of every selected network. One pending job per network at most. */
    async requestAssessment(auth, walletId) {
      const wallet = await ownedWallet(requireUser(auth), walletId);
      if (!queue) throw new Error('security service needs a queue to request assessments');
      let queued = 0;
      for (const wn of wallet.walletNetworks) if (await enqueueAssessment(queue, wn.id, { force: true })) queued += 1;
      await audit.record({ action: 'security.assessment_requested', subjectUserId: wallet.userId, target: { type: 'wallet', id: walletId }, detail: { networks: wallet.walletNetworks.map((wn) => wn.networkId) } });
      return { walletId, queued, networks: wallet.walletNetworks.length };
    },

    /** One finding with its checks and the evidence they rest on (provenance). */
    async finding(auth, findingId) {
      const userId = requireUser(auth);
      if (!/^[0-9a-f-]{36}$/i.test(findingId ?? '')) throw new ValidationError('The finding id is invalid.', [{ field: 'findingId', code: 'INVALID_ID' }]);
      const f = await prisma.securityFinding.findUnique({ where: { id: findingId } });
      if (!f?.walletNetworkId) throw new NotFoundError('Finding not found.');
      const wn = await prisma.walletNetwork.findUnique({ where: { id: f.walletNetworkId }, include: { wallet: true, network: true } });
      if (!wn || wn.wallet.userId !== userId || wn.wallet.removedAt) throw new NotFoundError('Finding not found.');
      const ids = [f.firstCheckId, f.latestCheckId, f.resolutionCheckId].filter(Boolean);
      const checks = await prisma.securityCheck.findMany({ where: { id: { in: ids } } });
      const links = await prisma.securityCheckEvidence.findMany({ where: { securityCheckId: f.latestCheckId } });
      const evidence = await prisma.evidence.findMany({ where: { id: { in: links.map((l) => l.evidenceId) } } });
      return {
        finding: findingDto(f, wn.network, wn.wallet),
        checks: checks.map(checkDto),
        evidence: evidence.map((e) => ({ id: e.id, providerId: e.providerId, capability: e.capability, targetRef: e.targetRef, retrievedAt: iso(e.retrievedAt) })),
      };
    },

    /** Threat Centre: open findings across all the user's wallets, worst first. */
    async threats(auth, { status = 'open' } = {}) {
      const userId = requireUser(auth);
      if (!['open', 'resolved'].includes(status)) throw new ValidationError('Status must be open or resolved.', [{ field: 'status', code: 'INVALID_STATUS' }]);
      const wns = await prisma.walletNetwork.findMany({ where: { wallet: { userId, removedAt: null } }, include: { wallet: true, network: true } });
      const byId = new Map(wns.map((w) => [w.id, w]));
      const rows = wns.length
        ? await prisma.securityFinding.findMany({ where: { walletNetworkId: { in: [...byId.keys()] }, status }, orderBy: { lastSeenAt: 'desc' }, take: 200 })
        : [];
      const items = rows
        .map((f) => findingDto(f, byId.get(f.walletNetworkId).network, byId.get(f.walletNetworkId).wallet))
        .sort((a, b) => (status === 'open' ? SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] : 0));
      const counts = { critical: 0, high: 0, medium: 0, low: 0, informational: 0 };
      if (status === 'open') for (const i of items) counts[i.severity] += 1;
      return { status, counts, items };
    },
  };
}
