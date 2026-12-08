// Security assessment of one wallet network (Phases 5 and 6). Runs in the worker.
//
// 1. Retrieve provider data: address reputation, approvals, held tokens and
//    their contract flags, and on-chain allowances where Alchemy is configured.
// 2. Run the deterministic rules (rules.js). Every rule gives exactly one check.
// 3. Score the completed checks (scoring.js).
// 4. Store evidence, checks, findings and the assessment in one transaction.
//
// Findings follow DATABASE_SCHEMA.md 9.2: one open finding per issue per
// wallet network. A later completed finding check updates it. A later
// completed no-issue check of the same target resolves it. An unavailable
// check never changes or resolves a finding.
import { randomUUID } from 'node:crypto';
import { approvalRef, approvalSpenderRisk, CHECKS, findingKey, heldTokenSecurity, unavailableListCheck, walletAddressReputation } from './rules.js';
import { SCORING_V1, scoreChecks } from './scoring.js';

const SEVERITY_RANK = { informational: 0, low: 1, medium: 2, high: 3, critical: 4 };

export const ASSESSMENT_DEFAULTS = {
  maxTokensPerRun: 15,
  tokenConcurrency: 3,
  // Monitoring asks for an assessment after each check; this keeps provider use bounded.
  minIntervalMs: 60 * 60 * 1000,
};

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (i < items.length) {
        const k = i++;
        out[k] = await fn(items[k]);
      }
    }),
  );
  return out;
}

const first = (r) => r.networks[0];

// notify: optional (tx, { userId, walletNetwork, opened, escalated, resolved }) run inside the
// assessment transaction, so a stored change and its notification commit together.
export function createAssessor({ prisma, retrieval, options = {}, now = () => new Date(), log = null, notify = null }) {
  const o = { ...ASSESSMENT_DEFAULTS, ...options };

  // Provider data for one wallet network. Every failure stays an unavailable result.
  async function gather(target, wn) {
    const evm = target.network.ecosystem === 'evm';
    const [address, approvals, balances] = await Promise.all([
      retrieval.retrieve([target], 'address_security').then(first),
      evm ? retrieval.retrieve([target], 'approvals').then(first) : null,
      retrieval.retrieve([target], 'token_balances').then(first),
    ]);

    const held = balances?.status !== 'unavailable' ? (balances?.data?.items ?? []).filter((t) => t.contract && t.rawAmount !== '0') : [];
    const tokens = held.slice(0, o.maxTokensPerRun).map((t) => t.contract);
    const tokenResults = await mapLimit(tokens, o.tokenConcurrency, (address) =>
      retrieval.retrieve([{ network: target.network, address }], 'token_security').then(first),
    );

    // Approvals to check: every listed approval, plus the targets of open approval
    // findings that the provider no longer lists (so they are not resolved by absence).
    const listed = approvals?.status !== 'unavailable' ? (approvals?.data?.items ?? []) : [];
    const open = await prisma.securityFinding.findMany({
      where: { walletNetworkId: wn.id, status: 'open', findingKey: { startsWith: `${CHECKS.approvalSpenderRisk.id}:` } },
      select: { findingKey: true },
    });
    const pairs = new Map(listed.map((i) => [approvalRef(i.token.address, i.spender.address), { token: i.token.address, spender: i.spender.address }]));
    for (const f of open) {
      const ref = f.findingKey.split(':').slice(2).join(':');
      const [token, spender] = ref.split('|');
      if (token && spender && !pairs.has(ref)) pairs.set(ref, { token, spender });
    }
    const allowance = evm && pairs.size ? await retrieval.retrieve([target], 'allowance', { pairs: [...pairs.values()] }).then(first) : null;

    return { address, approvals, balances, held, tokens, tokenResults, listed, pairs, allowance };
  }

  function evaluate(target, g) {
    const checks = [walletAddressReputation(target.address, g.address)];
    const ecosystem = target.network.ecosystem;
    if (ecosystem === 'evm') {
      if (!g.approvals || g.approvals.status === 'unavailable') {
        // The approval list itself is unavailable: one unavailable check for the wallet.
        checks.push(unavailableListCheck(CHECKS.approvalSpenderRisk, target.address, g.approvals, 'approval_list'));
      }
      const byRef = new Map(g.listed.map((i) => [approvalRef(i.token.address, i.spender.address), i]));
      for (const [ref, pair] of g.pairs) {
        const read = g.allowance && g.allowance.status !== 'unavailable'
          ? { ...g.allowance, ...(g.allowance.data.items.find((x) => approvalRef(x.token, x.spender) === ref) ?? { rawAllowance: null }), blockRef: g.allowance.data.blockRef }
          : null;
        checks.push(approvalSpenderRisk(pair, byRef.get(ref) ?? null, read, g.approvals));
      }
    }
    if (!g.balances || g.balances.status === 'unavailable') {
      checks.push(unavailableListCheck(CHECKS.heldTokenSecurity, target.address, g.balances, 'token_inventory'));
    }
    g.tokens.forEach((t, i) => checks.push(heldTokenSecurity(t, g.tokenResults[i], { ecosystem })));
    return checks;
  }

  // Evidence rows: one per provider result used, so every check links to what it rests on.
  function evidenceFor(networkId, target, g) {
    const rows = [];
    const add = (key, capability, ref, r) => {
      if (!r || r.status === 'unavailable' || !r.data) return;
      rows.push({ key, id: randomUUID(), networkId, providerId: r.providerId, capability, targetRef: ref, retrievedAt: new Date(r.retrievedAt), data: r.data });
    };
    add('address', 'address_security', target.address, g.address);
    add('approvals', 'approvals', target.address, g.approvals);
    add('balances', 'token_balances', target.address, g.balances);
    add('allowance', 'allowance', target.address, g.allowance);
    g.tokens.forEach((t, i) => add(`token:${t.toLowerCase()}`, 'token_security', t, g.tokenResults[i]));
    return rows;
  }

  function evidenceKeys(c) {
    if (c.checkId === CHECKS.walletAddressReputation.id) return ['address'];
    if (c.checkId === CHECKS.approvalSpenderRisk.id) return ['approvals', 'allowance'];
    if (c.targetType === 'token') return [`token:${c.targetRef.toLowerCase()}`, 'balances'];
    return ['balances'];
  }

  async function store(wn, target, g, checks, scored, startedAt) {
    const runId = randomUUID();
    const at = now();
    const evidence = evidenceFor(wn.networkId, target, g);
    const evidenceByKey = new Map(evidence.map((e) => [e.key, e.id]));
    const rows = checks.map((c) => ({ ...c, id: randomUUID() }));
    const opened = [];
    const escalated = [];
    const resolved = [];

    await prisma.$transaction(async (tx) => {
      if (evidence.length) {
        await tx.evidence.createMany({ data: evidence.map(({ key, ...e }) => e) });
      }
      // Checks are created one by one in order so created_at is monotonic within the run.
      for (const c of rows) {
        await tx.securityCheck.create({
          data: {
            id: c.id, checkId: c.checkId, checkVersion: c.checkVersion, networkId: wn.networkId, targetType: c.targetType, targetRef: c.targetRef,
            walletNetworkId: wn.id, status: c.status, outcome: c.outcome, unavailableReason: c.unavailableReason, confidence: c.confidence,
            detail: c.detail ?? {}, retrievedAt: c.retrievedAt ? new Date(c.retrievedAt) : null, runKey: `${runId}:${c.checkId}:${c.targetType}:${c.targetRef}`,
          },
        });
      }
      const links = rows.flatMap((c) => evidenceKeys(c).filter((k) => evidenceByKey.has(k)).map((k) => ({ securityCheckId: c.id, evidenceId: evidenceByKey.get(k), networkId: wn.networkId })));
      if (links.length) await tx.securityCheckEvidence.createMany({ data: links, skipDuplicates: true });

      for (const c of rows.filter((x) => x.status === 'completed')) {
        const key = findingKey(c, wn.networkId);
        const existing = await tx.securityFinding.findFirst({ where: { findingKey: key, walletNetworkId: wn.id, status: 'open' } });
        if (c.outcome === 'no_issue_detected') {
          if (existing) {
            resolved.push(await tx.securityFinding.update({ where: { id: existing.id }, data: { status: 'resolved', resolvedAt: at, resolutionCheckId: c.id, updatedAt: at } }));
          }
          continue;
        }
        if (existing) {
          const updated = await tx.securityFinding.update({
            where: { id: existing.id },
            data: { latestCheckId: c.id, classification: c.outcome, severity: c.finding.severity, title: c.finding.title, uncertaintyNote: c.finding.uncertaintyNote, lastSeenAt: at, updatedAt: at },
          });
          if (SEVERITY_RANK[updated.severity] > SEVERITY_RANK[existing.severity]) escalated.push(updated);
        } else {
          const f = await tx.securityFinding.create({
            data: {
              findingKey: key, networkId: wn.networkId, walletNetworkId: wn.id, firstCheckId: c.id, latestCheckId: c.id, classification: c.outcome,
              severity: c.finding.severity, title: c.finding.title, uncertaintyNote: c.finding.uncertaintyNote, firstSeenAt: at, lastSeenAt: at,
            },
          });
          opened.push(f);
        }
      }

      if (notify && (opened.length || escalated.length || resolved.length)) {
        await notify(tx, { userId: wn.wallet.userId, walletNetwork: wn, opened, escalated, resolved });
      }

      if (scored) {
        const assessment = await tx.riskAssessment.create({
          data: {
            targetType: 'wallet', targetRef: target.address, networkId: wn.networkId, walletNetworkId: wn.id, score: scored.score, category: scored.category,
            scoringVersionId: SCORING_V1.id, explanation: { ...scored.explanation, startedAt: startedAt.toISOString() }, calculatedAt: at,
          },
        });
        const role = (c) => (c.status === 'unavailable' ? 'unavailable' : c.outcome === 'no_issue_detected' ? 'completed_no_issue' : 'contributing');
        await tx.riskAssessmentCheck.createMany({ data: rows.map((c) => ({ riskAssessmentId: assessment.id, securityCheckId: c.id, networkId: wn.networkId, role: role(c) })) });
      }
    });
    return { checks: rows.length, opened, escalated, resolved, assessed: Boolean(scored) };
  }

  return {
    /** Assess one wallet network. `force` skips the minimum interval (an explicit user request). */
    async assess({ walletNetworkId, force = false }) {
      const wn = await prisma.walletNetwork.findUnique({ where: { id: walletNetworkId }, include: { wallet: true, network: true } });
      if (!wn || wn.wallet.removedAt || !wn.monitoringSelected) return { skipped: 'missing' };
      if (!force) {
        const last = await prisma.riskAssessment.findFirst({ where: { walletNetworkId }, orderBy: { calculatedAt: 'desc' }, select: { calculatedAt: true } });
        if (last && now().getTime() - last.calculatedAt.getTime() < o.minIntervalMs) return { skipped: 'recent' };
      }
      const startedAt = now();
      const network = { id: wn.network.id, ecosystem: wn.network.ecosystem, chainId: wn.network.chainId === null ? null : Number(wn.network.chainId) };
      const target = { network, address: wn.wallet.address };
      const g = await gather(target, wn);
      const checks = evaluate(target, g);
      const scored = scoreChecks(checks, { tokensNotChecked: Math.max(0, g.held.length - g.tokens.length) });
      const result = await store(wn, target, g, checks, scored, startedAt);
      log?.info?.({ walletNetworkId, checks: result.checks, opened: result.opened.length, assessed: result.assessed }, 'security assessment stored');
      return { ...result, walletNetworkId, userId: wn.wallet.userId, networkId: wn.networkId };
    },
  };
}
