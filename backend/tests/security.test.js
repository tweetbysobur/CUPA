// Phase 5 and 6: deterministic rules and scoring. Pure functions, no database.
import assert from 'node:assert/strict';
import test from 'node:test';
import { approvalSpenderRisk, heldTokenSecurity, unavailableListCheck, walletAddressReputation, CHECKS } from '../src/modules/security/rules.js';
import { categoryFor, correlationGroup, SCORING_V1, scoreChecks, validateRanges } from '../src/modules/security/scoring.js';

const ADDR = '0x0264538c189fdfccfe233fb1413e444f81638f7f';
const TOKEN = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
const SPENDER = '0x68b3465833fb72a70ecdf485e0e4c7bd8665fc45';
const ok = (data, providerId = 'goplus') => ({ status: 'available', providerId, retrievedAt: '2026-12-08T10:00:00.000Z', data });
const down = (reason) => ({ status: 'unavailable', reason, providerId: 'goplus', retrievedAt: null, data: null });
const sigs = (o) => Object.entries(o).map(([name, value]) => ({ name, value, raw: value === null ? null : value ? '1' : '0' }));

const approvalItem = ({ doubt = false, isContract = true, openSource = true, malicious = [], tokenMalicious = false, amount = '100' } = {}) => ({
  token: { address: TOKEN, symbol: 'USDC', signals: sigs({ malicious_address: tokenMalicious, is_open_source: true }), maliciousBehavior: [] },
  spender: { address: SPENDER, name: 'Router', signals: sigs({ is_contract: isContract, is_open_source: openSource, doubt_list: doubt, trust_list: false }), maliciousBehavior: malicious },
  amountAsReported: amount,
  approvedAt: '2026-05-01T00:00:00.000Z',
  txHash: null,
});

test('wallet reputation: provider flags are a potential risk with an uncertainty note, never confirmed', () => {
  const c = walletAddressReputation(ADDR, ok({ signals: sigs({ phishing_activities: true, cybercrime: false, contract_address: true }), dataSources: ['SlowMist'] }));
  assert.equal(c.status, 'completed');
  assert.equal(c.outcome, 'potential_risk');
  assert.equal(c.finding.severity, 'high');
  assert.match(c.finding.uncertaintyNote, /not independently confirmed/);
  assert.deepEqual(c.detail.flagged, ['phishing_activities']);
});

test('wallet reputation: sanctioned is critical; contract_address is not a risk', () => {
  assert.equal(walletAddressReputation(ADDR, ok({ signals: sigs({ sanctioned: true }), dataSources: [] })).finding.severity, 'critical');
  assert.equal(walletAddressReputation(ADDR, ok({ signals: sigs({ contract_address: true, cybercrime: false }) })).outcome, 'no_issue_detected');
});

test('wallet reputation: provider failure and all-unknown signals are unavailable, never clean', () => {
  const failed = walletAddressReputation(ADDR, down('rate_limited'));
  assert.equal(failed.status, 'unavailable');
  assert.equal(failed.outcome, null);
  assert.equal(failed.unavailableReason, 'rate_limited');
  const unknown = walletAddressReputation(ADDR, ok({ signals: sigs({ cybercrime: null, phishing_activities: null }) }));
  assert.equal(unknown.status, 'unavailable');
  assert.equal(unknown.unavailableReason, 'missing_data');
  assert.equal(walletAddressReputation(ADDR, null).unavailableReason, 'provider_error');
});

test('approval: doubtful or malicious spender is high; EOA spender is medium; unlimited to unverified is low', () => {
  const pair = { token: TOKEN, spender: SPENDER };
  assert.equal(approvalSpenderRisk(pair, approvalItem({ doubt: true }), null, ok({})).finding.severity, 'high');
  assert.equal(approvalSpenderRisk(pair, approvalItem({ malicious: ['phishing'] }), null, ok({})).finding.severity, 'high');
  assert.equal(approvalSpenderRisk(pair, approvalItem({ isContract: false }), null, ok({})).finding.severity, 'medium');
  const unl = approvalSpenderRisk(pair, approvalItem({ openSource: false, amount: 'Unlimited' }), null, ok({}));
  assert.equal(unl.finding.severity, 'low');
  assert.equal(unl.confidence, 'low', 'not read on-chain, so low confidence');
  assert.equal(approvalSpenderRisk(pair, approvalItem(), null, ok({})).outcome, 'no_issue_detected');
});

test('approval: a zero on-chain allowance is a verified no-issue; a positive one raises confidence', () => {
  const pair = { token: TOKEN, spender: SPENDER };
  const zero = approvalSpenderRisk(pair, approvalItem({ doubt: true }), { status: 'available', rawAllowance: '0', blockRef: '1', providerId: 'alchemy' }, ok({}));
  assert.equal(zero.outcome, 'no_issue_detected');
  assert.equal(zero.confidence, 'high');
  const live = approvalSpenderRisk(pair, approvalItem({ doubt: true }), { status: 'available', rawAllowance: '5', blockRef: '1', providerId: 'alchemy' }, ok({}));
  assert.equal(live.outcome, 'potential_risk');
  assert.equal(live.confidence, 'medium');
  assert.match(live.finding.uncertaintyNote, /active on-chain/);
});

test('approval: an approval the provider no longer lists is unavailable, never resolved by absence', () => {
  const pair = { token: TOKEN, spender: SPENDER };
  const gone = approvalSpenderRisk(pair, null, { status: 'available', rawAllowance: '7', blockRef: '1' }, ok({ items: [] }));
  assert.equal(gone.status, 'unavailable');
  assert.equal(gone.unavailableReason, 'missing_data');
  const listDown = approvalSpenderRisk(pair, null, null, down('provider_timeout'));
  assert.equal(listDown.unavailableReason, 'provider_timeout');
  const read = approvalSpenderRisk(pair, null, { status: 'unavailable', rawAllowance: null }, ok({ items: [] }));
  assert.equal(read.status, 'unavailable');
});

test('held token: honeypot is high, high sell tax is medium, unknown is unavailable, Solana uses its own flags', () => {
  const evm = { ecosystem: 'evm' };
  assert.equal(heldTokenSecurity(TOKEN, ok({ signals: sigs({ is_honeypot: true }), attributes: { token_symbol: 'BAD' } }), evm).finding.severity, 'high');
  const tax = heldTokenSecurity(TOKEN, ok({ signals: sigs({ is_honeypot: false }), attributes: { sell_tax: '0.6' } }), evm);
  assert.equal(tax.finding.severity, 'medium');
  assert.deepEqual(tax.detail.risks, ['high_sell_tax']);
  assert.equal(heldTokenSecurity(TOKEN, ok({ signals: sigs({ is_honeypot: false }), attributes: { sell_tax: '' } }), evm).outcome, 'no_issue_detected');
  assert.equal(heldTokenSecurity(TOKEN, ok({ signals: sigs({ is_honeypot: null }), attributes: {} }), evm).status, 'unavailable');
  assert.equal(heldTokenSecurity(TOKEN, down('missing_data'), evm).status, 'unavailable');
  const sol = heldTokenSecurity('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', ok({ signals: sigs({ freezable: true }), attributes: {} }), { ecosystem: 'solana' });
  assert.equal(sol.targetRef, 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', 'Solana mints keep their case');
  assert.equal(sol.finding.severity, 'medium');
});

test('an unavailable list check keeps the provider reason', () => {
  const c = unavailableListCheck(CHECKS.approvalSpenderRisk, ADDR, down('rate_limited'), 'approval_list');
  assert.equal(c.status, 'unavailable');
  assert.equal(c.unavailableReason, 'rate_limited');
  assert.equal(c.targetType, 'wallet');
});

test('every check is shaped for the database: completed has an outcome and no reason, unavailable the reverse', () => {
  const all = [
    walletAddressReputation(ADDR, ok({ signals: sigs({ mixer: true }) })),
    walletAddressReputation(ADDR, down('provider_error')),
    approvalSpenderRisk({ token: TOKEN, spender: SPENDER }, approvalItem(), null, ok({})),
    heldTokenSecurity(TOKEN, down('invalid_response'), { ecosystem: 'evm' }),
  ];
  for (const c of all) {
    if (c.status === 'completed') assert.ok(c.outcome && !c.unavailableReason);
    else assert.ok(!c.outcome && c.unavailableReason);
  }
});

test('scoring ranges cover 0 to 100 once', () => {
  assert.ok(validateRanges(SCORING_V1.ranges));
  assert.equal(validateRanges([{ min: 0, max: 50 }, { min: 52, max: 100 }]), false);
  assert.equal(validateRanges([{ min: 0, max: 60 }, { min: 50, max: 100 }]), false);
  assert.equal(categoryFor(0), 'informational');
  assert.equal(categoryFor(34), 'low');
  assert.equal(categoryFor(80), 'critical');
});

const finding = (targetType, targetRef, severity, confidence = 'medium') => ({
  status: 'completed', outcome: 'potential_risk', confidence, targetType, targetRef, checkId: 'x', finding: { severity },
});

test('scoring: no completed check gives no assessment at all', () => {
  assert.equal(scoreChecks([walletAddressReputation(ADDR, down('rate_limited'))]), null);
});

test('scoring: completed checks without findings give 0 with the unavailable count and a safety note', () => {
  const r = scoreChecks([walletAddressReputation(ADDR, ok({ signals: sigs({ cybercrime: false }) })), walletAddressReputation(ADDR, down('rate_limited'))]);
  assert.equal(r.score, 0);
  assert.equal(r.category, 'informational');
  assert.equal(r.explanation.unavailableChecks, 1);
  assert.match(r.explanation.note, /not a guarantee/);
});

test('scoring: worst severity sets the category; extra groups add points but never cross the category', () => {
  const one = scoreChecks([finding('wallet', ADDR, 'high')]);
  assert.equal(one.score, 65);
  assert.equal(one.category, 'high');
  const many = scoreChecks([finding('wallet', ADDR, 'high'), ...Array.from({ length: 10 }, (_, i) => finding('token', `0x${i}`, 'low'))]);
  assert.equal(many.score, 75, 'base 65 plus the 10 point cap');
  assert.equal(many.category, 'high');
  const crit = scoreChecks([finding('wallet', ADDR, 'critical'), ...Array.from({ length: 10 }, (_, i) => finding('token', `0x${i}`, 'low'))]);
  assert.equal(crit.score, 95);
  const mediumCap = scoreChecks([finding('token', '0xa', 'medium'), ...Array.from({ length: 10 }, (_, i) => finding('token', `0x${i}`, 'medium'))]);
  assert.equal(mediumCap.category, 'medium');
});

test('scoring: correlated findings (same spender across tokens) count once', () => {
  const a = { ...finding('approval', `0x1|${SPENDER}`, 'high'), checkId: 'approval_spender_risk' };
  const b = { ...finding('approval', `0x2|${SPENDER}`, 'high'), checkId: 'approval_spender_risk' };
  assert.equal(correlationGroup(a), correlationGroup(b));
  const r = scoreChecks([a, b]);
  assert.equal(r.score, 65);
  assert.equal(r.explanation.correlatedDuplicates, 1);
});

test('scoring: low-confidence potential risk counts 5 less; deterministic for the same input', () => {
  assert.equal(scoreChecks([finding('wallet', ADDR, 'high', 'low')]).score, 60);
  const input = [finding('wallet', ADDR, 'medium'), finding('token', '0xb', 'low')];
  assert.deepEqual(scoreChecks(input), scoreChecks(input));
});

test('a forced assessment request is never absorbed by a queued background run', async () => {
  const { enqueueAssessment, securityAssessKey } = await import('../src/modules/security/jobs.js');
  const keys = [];
  const queue = { enqueue: async (_t, _p, { dedupKey }) => keys.push(dedupKey) };
  const id = '240e8e25-9148-4444-acbf-bbd9dd90c427';
  await enqueueAssessment(queue, id);
  await enqueueAssessment(queue, id, { force: true });
  assert.notEqual(keys[0], keys[1]);
  assert.equal(keys[1], securityAssessKey(id, true));
});

test('finding DTO carries the target type from the finding key, for Threat Centre labels', async () => {
  const { findingDto } = await import('../src/modules/security/security.service.js');
  const d = findingDto({ id: 'f', networkId: 'solana-mainnet', classification: 'confirmed_finding', severity: 'medium', title: 't', uncertaintyNote: null, status: 'open', findingKey: 'solana_token_delegate:token_account:J4j6EyR4huKcWoVisjMn5zQh57p1DaLQ6XwyvWdSRLw4', firstSeenAt: null, lastSeenAt: null, resolvedAt: null });
  assert.equal(d.targetType, 'token_account');
  assert.equal(d.targetRef, 'J4j6EyR4huKcWoVisjMn5zQh57p1DaLQ6XwyvWdSRLw4');
  assert.equal(d.checkId, 'solana_token_delegate');
});

test('assessment DTO never exposes the shadow score', async () => {
  const { assessmentDto } = await import('../src/modules/security/security.service.js');
  const stored = { id: 'a', score: 20, category: 'low', scoringVersionId: 'v1-provisional', calculatedAt: new Date('2026-12-11T00:00:00Z'), explanation: { contributions: [], shadow: { scoringVersion: 'v2-provisional', score: 45, category: 'medium' } } };
  const d = assessmentDto(stored, 'v1-provisional');
  assert.equal(d.score, 20);
  assert.equal(d.scoringVersion, 'v1-provisional');
  assert.equal(d.explanation.shadow, undefined);
  assert.equal(JSON.stringify(d).includes('v2-provisional'), false);
  assert.ok(stored.explanation.shadow, 'the stored record is not changed');
});
