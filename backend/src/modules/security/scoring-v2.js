// Deterministic risk scoring, engine v2 (D-19, approved 9 December 2026, D23_SCORING_AUDIT.md section K).
// It sits beside scoring.js, which is not changed. v1 assessments stay loadable and keep their own explanation.
//
// What v2 keeps from v1: every weight and range (they come from the version's parameters, seeded with the v1 values).
// What v2 changes:
//   1. Findings are grouped by underlying issue (spender, delegate, token, token account, wallet), not by check.
//      One check can contribute to several groups and one group can hold several checks.
//   2. One severity per fact (FACTS), whatever source reported it.
//   3. Open findings that were not re-checked in this run are carried forward, with their original evidence time,
//      until they are resolved (a later completed check) or expire (carryForwardMaxAgeDays since last seen).
//   4. An assessment with no confirmed finding cannot be Critical. It caps at High.
//   5. Unavailable and not-applicable checks add and remove nothing. Coverage is a separate output (coverage.js).
// A model or a provider never sets or changes a score. The result depends only on the input, the parameters and `asOf`.
import { createHash } from 'node:crypto';
import { ADDRESS_FLAG_SEVERITY } from './rules.js';

const ORDER = ['informational', 'low', 'medium', 'high', 'critical'];
const rank = (s) => ORDER.indexOf(s);
const DAY = 86400000;

// One severity per fact. `source` says who reports the fact. Facts that two sources describe share one id.
const f = (severity, source, group) => ({ severity, source, group });
export const FACTS = {
  // Wallet address reputation (provider flags)
  ...Object.fromEntries(Object.entries(ADDRESS_FLAG_SEVERITY).map(([k, s]) => [`address:${k}`, f(s, 'provider', 'wallet')])),
  // Approvals (provider signals, on-chain allowance where read)
  spender_on_doubt_list: f('high', 'provider', 'spender'),
  spender_malicious_behavior: f('high', 'provider', 'spender'),
  spender_not_a_contract: f('medium', 'provider', 'spender'),
  unlimited_to_unverified_contract: f('low', 'provider', 'spender'),
  token_flagged_malicious: f('high', 'provider', 'token'),
  // Token facts, EVM (provider)
  is_honeypot: f('high', 'provider', 'token'),
  cannot_sell_all: f('high', 'provider', 'token'),
  is_airdrop_scam: f('high', 'provider', 'token'),
  owner_change_balance: f('high', 'provider', 'token'),
  hidden_owner: f('medium', 'provider', 'token'),
  can_take_back_ownership: f('medium', 'provider', 'token'),
  selfdestruct: f('medium', 'provider', 'token'),
  transfer_pausable: f('medium', 'provider', 'token'),
  slippage_modifiable: f('medium', 'provider', 'token'),
  high_buy_tax: f('medium', 'provider', 'token'),
  high_sell_tax: f('medium', 'provider', 'token'),
  is_blacklisted: f('low', 'provider', 'token'),
  trading_cooldown: f('low', 'provider', 'token'),
  // Token facts, Solana. Provider and on-chain names for the same fact are unified below (UNIFIED).
  permanent_delegate: f('high', 'either', 'token'),
  freeze_authority: f('low', 'either', 'token'),
  transfer_hook_upgradable: f('low', 'either', 'token'),
  transfer_fee_changeable: f('low', 'either', 'token'),
  closable: f('medium', 'provider', 'token'),
  transfers_paused: f('medium', 'on_chain', 'token'),
  transfers_pausable: f('low', 'on_chain', 'token'),
  new_accounts_frozen: f('low', 'on_chain', 'token'),
  // Solana token accounts (on-chain)
  delegate_covers_full_balance: f('medium', 'on_chain', 'delegate'),
  delegate_covers_part_of_balance: f('low', 'on_chain', 'delegate'),
  close_authority_not_owner: f('low', 'on_chain', 'token_account'),
};

// A provider name and an on-chain name for one fact map to one id, so they share a severity and a group.
export const UNIFIED = {
  freezable: 'freeze_authority',
  transfer_fee_upgradable: 'transfer_fee_changeable',
  balance_mutable_authority: 'permanent_delegate',
};

export const NOT_APPLICABLE_REASONS = new Set(['unsupported_capability', 'unsupported_network', 'unsupported_asset']);

const lower = (x) => (typeof x === 'string' ? x.toLowerCase() : x);

// The factors one completed finding check reports, each with its group key. Falls back to one factor per check
// when the stored detail does not list its risks (older rows), so nothing that was scored before is lost.
export function factorsOf(check) {
  const d = check.detail ?? {};
  const sev = check.finding?.severity ?? 'informational';
  const out = [];
  const add = (fact, group, key, fallbackSeverity) => {
    const known = FACTS[fact];
    out.push({ fact, groupKey: `${group}:${key}`, severity: known?.severity ?? fallbackSeverity ?? sev, source: known?.source ?? 'provider' });
  };
  const ref = check.targetRef;
  if (check.checkId === 'wallet_address_reputation' && Array.isArray(d.flagged) && d.flagged.length) {
    for (const flag of d.flagged) add(`address:${flag}`, 'wallet', ref);
  } else if (check.checkId === 'approval_spender_risk' && Array.isArray(d.risks) && d.risks.length) {
    const [token, spender] = String(ref).split('|');
    for (const r of d.risks) add(r, r === 'token_flagged_malicious' ? 'token' : 'spender', r === 'token_flagged_malicious' ? token : spender);
  } else if (check.checkId === 'held_token_security' && Array.isArray(d.risks) && d.risks.length) {
    for (const r of d.risks) add(UNIFIED[r] ?? r, 'token', ref);
  } else if (check.checkId === 'solana_mint_authority' && Array.isArray(d.risks) && d.risks.length) {
    for (const r of d.risks) add(UNIFIED[r] ?? r, 'token', ref);
  } else if (check.checkId === 'solana_token_delegate' && Array.isArray(d.risks) && d.risks.length) {
    for (const r of d.risks) {
      if (r === 'close_authority_not_owner') add(r, 'token_account', ref);
      else add(r, 'delegate', d.delegate ?? ref);
    }
  } else {
    out.push({ fact: `check:${check.checkId}`, groupKey: `${check.targetType}:${ref}`, severity: sev, source: 'provider' });
  }
  return out;
}

// Parameters must satisfy the same invariants as the database function scoring_parameters_error.
export function parametersError(p, ranges) {
  if (!p || typeof p !== 'object') return 'parameters must be an object';
  if (p.engine !== 'v2') return 'engine must be v2';
  const whole = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  if (!whole(p.extraPerGroup, 0, 5)) return 'extraPerGroup must be 0 to 5';
  if (!whole(p.extraMax, 0, 15)) return 'extraMax must be 0 to 15';
  if (!whole(p.lowConfidencePenalty, 0, 10)) return 'lowConfidencePenalty must be 0 to 10';
  if (!whole(p.carryForwardMaxAgeDays, 1, 365)) return 'carryForwardMaxAgeDays must be 1 to 365';
  if (p.potentialOnlyCap !== 'high') return 'potentialOnlyCap must be high';
  if (!['any_confirmed', 'confirmed_critical'].includes(p.criticalRequires)) return 'criticalRequires is not recognised';
  const sorted = [...(ranges ?? [])].sort((a, b) => a.min - b.min);
  let next = 0;
  for (const r of sorted) {
    if (r.min !== next || r.max < r.min) return 'ranges must cover 0 to 100 with no gap or overlap';
    next = r.max + 1;
  }
  if (next !== 101 || sorted.length !== 5 || new Set(sorted.map((r) => r.category)).size !== 5) return 'ranges must cover 0 to 100 with no gap or overlap';
  const byCat = Object.fromEntries(sorted.map((r) => [r.category, r]));
  let prev = -1;
  for (const c of ORDER) {
    const b = p.basePoints?.[c];
    if (!whole(b, 0, 100)) return `basePoints.${c} must be a whole number`;
    if (b <= prev) return 'base points must strictly increase';
    prev = b;
    const r = byCat[c];
    if (!r) return 'all five categories need a range';
    if (c === 'informational') {
      if (b !== 0 || r.min !== 0 || r.max !== 0) return 'informational must be 0 only';
    } else {
      if (b < r.min || b + p.extraMax > r.max) return `${c}: base plus extra maximum must stay inside its range`;
      if (b - p.lowConfidencePenalty < r.min) return `${c}: base minus the low-confidence penalty must stay inside its range`;
    }
  }
  if (byCat.critical.min < 80) return 'the critical range must start at 80 or higher';
  return null;
}

export function parametersDigest(p) {
  const canon = (v) => (Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])])) : v);
  return createHash('sha256').update(JSON.stringify(canon(p))).digest('hex').slice(0, 16);
}

const categoryOf = (score, ranges) => {
  const r = ranges.find((x) => score >= x.min && score <= x.max);
  if (!r) throw new Error(`score ${score} has no category`);
  return r.category;
};

/**
 * @param checks   check records of this run (completed and unavailable), as rules.js returns them
 * @param carried  open findings from earlier runs whose check was not completed this run. Each is a check-like record
 *                 { checkId, targetType, targetRef, outcome, confidence, finding:{severity}, detail, securityCheckId,
 *                   findingId, firstSeenAt, lastSeenAt, evidenceRetrievedAt, providerId }
 * @param options  { parameters, ranges:[{category,min,max}], versionId, asOf: Date }
 * @returns null when no check completed and nothing is carried forward, otherwise { score, category, explanation }
 */
export function scoreV2(checks, carried, { parameters, ranges, versionId, asOf, tokensSkipped = 0 }) {
  const problem = parametersError(parameters, ranges);
  if (problem) throw new Error(`scoring version ${versionId} is invalid: ${problem}`);
  const completed = checks.filter((c) => c.status === 'completed');
  const unavailable = checks.filter((c) => c.status !== 'completed');
  const notApplicable = unavailable.filter((c) => NOT_APPLICABLE_REASONS.has(c.unavailableReason));
  const unavailableOnly = unavailable.filter((c) => !NOT_APPLICABLE_REASONS.has(c.unavailableReason));
  const asOfMs = asOf.getTime();
  const maxAgeMs = parameters.carryForwardMaxAgeDays * DAY;

  const live = completed.filter((c) => c.outcome === 'confirmed_finding' || c.outcome === 'potential_risk');
  const carriedLive = [];
  const expired = [];
  for (const c of carried ?? []) {
    const age = asOfMs - new Date(c.lastSeenAt).getTime();
    (age > maxAgeMs ? expired : carriedLive).push(c);
  }
  // Nothing completed and nothing still counting (an expired finding does not count): no assessment, as in v1.
  // The expired finding stays open and listed. It is just not scored.
  if (completed.length === 0 && carriedLive.length === 0) return null;

  const pointsFor = (cls, severity, confidence) => {
    const base = parameters.basePoints[severity];
    const penalty = cls === 'potential' && confidence === 'low' ? parameters.lowConfidencePenalty : 0;
    return Math.max(base - penalty, severity === 'informational' ? 0 : 1);
  };

  // One entry per factor. Group keys decide what counts once.
  const entries = [];
  for (const c of [...live, ...carriedLive]) {
    const cls = c.outcome === 'confirmed_finding' ? 'confirmed' : 'potential';
    for (const fx of factorsOf(c)) {
      entries.push({
        groupKey: fx.groupKey, fact: fx.fact, severity: fx.severity, source: fx.source, cls, confidence: c.confidence ?? null,
        points: pointsFor(cls, fx.severity, c.confidence), check: c,
      });
    }
  }
  const byGroup = new Map();
  for (const e of entries) {
    const g = byGroup.get(e.groupKey) ?? [];
    g.push(e);
    byGroup.set(e.groupKey, g);
  }
  const better = (a, b) => a.points - b.points || (a.cls === 'confirmed' ? 1 : 0) - (b.cls === 'confirmed' ? 1 : 0) || (a.fact < b.fact ? 1 : -1);
  const ranked = [...byGroup.entries()]
    .map(([groupKey, list]) => {
      const sorted = [...list].sort((a, b) => better(b, a));
      return { groupKey, top: sorted[0], facts: sorted.map((e) => ({ fact: e.fact, severity: e.severity, classification: e.cls, source: e.source, checkId: e.check.checkId })) };
    })
    .sort((a, b) => b.top.points - a.top.points || (a.groupKey < b.groupKey ? -1 : 1));

  const range = (cat) => ranges.find((r) => r.category === cat);
  let score = 0;
  let extra = 0;
  let uncapped = 0;
  let capApplied = false;
  if (ranked.length) {
    const top = ranked[0].top;
    const capMax = range(categoryOf(top.points, ranges)).max;
    extra = Math.min(parameters.extraMax, parameters.extraPerGroup * (ranked.length - 1));
    score = Math.min(top.points + extra, capMax);
    uncapped = score;
    extra = score - top.points;
    // Critical needs a confirmed finding. Without one the score stops at the top of the High range.
    const confirmed = ranked.flatMap((g) => g.facts.filter((x) => x.classification === 'confirmed'));
    const criticalMin = range('critical').min;
    const lifted = parameters.criticalRequires === 'confirmed_critical'
      ? ranked.some((g) => g.top.cls === 'confirmed' && g.top.points >= criticalMin)
      : confirmed.length > 0;
    const highMax = range(parameters.potentialOnlyCap).max;
    if (!lifted && score > highMax) {
      score = highMax;
      capApplied = true;
    }
  }
  const category = categoryOf(score, ranges);
  const evidenceOf = (c) => ({ providerId: c.providerId ?? null, retrievedAt: (c.evidenceRetrievedAt ?? c.retrievedAt) ? new Date(c.evidenceRetrievedAt ?? c.retrievedAt).toISOString() : null });
  const contribution = (g, i) => {
    const e = g.top;
    const c = e.check;
    return {
      group: g.groupKey,
      factor: e.fact,
      facts: g.facts,
      checkId: c.checkId,
      securityCheckId: c.securityCheckId ?? c.id ?? null,
      targetRef: c.targetRef,
      classification: e.cls === 'confirmed' ? 'confirmed_finding' : 'potential_risk',
      severity: e.severity,
      confidence: e.confidence,
      points: e.points,
      counted: i === 0 ? 'base' : 'extra',
      evidenceSource: e.source,
      ...evidenceOf(c),
      carriedForward: c.lastSeenAt ? { findingId: c.findingId ?? null, firstSeenAt: new Date(c.firstSeenAt).toISOString(), lastSeenAt: new Date(c.lastSeenAt).toISOString(), status: 'open' } : false,
    };
  };
  const expiredOut = expired.map((c) => ({
    checkId: c.checkId, securityCheckId: c.securityCheckId ?? null, targetRef: c.targetRef, severity: c.finding?.severity ?? null,
    classification: c.outcome, lastSeenAt: new Date(c.lastSeenAt).toISOString(), firstSeenAt: new Date(c.firstSeenAt).toISOString(), findingId: c.findingId ?? null,
    ...evidenceOf(c), status: 'open', reason: `Not re-checked for more than ${parameters.carryForwardMaxAgeDays} days, so it no longer counts toward the score. It is still open.`,
  }));
  const contributions = ranked.map(contribution);
  const worst = contributions.reduce((w, c) => (rank(c.severity) > rank(w) ? c.severity : w), 'informational');
  return {
    score,
    category,
    explanation: {
      engine: 'v2',
      scoringVersion: versionId,
      parametersDigest: parametersDigest(parameters),
      provisional: true,
      asOf: asOf.toISOString(),
      contributions,
      expiredContributions: expiredOut,
      carriedForwardCount: contributions.filter((c) => c.carriedForward).length,
      correlatedDuplicates: entries.length - ranked.length,
      extraPoints: extra,
      capApplied,
      uncappedScore: capApplied ? uncapped : null,
      completedNoIssue: completed.length - live.length,
      unavailableChecks: unavailableOnly.length,
      notApplicableChecks: notApplicable.length,
      tokensNotChecked: tokensSkipped,
      worstSeverity: worst,
      note: score === 0 ? 'Completed checks found no risk indicators. This is not a guarantee of safety. See the coverage and the unavailable checks.' : null,
    },
  };
}

// The user-facing state of an assessment, from the score and the coverage level (D-19 decision 6).
export function stateFor(score, coverage) {
  const full = coverage?.level === 'full';
  if (score > 0) return { state: 'findings', atLeast: !full };
  return { state: full ? 'no_indicators_full' : 'no_indicators_partial', atLeast: false };
}

export { lower };
