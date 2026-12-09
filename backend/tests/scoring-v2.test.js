// D-19 scoring: the labelled scenario set (D23_SCORING_AUDIT.md section I) run through v1 and v2, plus engine, coverage
// and configuration unit tests. Unit level only: no database, no provider. DB and role tests are in tests/db/.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { SCORING_V1, scoreChecks, categoryFor } from '../src/modules/security/scoring.js';
import { FACTS, factorsOf, parametersDigest, parametersError, scoreV2, stateFor } from '../src/modules/security/scoring-v2.js';
import { classify, coverageNote, coverageOf } from '../src/modules/security/coverage.js';
import { guardExplanation } from '../src/modules/investigator/guard.js';

const fx = JSON.parse(readFileSync(new URL('./fixtures/scoring-scenarios.json', import.meta.url), 'utf8'));
const RANGES = fx.ranges.map(([category, min, max]) => ({ category, min, max }));
const PARAMS = {
  engine: 'v2', basePoints: { informational: 0, low: 20, medium: 45, high: 65, critical: 85 }, extraPerGroup: 3, extraMax: 10,
  lowConfidencePenalty: 5, potentialOnlyCap: 'high', criticalRequires: 'any_confirmed', carryForwardMaxAgeDays: 30,
};
const ASOF = new Date('2026-12-09T12:00:00Z');
const KIND = {
  address: ['wallet_address_reputation', 'wallet'], approval: ['approval_spender_risk', 'approval'], token: ['held_token_security', 'token'],
  delegate: ['solana_token_delegate', 'token_account'], mint: ['solana_mint_authority', 'token'],
};

let seq = 0;
function build(spec) {
  const [checkId, targetType] = KIND[spec.k];
  const base = { id: `c${++seq}`, checkId, checkVersion: 1, targetType, targetRef: spec.ref, retrievedAt: ASOF.toISOString(), providerId: 'fake' };
  if (spec.unavailable) return { ...base, status: 'unavailable', outcome: null, unavailableReason: spec.unavailable, confidence: null, detail: {} };
  const detail = { risks: spec.risks ?? [], flagged: spec.flagged ?? [], delegate: spec.delegate };
  return {
    ...base, status: 'completed', outcome: spec.o, unavailableReason: null, confidence: spec.c,
    finding: spec.o === 'no_issue_detected' ? null : { severity: spec.s, title: 't' }, detail,
  };
}
function expand(sc) {
  const checks = (sc.checks ?? []).map(build);
  if (sc.gen) {
    for (let i = 0; i < sc.gen.count; i++) {
      checks.push(build({ k: sc.gen.k, ref: `${sc.gen.prefix ?? 'G'}${i}`, o: sc.gen.o, c: sc.gen.c, s: sc.gen.s, risks: [sc.gen.risk] }));
    }
  }
  const carried = (sc.carried ?? []).map((s) => {
    const c = build(s);
    const last = new Date(ASOF.getTime() - (s.daysAgo ?? 1) * 86400000);
    return { ...c, securityCheckId: c.id, findingId: `f-${c.id}`, firstSeenAt: new Date(last.getTime() - 86400000), lastSeenAt: last, evidenceRetrievedAt: last };
  });
  return { checks, carried };
}
const runV1 = (checks) => scoreChecks(checks);
const runV2 = (checks, carried) => scoreV2(checks, carried, { parameters: PARAMS, ranges: RANGES, versionId: 'v2-provisional', asOf: ASOF });

for (const sc of fx.scenarios) {
  test(`scenario ${sc.id}: ${sc.label}`, () => {
    const { checks, carried } = expand(sc);
    const v1 = runV1(checks);
    if (sc.expect.v1 === null) assert.equal(v1, null, 'v1');
    else assert.deepEqual([v1.score, v1.category], sc.expect.v1, 'v1');
    const v2 = runV2(checks, carried);
    if (sc.expect.v2 === null) {
      assert.equal(v2, null, 'v2');
      return;
    }
    assert.deepEqual([v2.score, v2.category], sc.expect.v2, 'v2');
    assert.equal(v2.explanation.engine, 'v2');
    assert.equal(v2.explanation.scoringVersion, 'v2-provisional');
    if (sc.expect.cap) assert.equal(v2.explanation.capApplied, true);
    if (sc.expect.carriedForward !== undefined) assert.equal(v2.explanation.carriedForwardCount, sc.expect.carriedForward);
    if (sc.expect.expired !== undefined) assert.equal(v2.explanation.expiredContributions.length, sc.expect.expired);
    if (sc.expect.notApplicable !== undefined) assert.equal(v2.explanation.notApplicableChecks, sc.expect.notApplicable);
    const cov = coverageOf(checks, { tokensHeld: checks.filter((c) => c.checkId === 'held_token_security').length, tokensChecked: checks.filter((c) => c.checkId === 'held_token_security' && c.status === 'completed').length + checks.filter((c) => c.checkId === 'held_token_security' && c.status !== 'completed').length });
    if (sc.expect.coverage) assert.equal(cov.level, sc.expect.coverage, 'coverage');
    if (sc.expect.state) {
      const st = stateFor(v2.score, cov);
      assert.equal(st.state, sc.expect.state);
      if (sc.expect.atLeast !== undefined) assert.equal(st.atLeast, sc.expect.atLeast);
    }
  });
}

test('the scenario set is labelled and its approval is recorded as pending', () => {
  assert.equal(fx.approval.status, 'pending');
  // T27 asks for 30 or more scenarios labelled by the calibration owner. This set is engineering-labelled and smaller, so T27 stays open.
  assert.ok(fx.scenarios.length >= 27, `${fx.scenarios.length} scenarios`);
  assert.ok(fx.scenarios.length < 30, 'update the T27 status in the docs when the set reaches 30');
});

test('T22 boundaries and T23 reachable maxima', () => {
  const at = (s) => categoryFor(s, SCORING_V1);
  assert.deepEqual([0, 1, 34, 35, 59, 60, 79, 80, 100].map(at), ['informational', 'low', 'low', 'medium', 'medium', 'high', 'high', 'critical', 'critical']);
  const many = (sev, risk, k = 'token', o = 'confirmed_finding') => Array.from({ length: 11 }, (_, i) => build({ k, ref: `X${i}`, o, c: 'high', s: sev, risks: [risk] }));
  for (const [sev, risk, max, cat] of [['low', 'is_blacklisted', 30, 'low'], ['medium', 'hidden_owner', 55, 'medium'], ['high', 'is_honeypot', 75, 'high']]) {
    const r = runV2(many(sev, risk), []);
    assert.deepEqual([r.score, r.category], [max, cat]);
  }
  const crit = runV2([...many('low', 'is_blacklisted'), build({ k: 'address', ref: 'W', o: 'confirmed_finding', c: 'high', s: 'critical', flagged: ['sanctioned'] })], []);
  assert.deepEqual([crit.score, crit.category], [95, 'critical']);
});

test('T24 parameter validation rejects every unsafe change and accepts v2', () => {
  assert.equal(parametersError(PARAMS, RANGES), null);
  const bad = [
    [{ ...PARAMS, engine: 'v1' }, /engine/], [{ ...PARAMS, extraMax: 99 }, /extraMax/], [{ ...PARAMS, extraPerGroup: -1 }, /extraPerGroup/],
    [{ ...PARAMS, lowConfidencePenalty: 11 }, /lowConfidencePenalty/], [{ ...PARAMS, carryForwardMaxAgeDays: 0 }, /carryForward/],
    [{ ...PARAMS, potentialOnlyCap: 'critical' }, /potentialOnlyCap/], [{ ...PARAMS, criticalRequires: 'never' }, /criticalRequires/],
    [{ ...PARAMS, basePoints: { ...PARAMS.basePoints, medium: 20 } }, /increase/], [{ ...PARAMS, basePoints: { ...PARAMS.basePoints, critical: 99 } }, /inside its range/],
    [{ ...PARAMS, basePoints: { ...PARAMS.basePoints, informational: 5 } }, /informational/], [null, /object/],
  ];
  for (const [p, re] of bad) assert.match(parametersError(p, RANGES) ?? '', re);
  const gap = RANGES.map((r) => (r.category === 'low' ? { ...r, max: 30 } : r));
  assert.match(parametersError(PARAMS, gap), /cover 0 to 100/);
  const lowCritical = RANGES.map((r) => (r.category === 'critical' ? { ...r, min: 70 } : r.category === 'high' ? { ...r, max: 69 } : r));
  assert.ok(parametersError({ ...PARAMS }, lowCritical));
  assert.throws(() => scoreV2([], [], { parameters: { ...PARAMS, extraMax: 99 }, ranges: RANGES, versionId: 'bad', asOf: ASOF }), /invalid/);
});

test('T25 input order does not change the result and the digest is stable', () => {
  const { checks, carried } = expand(fx.scenarios.find((s) => s.id === 'T09'));
  const a = JSON.stringify(runV2(checks, carried));
  const b = JSON.stringify(runV2([...checks].reverse(), carried));
  assert.equal(a, b);
  const reordered = { carryForwardMaxAgeDays: 30, criticalRequires: 'any_confirmed', potentialOnlyCap: 'high', lowConfidencePenalty: 5, extraMax: 10, extraPerGroup: 3, basePoints: { critical: 85, high: 65, medium: 45, low: 20, informational: 0 }, engine: 'v2' };
  assert.equal(parametersDigest(PARAMS), parametersDigest(reordered));
  assert.notEqual(parametersDigest(PARAMS), parametersDigest({ ...PARAMS, extraMax: 9 }));
});

test('T26 a model cannot set or change a score: the guard removes an invented score', () => {
  const g = guardExplanation('The risk score is 12 out of 100. This looks fine.', { evidenceText: '[]', anyUnavailable: true });
  assert.doesNotMatch(g.text ?? g.explanation ?? JSON.stringify(g), /score is 12/);
});

test('Critical needs at least one confirmed finding, and one fact has one severity', () => {
  const potentialCritical = build({ k: 'address', ref: 'W', o: 'potential_risk', c: 'high', s: 'critical', flagged: ['sanctioned'] });
  const confirmedLow = build({ k: 'token', ref: 'T', o: 'confirmed_finding', c: 'high', s: 'low', risks: ['is_blacklisted'] });
  const a = runV2([potentialCritical], []);
  assert.equal(a.category, 'high');
  assert.equal(a.explanation.uncappedScore, 85);
  // With the default rule, any confirmed finding lifts the cap, matching the approved text in K.
  const b = runV2([potentialCritical, confirmedLow], []);
  assert.equal(b.category, 'critical');
  // The stricter setting needs a confirmed critical.
  const strict = scoreV2([potentialCritical, confirmedLow], [], { parameters: { ...PARAMS, criticalRequires: 'confirmed_critical' }, ranges: RANGES, versionId: 'x', asOf: ASOF });
  assert.equal(strict.category, 'high');
  for (const [name, f] of Object.entries(FACTS)) assert.ok(['low', 'medium', 'high', 'critical'].includes(f.severity), name);
  const dup = factorsOf(build({ k: 'token', ref: 'M', o: 'potential_risk', c: 'medium', s: 'medium', risks: ['freezable', 'freeze_authority'] }));
  assert.equal(new Set(dup.map((d) => d.fact)).size, 1);
});

test('carried findings keep their original timestamps and stop counting after the window', () => {
  const clean = build({ k: 'address', ref: 'W', o: 'no_issue_detected', c: 'medium' });
  const { carried } = expand({ carried: [{ k: 'token', ref: 'T9', o: 'confirmed_finding', c: 'high', s: 'high', risks: ['is_honeypot'], daysAgo: 29 }] });
  const live = runV2([clean], carried);
  const c = live.explanation.contributions[0];
  assert.equal(c.carriedForward.lastSeenAt, carried[0].lastSeenAt.toISOString());
  assert.equal(c.carriedForward.firstSeenAt, carried[0].firstSeenAt.toISOString());
  assert.equal(c.carriedForward.status, 'open');
  const old = expand({ carried: [{ k: 'token', ref: 'T9', o: 'confirmed_finding', c: 'high', s: 'high', risks: ['is_honeypot'], daysAgo: 31 }] }).carried;
  const expired = runV2([clean], old);
  assert.equal(expired.score, 0);
  assert.equal(expired.explanation.expiredContributions[0].status, 'open');
  assert.match(expired.explanation.expiredContributions[0].reason, /30 days/);
});

test('carried findings alone still produce an assessment when every check is unavailable', () => {
  const down = build({ k: 'address', ref: 'W', unavailable: 'provider_timeout' });
  const { carried } = expand({ carried: [{ k: 'token', ref: 'T9', o: 'potential_risk', c: 'medium', s: 'high', risks: ['is_honeypot'] }] });
  assert.equal(runV2([down], carried).score, 65);
  assert.equal(runV2([down], []), null);
});

test('coverage: states, notApplicable classification, token budget and wording', () => {
  const done = build({ k: 'address', ref: 'W', o: 'no_issue_detected', c: 'medium' });
  const na = build({ k: 'address', ref: 'W2', unavailable: 'unsupported_capability' });
  const down = build({ k: 'approval', ref: 'A|S', unavailable: 'rate_limited' });
  assert.equal(classify(done), 'completed');
  assert.equal(classify(na), 'notApplicable');
  assert.equal(classify(down), 'unavailable');
  assert.equal(coverageOf([done, na], {}).level, 'full', 'not applicable does not lower coverage');
  assert.equal(coverageOf([done, down], {}).level, 'partial');
  assert.equal(coverageOf([down], {}).level, 'none');
  const tok = build({ k: 'token', ref: 'T', o: 'no_issue_detected', c: 'medium' });
  const skipped = coverageOf([tok], { tokensHeld: 40, tokensChecked: 15, tokenLimit: 15, pricedFirst: true });
  assert.equal(skipped.level, 'partial');
  assert.equal(skipped.tokens.skipped, 25);
  assert.equal(skipped.domains.find((d) => d.domain === 'token_security').state, 'partial');
  assert.match(coverageNote('partial', 25), /25 held tokens were not checked/);
  assert.equal(coverageNote('full', 0), null);
  // Zero with incomplete coverage is never proof of no risk.
  assert.equal(stateFor(0, { level: 'partial' }).state, 'no_indicators_partial');
  assert.equal(stateFor(0, { level: 'none' }).state, 'no_indicators_partial');
  assert.deepEqual(stateFor(30, { level: 'partial' }), { state: 'findings', atLeast: true });
  assert.deepEqual(stateFor(30, { level: 'full' }), { state: 'findings', atLeast: false });
});

test('v1 is unchanged: version, weights and ranges are still the original ones', () => {
  assert.equal(SCORING_V1.id, 'v1-provisional');
  assert.deepEqual(SCORING_V1.basePoints, { critical: 85, high: 65, medium: 45, low: 20, informational: 0 });
  assert.deepEqual(SCORING_V1.ranges.map((r) => [r.min, r.max]), [[0, 0], [1, 34], [35, 59], [60, 79], [80, 100]]);
  const r = runV1([build({ k: 'address', ref: 'W', o: 'potential_risk', c: 'medium', s: 'critical', flagged: ['sanctioned'] })]);
  assert.deepEqual([r.score, r.category, r.explanation.scoringVersion], [85, 'critical', 'v1-provisional']);
  assert.equal(r.explanation.engine, undefined, 'a v1 explanation carries no v2 fields');
});
