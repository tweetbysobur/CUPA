// Security assessment of one wallet network (Phases 5 and 6). Runs in the worker.
//
// 1. Retrieve provider data: address reputation, approvals, held tokens and
//    their contract flags, and on-chain allowances where Alchemy is configured.
// 2. Run the deterministic rules (rules.js). Every rule gives exactly one check.
// 3. Score the completed checks with the active scoring version. While v1 is
//    active, also score them with v2 as a hidden shadow for comparison (D-19).
// 4. Store evidence, checks, findings and the assessment in one transaction.
//
// Findings follow DATABASE_SCHEMA.md 9.2: one open finding per issue per
// wallet network. A later completed finding check updates it. A later
// completed no-issue check of the same target resolves it. An unavailable
// check never changes or resolves a finding.
import { randomUUID } from 'node:crypto';
import { approvalRef, approvalSpenderRisk, CHECKS, findingKey, heldTokenSecurity, solanaDelegateScan, solanaMintAuthority, solanaTokenDelegate, unavailableListCheck, walletAddressReputation } from './rules.js';
import { coverageOf } from './coverage.js';
import { activeEngine, loadVersion } from './scoring-registry.js';
import { stateFor } from './scoring-v2.js';

const SEVERITY_RANK = { informational: 0, low: 1, medium: 2, high: 3, critical: 4 };

export const ASSESSMENT_DEFAULTS = {
  maxTokensPerRun: 15,
  tokenConcurrency: 3,
  // Monitoring asks for an assessment after each check; this keeps provider use bounded.
  minIntervalMs: 60 * 60 * 1000,
  // While v1 is active, the same checks are also scored with this version and stored hidden beside the v1 result.
  // null turns the shadow off.
  shadowVersionId: 'v2-provisional',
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
// engineFor: resolves the scoring engine for a run. Production uses the active version. Tests may inject one.
// shadowEngineFor: resolves the shadow engine by version id. Tests may inject one.
export function createAssessor({ prisma, retrieval, options = {}, now = () => new Date(), log = null, notify = null, engineFor = activeEngine, shadowEngineFor = loadVersion }) {
  const o = { ...ASSESSMENT_DEFAULTS, ...options };

  // Provider data for one wallet network. Every failure stays an unavailable result.
  // v2: priced tokens first (by value), the rest in provider order. v1 keeps provider order.
  async function prioritise(held, wn, engine) {
    if (engine.engine !== 'v2') return { held, pricedFirst: false };
    try {
      const snap = await prisma.balanceSnapshot.findFirst({ where: { walletNetworkId: wn.id }, orderBy: { snapshotDate: 'desc' }, select: { items: { select: { contract: true, valueUsd: true } } } });
      const value = new Map((snap?.items ?? []).filter((i) => i.contract && i.valueUsd !== null).map((i) => [i.contract.toLowerCase(), Number(i.valueUsd)]));
      if (!value.size) return { held, pricedFirst: false };
      const v = (t) => value.get(String(t.contract).toLowerCase()) ?? -1;
      return { held: held.map((t, i) => ({ t, i })).sort((a, b) => v(b.t) - v(a.t) || a.i - b.i).map((x) => x.t), pricedFirst: true };
    } catch {
      return { held, pricedFirst: false };
    }
  }

  async function gather(target, wn, engine) {
    const evm = target.network.ecosystem === 'evm';
    const solana = target.network.ecosystem === 'solana';
    const [address, approvals, balances, tokenAccounts] = await Promise.all([
      retrieval.retrieve([target], 'address_security').then(first),
      evm ? retrieval.retrieve([target], 'approvals').then(first) : null,
      retrieval.retrieve([target], 'token_balances').then(first),
      solana ? retrieval.retrieve([target], 'token_accounts').then(first) : null,
    ]);

    let held = balances?.status !== 'unavailable' ? (balances?.data?.items ?? []).filter((t) => t.contract && t.rawAmount !== '0') : [];
    // Solana: when the balance provider fails, the on-chain token account read still names the held mints.
    if (solana && !held.length && tokenAccounts?.status === 'available') {
      held = [...new Map(tokenAccounts.data.items.filter((t) => t.rawAmount !== '0').map((t) => [t.mint, { contract: t.mint, rawAmount: t.rawAmount }])).values()];
    }
    const ordered = await prioritise(held, wn, engine);
    held = ordered.held;
    const tokens = held.slice(0, o.maxTokensPerRun).map((t) => t.contract);
    const openRefs = async (checkId) =>
      (await prisma.securityFinding.findMany({ where: { walletNetworkId: wn.id, status: 'open', findingKey: { startsWith: `${checkId}:` } }, select: { findingKey: true } })).map((f) => f.findingKey.split(':').slice(2).join(':'));
    const openDelegates = solana ? await openRefs(CHECKS.solanaTokenDelegate.id) : [];
    const openMints = solana ? await openRefs(CHECKS.solanaMintAuthority.id) : [];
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

    return { pricedFirst: ordered.pricedFirst, address, approvals, balances, held, tokens, tokenResults, listed, pairs, allowance, tokenAccounts, openDelegates, openMints };
  }

  // Solana: token account delegates and mint authorities, read on-chain. Accounts
  // and mints with an open finding are re-checked so a revoked delegate resolves it.
  function solanaChecks(target, g) {
    const ta = g.tokenAccounts;
    if (!ta || ta.status === 'unavailable') {
      return [
        unavailableListCheck(CHECKS.solanaTokenDelegate, target.address, ta, 'token_accounts'),
        unavailableListCheck(CHECKS.solanaMintAuthority, target.address, ta, 'token_accounts'),
      ];
    }
    const out = [solanaDelegateScan(target.address, ta)];
    const accounts = new Map(ta.data.items.map((a) => [a.tokenAccount, a]));
    const symbols = new Map((g.balances?.data?.items ?? []).map((t) => [t.contract, t.symbol ?? null]));
    const refs = new Set([...ta.data.items.filter((a) => (a.delegate && BigInt(a.delegatedAmount ?? '0') > 0n) || (a.closeAuthority && a.closeAuthority !== a.owner)).map((a) => a.tokenAccount), ...g.openDelegates]);
    for (const ref of refs) out.push(solanaTokenDelegate(ref, accounts.get(ref) ?? null, ta, { mintSymbol: symbols.get(accounts.get(ref)?.mint) ?? null }));
    const heldMints = new Set(ta.data.items.filter((a) => a.rawAmount !== '0').map((a) => a.mint));
    const mints = [...heldMints].slice(0, o.maxTokensPerRun * 4);
    for (const m of new Set([...mints, ...g.openMints])) {
      out.push(solanaMintAuthority(m, ta.data.mints?.[m] ?? null, ta, { held: heldMints.has(m) || ta.data.complete !== true, owner: target.address }));
    }
    return out;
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
    if (ecosystem === 'solana') checks.push(...solanaChecks(target, g));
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
    add('token_accounts', 'token_accounts', target.address, g.tokenAccounts);
    g.tokens.forEach((t, i) => add(`token:${t.toLowerCase()}`, 'token_security', t, g.tokenResults[i]));
    return rows;
  }

  function evidenceKeys(c) {
    if (c.checkId === CHECKS.walletAddressReputation.id) return ['address'];
    if (c.checkId === CHECKS.approvalSpenderRisk.id) return ['approvals', 'allowance'];
    if (c.checkId === CHECKS.solanaTokenDelegate.id || c.checkId === CHECKS.solanaMintAuthority.id) return ['token_accounts'];
    if (c.targetType === 'token') return [`token:${c.targetRef.toLowerCase()}`, 'balances'];
    return ['balances'];
  }

  // Open findings whose check did not complete in this run. Their original timestamps and status are kept.
  async function carriedFindings(wn, checks) {
    const covered = new Set(checks.filter((c) => c.status === 'completed').map((c) => findingKey(c, wn.networkId)));
    const open = await prisma.securityFinding.findMany({ where: { walletNetworkId: wn.id, status: 'open' } });
    const pending = open.filter((f) => !covered.has(f.findingKey));
    if (!pending.length) return [];
    const latest = await prisma.securityCheck.findMany({ where: { id: { in: pending.map((f) => f.latestCheckId) } } });
    const byId = new Map(latest.map((c) => [c.id, c]));
    return pending.flatMap((f) => {
      const c = byId.get(f.latestCheckId);
      if (!c || c.status !== 'completed') return [];
      return [{
        checkId: c.checkId, targetType: c.targetType, targetRef: c.targetRef, status: 'completed', outcome: f.classification, confidence: c.confidence,
        finding: { severity: f.severity, title: f.title }, detail: c.detail, securityCheckId: c.id, findingId: f.id,
        firstSeenAt: f.firstSeenAt, lastSeenAt: f.lastSeenAt, evidenceRetrievedAt: c.retrievedAt, providerId: null,
      }];
    });
  }

  // Shadow scoring (D-19 comparison). While v1 is active, the same checks are also scored with the shadow version.
  // The result is stored in the v1 assessment's explanation under `shadow`. It is never shown, never notifies, never
  // links checks and never changes the v1 score. Tokens keep the v1 order (v2 would put priced tokens first), so both
  // scores rest on exactly the same checks. A shadow failure leaves the v1 run as it is and records why it is missing.
  async function shadowScore(engine, wn, checks, { tokensSkipped, coverage, asOf }) {
    const versionId = o.shadowVersionId;
    if (!versionId || engine.engine !== 'v1' || engine.id === versionId) return null;
    try {
      const shadowEngine = await shadowEngineFor(prisma, versionId);
      const carried = shadowEngine.engine === 'v2' ? await carriedFindings(wn, checks) : [];
      const s = shadowEngine.score(checks, { tokensSkipped, carried, asOf });
      if (!s) return { scoringVersion: shadowEngine.id, score: null, category: null, state: 'not_assessed', tokenOrder: 'v1' };
      return {
        scoringVersion: shadowEngine.id,
        score: s.score,
        category: s.category,
        state: stateFor(s.score, coverage).state,
        tokenOrder: 'v1',
        explanation: { ...s.explanation, coverage },
      };
    } catch (err) {
      log?.warn?.({ walletNetworkId: wn.id, shadowVersion: versionId, errorName: err?.name ?? 'Error' }, 'shadow scoring skipped');
      return { scoringVersion: versionId, score: null, category: null, state: 'shadow_failed', error: err?.name === 'ScoringConfigurationError' ? 'version_not_runnable' : 'shadow_failed' };
    }
  }

  async function store(wn, target, g, checks, scored, startedAt, engine, carried, coverage, shadow = null) {
    const runId = randomUUID();
    const at = now();
    const evidence = evidenceFor(wn.networkId, target, g);
    const evidenceByKey = new Map(evidence.map((e) => [e.key, e.id]));
    const rows = checks;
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
            scoringVersionId: engine.id, explanation: { ...scored.explanation, ...(engine.engine === 'v2' ? { coverage } : {}), ...(shadow ? { shadow } : {}), startedAt: startedAt.toISOString() }, calculatedAt: at,
          },
        });
        const role = (c) => (c.status === 'unavailable' ? 'unavailable' : c.outcome === 'no_issue_detected' ? 'completed_no_issue' : 'contributing');
        const links = rows.map((c) => ({ riskAssessmentId: assessment.id, securityCheckId: c.id, networkId: wn.networkId, role: role(c) }));
        // v2: findings carried forward and still inside their window count as contributing, linked to their latest check.
        const counted = new Set((scored.explanation.contributions ?? []).filter((x) => x.carriedForward).map((x) => x.securityCheckId));
        for (const id of counted) links.push({ riskAssessmentId: assessment.id, securityCheckId: id, networkId: wn.networkId, role: 'contributing' });
        await tx.riskAssessmentCheck.createMany({ data: links, skipDuplicates: true });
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
      // An active version this code cannot run stops the assessment. It never falls back to another version.
      const engine = await engineFor(prisma);
      const g = await gather(target, wn, engine);
      const checks = evaluate(target, g).map((c) => ({ ...c, id: randomUUID() }));
      const tokensSkipped = Math.max(0, g.held.length - g.tokens.length);
      const carried = engine.engine === 'v2' ? await carriedFindings(wn, checks) : [];
      const coverage = coverageOf(checks, { tokensHeld: g.held.length, tokensChecked: g.tokens.length, tokenLimit: o.maxTokensPerRun, pricedFirst: g.pricedFirst });
      const scored = engine.score(checks, { tokensSkipped, carried, asOf: startedAt });
      const shadow = scored ? await shadowScore(engine, wn, checks, { tokensSkipped, coverage, asOf: startedAt }) : null;
      const result = await store(wn, target, g, checks, scored, startedAt, engine, carried, coverage, shadow);
      log?.info?.({ walletNetworkId, checks: result.checks, opened: result.opened.length, assessed: result.assessed }, 'security assessment stored');
      return { ...result, walletNetworkId, userId: wn.wallet.userId, networkId: wn.networkId };
    },
  };
}
