// Threat Detection and Risk Assessment (Phases 5 and 6) against real PostgreSQL
// with every migration and grants script applied. The assessor runs as
// cupa_worker, the API service as cupa_api. Providers are fakes.
// Skipped unless all three URLs are set. Never point them at a shared or
// production database: the tests delete every wallet, user, job and check row.
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { PrismaClient } from '@prisma/client';
import { clearDependents } from './cleanup.js';
import { createJobQueue } from '../../src/infrastructure/queue/job-queue.js';
import { createJobRegistry } from '../../src/infrastructure/queue/job-registry.js';
import { createAssessor } from '../../src/modules/security/assessor.js';
import { registerSecurityJobTypesForApi } from '../../src/modules/security/jobs.js';
import { createSecurityService } from '../../src/modules/security/security.service.js';
import { notifyFindingChanges } from '../../src/modules/notifications/notifier.js';
import { createNotificationsService } from '../../src/modules/notifications/notifications.service.js';
import { ProviderError } from '../../src/modules/wallets/providers/provider-error.js';
import { createProviderRegistry } from '../../src/modules/wallets/providers/registry.js';
import { createWalletDataRetrieval } from '../../src/modules/wallets/providers/retrieval.js';
import { createWalletService } from '../../src/modules/wallets/wallet.service.js';

const url = process.env.TEST_DATABASE_URL;
const apiUrl = process.env.TEST_API_DATABASE_URL;
const workerUrl = process.env.TEST_WORKER_DATABASE_URL;
const skip = url && apiUrl && workerUrl ? false : 'TEST_DATABASE_URL, TEST_API_DATABASE_URL and TEST_WORKER_DATABASE_URL not set';
let owner;
let api;
let wk;
let wallets;
let security;
let alice;
let bob;

const EVM = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed';
const TOKEN = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
const BAD = '0x2222222222222222222222222222222222222222';
const SPENDER = '0x68b3465833fb72a70ecdf485e0e4c7bd8665fc45';
const sigs = (o) => Object.entries(o).map(([name, value]) => ({ name, value, raw: value === null ? null : value ? '1' : '0' }));
const COVER = { ethereum: ['address_security', 'approvals', 'token_balances', 'token_security', 'allowance'], 'solana-mainnet': ['token_balances', 'token_security', 'token_accounts'] };

const approval = (doubt) => ({
  token: { address: TOKEN, symbol: 'USDC', name: 'USD Coin', decimals: 6, signals: sigs({ malicious_address: false, is_open_source: true }), maliciousBehavior: [] },
  spender: { address: SPENDER, name: 'Router', tag: null, signals: sigs({ is_contract: true, is_open_source: true, doubt_list: doubt, trust_list: false }), maliciousBehavior: [] },
  amountAsReported: 'Unlimited',
  approvedAt: '2026-05-01T00:00:00.000Z',
  txHash: null,
});

// Each capability is a function returning data or throwing a ProviderError.
function adapter(script) {
  const wrap = (cap) => async (req) => {
    const fn = script[cap];
    if (!fn) throw new ProviderError('missing_data', 'not scripted');
    return fn(req);
  };
  return {
    id: 'fake',
    coverage: COVER,
    addressSecurity: wrap('address_security'),
    approvals: wrap('approvals'),
    tokenBalances: wrap('token_balances'),
    tokenSecurity: wrap('token_security'),
    allowances: wrap('allowance'),
    tokenAccounts: wrap('token_accounts'),
  };
}

const healthy = (over = {}) => ({
  address_security: () => ({ signals: sigs({ cybercrime: false, phishing_activities: false }), dataSources: [], complete: true }),
  approvals: () => ({ items: [approval(true)], complete: false }),
  token_balances: () => ({ items: [{ contract: TOKEN, rawAmount: '5', decimals: 6, symbol: 'USDC' }, { contract: BAD, rawAmount: '1', decimals: 18, symbol: 'BAD' }], complete: true }),
  token_security: ({ address }) => ({ signals: sigs({ is_honeypot: address === BAD }), attributes: { token_symbol: address === BAD ? 'BAD' : 'USDC' }, complete: true }),
  allowance: ({ pairs }) => ({ blockRef: '100', items: pairs.map((p) => ({ token: p.token.toLowerCase(), spender: p.spender.toLowerCase(), rawAllowance: '1000' })), complete: true }),
  ...over,
});

const assessorWith = (script) =>
  createAssessor({ prisma: wk, retrieval: createWalletDataRetrieval({ registry: createProviderRegistry([adapter(script)]), timeoutMs: 2000 }), notify: notifyFindingChanges });

before(async () => {
  if (skip) return;
  owner = new PrismaClient({ datasources: { db: { url } } });
  api = new PrismaClient({ datasources: { db: { url: apiUrl } } });
  wk = new PrismaClient({ datasources: { db: { url: workerUrl } } });
  wallets = createWalletService({ prisma: api, retrieval: null });
  const registry = createJobRegistry();
  registerSecurityJobTypesForApi(registry);
  security = createSecurityService({ prisma: api, queue: createJobQueue({ prisma: api, registry }) });
});
beforeEach(async () => {
  if (skip) return;
  await clearDependents(owner);
  for (const t of ['monitoring_event', 'monitoring_run', 'job', 'user_session', 'auth_token', 'user_password', 'oauth_identity', 'wallet_network', 'wallet_connection', 'wallet', 'app_user']) {
    await owner.$executeRawUnsafe(`DELETE FROM ${t}`);
  }
  const verified = (n) => ({ data: { email: `${n}@example.com`, name: n, emailVerifiedAt: new Date() } });
  alice = { userId: (await api.user.create(verified('alice'))).id };
  bob = { userId: (await api.user.create(verified('bob'))).id };
});
after(async () => Promise.all([owner?.$disconnect(), api?.$disconnect(), wk?.$disconnect()]));

async function setup() {
  const w = await wallets.registerWatchOnly(alice, { address: EVM, networks: ['ethereum'] });
  const wn = await owner.walletNetwork.findFirst({ where: { walletId: w.id } });
  return { w, wn };
}

test('assessment end to end: checks, potential risks, score and evidence provenance', { skip }, async () => {
  const { w, wn } = await setup();
  const r = await assessorWith(healthy()).assess({ walletNetworkId: wn.id, force: true });
  assert.equal(r.assessed, true);
  assert.equal(r.opened.length, 2, 'doubtful spender and honeypot token');

  const s = await security.walletSecurity(alice, w.id);
  const eth = s.networks[0];
  assert.equal(eth.assessment.score, 68, 'high 65 plus one extra group');
  assert.equal(eth.assessment.category, 'high');
  assert.equal(eth.assessment.scoringVersion, 'v1-provisional');
  assert.ok(eth.findings.every((f) => f.classification === 'potential_risk' && f.uncertaintyNote));
  assert.deepEqual(eth.unavailableChecks, []);
  assert.equal(eth.completedChecks, 4, 'address, one approval, two tokens');

  const detail = await security.finding(alice, eth.findings.find((f) => f.checkId === 'approval_spender_risk').id);
  assert.deepEqual(detail.evidence.map((e) => e.capability).sort(), ['allowance', 'approvals']);
  assert.equal(detail.checks[0].detail.allowanceVerified, true);
});

test('repeat runs update the same finding; an on-chain zero allowance resolves it', { skip }, async () => {
  const { w, wn } = await setup();
  await assessorWith(healthy()).assess({ walletNetworkId: wn.id, force: true });
  await assessorWith(healthy()).assess({ walletNetworkId: wn.id, force: true });
  assert.equal(await owner.securityFinding.count(), 2, 'no duplicate open findings');

  const revoked = healthy({ allowance: ({ pairs }) => ({ blockRef: '101', items: pairs.map((p) => ({ token: p.token, spender: p.spender, rawAllowance: '0' })), complete: true }) });
  await assessorWith(revoked).assess({ walletNetworkId: wn.id, force: true });
  const f = await owner.securityFinding.findFirst({ where: { findingKey: { startsWith: 'approval_spender_risk:' } } });
  assert.equal(f.status, 'resolved');
  assert.ok(f.resolutionCheckId);
  assert.equal((await security.walletSecurity(alice, w.id)).networks[0].findings.length, 1, 'only the token finding remains open');
});

test('an approval the provider stops listing stays open when the chain is not read as zero', { skip }, async () => {
  const { wn } = await setup();
  await assessorWith(healthy()).assess({ walletNetworkId: wn.id, force: true });
  const gone = healthy({ approvals: () => ({ items: [], complete: false }), allowance: () => { throw new ProviderError('timeout', 'slow'); } });
  await assessorWith(gone).assess({ walletNetworkId: wn.id, force: true });
  const f = await owner.securityFinding.findFirst({ where: { findingKey: { startsWith: 'approval_spender_risk:' } } });
  assert.equal(f.status, 'open', 'never resolved by missing data');
});

test('every provider down: unavailable checks are stored, no assessment, no finding, nothing reads as clean', { skip }, async () => {
  const { w, wn } = await setup();
  const fail = () => { throw new ProviderError('rate_limited', 'slow down'); };
  const r = await assessorWith({ address_security: fail, approvals: fail, token_balances: fail, token_security: fail, allowance: fail }).assess({ walletNetworkId: wn.id, force: true });
  assert.equal(r.assessed, false);
  assert.equal(await owner.riskAssessment.count(), 0);
  assert.equal(await owner.securityFinding.count(), 0);
  const checks = await owner.securityCheck.findMany();
  assert.ok(checks.length >= 3);
  assert.ok(checks.every((c) => c.status === 'unavailable' && c.outcome === null && c.unavailableReason === 'rate_limited'));
  const s = await security.walletSecurity(alice, w.id);
  assert.equal(s.networks[0].assessment, null);
});

test('partial failure: the score is shown with its unavailable checks', { skip }, async () => {
  const { w, wn } = await setup();
  await assessorWith(healthy({ address_security: () => { throw new ProviderError('outage', 'down'); } })).assess({ walletNetworkId: wn.id, force: true });
  const eth = (await security.walletSecurity(alice, w.id)).networks[0];
  assert.equal(eth.unavailableChecks.length, 1);
  assert.equal(eth.unavailableChecks[0].checkId, 'wallet_address_reputation');
  assert.equal(eth.unavailableChecks[0].unavailableReason, 'provider_error');
  assert.equal(eth.assessment.explanation.unavailableChecks, 1);
});

test('the minimum interval skips a monitoring-triggered run but not a forced one', { skip }, async () => {
  const { wn } = await setup();
  const a = assessorWith(healthy());
  await a.assess({ walletNetworkId: wn.id, force: true });
  assert.deepEqual(await a.assess({ walletNetworkId: wn.id }), { skipped: 'recent' });
  assert.equal((await a.assess({ walletNetworkId: wn.id, force: true })).assessed, true);
});

test('owners only: another user cannot read, request or open findings; Threat Centre is per user', { skip }, async () => {
  const { w, wn } = await setup();
  await assessorWith(healthy()).assess({ walletNetworkId: wn.id, force: true });
  await assert.rejects(security.walletSecurity(bob, w.id), { status: 404 });
  await assert.rejects(security.requestAssessment(bob, w.id), { status: 404 });
  const f = await owner.securityFinding.findFirst();
  await assert.rejects(security.finding(bob, f.id), { status: 404 });
  assert.equal((await security.threats(bob)).items.length, 0);
  const mine = await security.threats(alice);
  assert.equal(mine.items.length, 2);
  assert.equal(mine.items[0].severity, 'high');
  assert.equal(mine.counts.high, 2);
  assert.equal(mine.items[0].walletId, w.id);
});

test('requesting an assessment queues one job per network and deduplicates', { skip }, async () => {
  const { w } = await setup();
  assert.equal((await security.requestAssessment(alice, w.id)).queued, 1);
  assert.equal((await security.requestAssessment(alice, w.id)).queued, 0);
  const job = await owner.job.findFirst({ where: { jobType: 'security.assess' } });
  assert.equal(job.payload.force, true);
});

test('database: an unavailable check cannot carry an outcome and a completed check needs one', { skip }, async () => {
  const { wn } = await setup();
  const base = { check_id: 'wallet_address_reputation', check_version: 1, network_id: 'ethereum', target_type: 'wallet', target_ref: EVM, wallet_network_id: wn.id };
  await assert.rejects(owner.$executeRaw`INSERT INTO security_check (check_id, check_version, network_id, target_type, target_ref, wallet_network_id, status, outcome, unavailable_reason, run_key)
    VALUES (${base.check_id}, 1, 'ethereum', 'wallet', ${EVM}, ${wn.id}::uuid, 'unavailable', 'no_issue_detected', 'rate_limited', 'k1')`, /security_check_completed_shape/);
  await assert.rejects(owner.$executeRaw`INSERT INTO security_check (check_id, check_version, network_id, target_type, target_ref, wallet_network_id, status, run_key)
    VALUES (${base.check_id}, 1, 'ethereum', 'wallet', ${EVM}, ${wn.id}::uuid, 'completed', 'k2')`, /security_check_completed_shape/);
});

test('database: findings rest only on finding checks; roles must match; scores must match their category', { skip }, async () => {
  const { wn } = await setup();
  await assessorWith(healthy({ address_security: () => { throw new ProviderError('outage', 'x'); } })).assess({ walletNetworkId: wn.id, force: true });
  const unavailable = await owner.securityCheck.findFirst({ where: { status: 'unavailable' } });
  const clean = await owner.securityCheck.findFirst({ where: { outcome: 'no_issue_detected' } });
  const mk = (id, cls = 'potential_risk') => owner.$executeRaw`INSERT INTO security_finding (finding_key, network_id, wallet_network_id, first_check_id, latest_check_id, classification, severity, title, uncertainty_note, first_seen_at, last_seen_at)
    VALUES ('k', 'ethereum', ${wn.id}::uuid, ${id}::uuid, ${id}::uuid, ${cls}::finding_classification, 'high', 't', 'n', now(), now())`;
  await assert.rejects(mk(unavailable.id), /completed checks with a finding outcome/);
  await assert.rejects(mk(clean.id), /completed checks with a finding outcome/);

  const a = await owner.riskAssessment.findFirst();
  await assert.rejects(owner.$executeRaw`INSERT INTO risk_assessment_check (risk_assessment_id, security_check_id, network_id, role)
    VALUES (${a.id}::uuid, ${unavailable.id}::uuid, 'ethereum', 'completed_no_issue')`, /does not match the check|duplicate key/);
  await assert.rejects(owner.$executeRaw`INSERT INTO risk_assessment (target_type, target_ref, network_id, wallet_network_id, score, category, scoring_version_id, explanation, calculated_at)
    VALUES ('wallet', ${EVM}, 'ethereum', ${wn.id}::uuid, 70, 'low', 'v1-provisional', '{}'::jsonb, now())`, /not in category/);
});

test('database: checks, evidence and assessments are append-only; scoring versions in use are frozen', { skip }, async () => {
  const { wn } = await setup();
  await assessorWith(healthy()).assess({ walletNetworkId: wn.id, force: true });
  await assert.rejects(owner.$executeRaw`UPDATE security_check SET outcome = 'no_issue_detected'`, /append-only/);
  await assert.rejects(owner.$executeRaw`UPDATE evidence SET provider_id = 'x'`, /append-only/);
  await assert.rejects(owner.$executeRaw`UPDATE risk_assessment SET score = 0`, /append-only/);
  await assert.rejects(owner.$executeRaw`UPDATE scoring_category_range SET max_score = 33 WHERE category = 'low'`, /in use|activated and cannot change/);
});

test('grants: the API cannot write checks, findings or scores; the worker cannot rewrite a check', { skip }, async () => {
  const { wn } = await setup();
  await assessorWith(healthy()).assess({ walletNetworkId: wn.id, force: true });
  await assert.rejects(api.$executeRaw`INSERT INTO security_check (check_id, check_version, network_id, target_type, target_ref, status, outcome, run_key) VALUES ('wallet_address_reputation', 1, 'ethereum', 'wallet', 'x', 'completed', 'no_issue_detected', 'api')`, /permission denied/);
  await assert.rejects(api.$executeRaw`UPDATE security_finding SET status = 'resolved'`, /permission denied/);
  await assert.rejects(api.$executeRaw`DELETE FROM risk_assessment`, /permission denied/);
  await assert.rejects(wk.$executeRaw`DELETE FROM security_check`, /permission denied/);
  await assert.rejects(wk.$executeRaw`UPDATE security_finding SET finding_key = 'other'`, /permission denied/);
});

test('notifications: one per opened, escalated and resolved finding, never repeated for the same change', { skip }, async () => {
  const { w, wn } = await setup();
  const notes = createNotificationsService({ prisma: api });
  await assessorWith(healthy()).assess({ walletNetworkId: wn.id, force: true });
  await assessorWith(healthy()).assess({ walletNetworkId: wn.id, force: true });
  let list = await notes.list(alice, { limit: 20 });
  assert.equal(list.items.length, 2, 'two opened findings, the repeat run adds nothing');
  assert.ok(list.items.every((n) => n.kind === 'finding_opened' && n.link === `/wallets/${w.id}`));
  assert.equal((await notes.unreadCount(alice)).unread, 2);

  // The address is reported as a mixer (medium), then as sanctioned (critical): one escalation.
  const addr = (flags) => healthy({ address_security: () => ({ signals: sigs(flags), dataSources: ['X'], complete: true }) });
  await assessorWith(addr({ mixer: true })).assess({ walletNetworkId: wn.id, force: true });
  await assessorWith(addr({ mixer: true, sanctioned: true })).assess({ walletNetworkId: wn.id, force: true });
  await assessorWith(addr({ mixer: true, sanctioned: true })).assess({ walletNetworkId: wn.id, force: true });
  // Approval revoked on-chain and the address no longer flagged: two resolutions.
  const revoked = healthy({ allowance: ({ pairs }) => ({ blockRef: '9', items: pairs.map((p) => ({ token: p.token, spender: p.spender, rawAllowance: '0' })), complete: true }) });
  await assessorWith(revoked).assess({ walletNetworkId: wn.id, force: true });
  list = await notes.list(alice, { limit: 20 });
  const kinds = list.items.map((n) => n.kind).sort();
  assert.deepEqual(kinds, ['finding_escalated', 'finding_opened', 'finding_opened', 'finding_opened', 'finding_resolved', 'finding_resolved']);
  assert.equal(list.items.find((n) => n.kind === 'finding_escalated').severity, 'critical');
  assert.equal((await notes.list(bob, { limit: 20 })).items.length, 0);
});

test('notifications: preferences filter by severity and can turn in-app off', { skip }, async () => {
  const { wn } = await setup();
  const notes = createNotificationsService({ prisma: api });
  assert.deepEqual(await notes.preferences(alice), { channel: 'in_app', enabled: true, minSeverity: 'medium', externalChannels: [
    { channel: 'email', available: false, linked: true, enabled: false, minSeverity: 'medium' },
    { channel: 'telegram', available: false, linked: false, enabled: false, minSeverity: 'medium' },
  ] });
  await notes.setPreferences(alice, { minSeverity: 'critical' });
  await assessorWith(healthy()).assess({ walletNetworkId: wn.id, force: true });
  assert.equal((await notes.list(alice, { limit: 20 })).items.length, 0, 'high findings are below the critical threshold');
  await notes.setPreferences(alice, { enabled: false, minSeverity: 'low' });
  await assessorWith(healthy({ address_security: () => ({ signals: sigs({ sanctioned: true }), dataSources: [], complete: true }) })).assess({ walletNetworkId: wn.id, force: true });
  assert.equal((await notes.list(alice, { limit: 20 })).items.length, 0);
  assert.equal(await owner.securityFinding.count({ where: { status: 'open' } }), 3, 'findings are stored even when notifications are off');
});

test('notifications: mark read is owner-only, read-all works, content cannot be edited, other users are refused', { skip }, async () => {
  const { wn } = await setup();
  const notes = createNotificationsService({ prisma: api });
  await assessorWith(healthy()).assess({ walletNetworkId: wn.id, force: true });
  const [n] = (await notes.list(alice, { limit: 1 })).items;
  await assert.rejects(notes.markRead(bob, n.id), { status: 404 });
  await notes.markRead(alice, n.id);
  assert.equal((await notes.unreadCount(alice)).unread, 1);
  assert.equal((await notes.list(alice, { unread: true, limit: 20 })).items.length, 1);
  assert.equal((await notes.markAllRead(alice)).marked, 1);
  await assert.rejects(api.$executeRaw`UPDATE notification SET title = 'x'`, /permission denied/);
  await assert.rejects(owner.$executeRaw`UPDATE notification SET title = 'x'`, /only read_at/);
  await assert.rejects(api.$executeRaw`DELETE FROM notification`, /permission denied/);
  const f = await owner.securityFinding.findFirst();
  await assert.rejects(wk.$executeRaw`INSERT INTO notification (user_id, finding_id, kind, title, body, dedup_key) VALUES (${bob.userId}::uuid, ${f.id}::uuid, 'finding_opened', 't', 'b', 'x')`, /recipient's own finding/);
  await assert.rejects(wk.$executeRaw`INSERT INTO notification (user_id, kind, title, body, link, dedup_key) VALUES (${alice.userId}::uuid, 'finding_opened', 't', 'b', 'https://evil.example', 'y')`, /notification_link_internal/);
});

// Solana: shapes are the normalised output of the live fixtures in tests/fixtures/solana.
const SOL_OWNER = '7D1z3tgDKA7vMKHwbhw5YchNP8Af5xuvXNJ5fMpQo5Sz';
const SOL_ACCOUNT = 'J4j6EyR4huKcWoVisjMn5zQh57p1DaLQ6XwyvWdSRLw4';
const FOOD = 'foodQJAztMzX1DKpLaiounNe2BDMds5RNuPC6jsNrDG';
const solAccount = (delegate) => ({
  tokenAccount: SOL_ACCOUNT, program: 'spl-token', programId: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', mint: FOOD, owner: SOL_OWNER,
  rawAmount: '7719', decimals: 0, state: 'initialized', isNative: false, closeAuthority: null, extensions: [],
  delegate: delegate ? 'GYFk8mgxw2M8uWLrL1hCfYDMLfAZLDH2VEzcrBoJwgue' : null, delegatedAmount: delegate ? '7719' : null,
});
const foodMint = { mint: FOOD, status: 'ok', program: 'spl-token', decimals: 0, supply: '1', mintAuthority: 'BVJESvrDeXZcSX5UVdK2Tt57Lur9gyakgCfdX45pVQ1V', freezeAuthority: null, extensions: [], permanentDelegate: null, transferHookProgram: null, transferHookAuthority: null, transferFeeAuthority: null, transferFeeBasisPoints: null, mintCloseAuthority: null, defaultAccountState: null, pauseAuthority: null, paused: null };
const solScript = (delegate, over = {}) => ({
  token_balances: () => ({ items: [{ contract: FOOD, rawAmount: '7719', decimals: 0, symbol: 'FOOD' }], complete: true }),
  token_security: () => ({ signals: sigs({ freezable: false, closable: false }), attributes: {}, complete: true }),
  token_accounts: () => ({ slot: 478964668, items: [solAccount(delegate)], mints: { [FOOD]: foodMint }, malformedRows: 0, limitations: [], complete: true }),
  ...over,
});

test('solana: a live-shaped delegate is a confirmed finding with on-chain evidence; revoking it resolves the finding', { skip }, async () => {
  const w = await wallets.registerWatchOnly(alice, { address: SOL_OWNER, networks: ['solana-mainnet'] });
  const wn = await owner.walletNetwork.findFirst({ where: { walletId: w.id } });
  const r = await assessorWith(solScript(true)).assess({ walletNetworkId: wn.id, force: true });
  assert.equal(r.assessed, true);
  const sol = (await security.walletSecurity(alice, w.id)).networks[0];
  const f = sol.findings.find((x) => x.checkId === 'solana_token_delegate');
  assert.equal(f.classification, 'confirmed_finding');
  assert.equal(f.severity, 'medium');
  assert.ok(!sol.findings.some((x) => x.checkId === 'approval_spender_risk'), 'no EVM approval check on Solana');
  assert.ok(sol.notApplicableChecks.some((c) => c.checkId === 'wallet_address_reputation'), 'address check is not applicable on Solana (D-19 decision 7), never reported as clean');
  assert.ok(!sol.unavailableChecks.some((c) => c.checkId === 'wallet_address_reputation'));
  const detail = await security.finding(alice, f.id);
  assert.deepEqual(detail.evidence.map((e) => e.capability), ['token_accounts']);

  await assessorWith(solScript(false)).assess({ walletNetworkId: wn.id, force: true });
  const after1 = await owner.securityFinding.findFirst({ where: { findingKey: { startsWith: 'solana_token_delegate:' } } });
  assert.equal(after1.status, 'resolved');
});

test('solana: a failed token account read is two unavailable checks and never resolves an open delegate finding', { skip }, async () => {
  const w = await wallets.registerWatchOnly(alice, { address: SOL_OWNER, networks: ['solana-mainnet'] });
  const wn = await owner.walletNetwork.findFirst({ where: { walletId: w.id } });
  await assessorWith(solScript(true)).assess({ walletNetworkId: wn.id, force: true });
  const down = solScript(true, { token_accounts: () => { throw new ProviderError('rate_limited', 'slow down'); } });
  await assessorWith(down).assess({ walletNetworkId: wn.id, force: true });
  const sol = (await security.walletSecurity(alice, w.id)).networks[0];
  const ids = sol.unavailableChecks.map((c) => c.checkId);
  assert.ok(ids.includes('solana_token_delegate') && ids.includes('solana_mint_authority'));
  assert.equal((await owner.securityFinding.findFirst({ where: { findingKey: { startsWith: 'solana_token_delegate:' } } })).status, 'open');
});
