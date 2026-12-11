// D-19 scoring v2 through the real assessor against PostgreSQL (copy of the security.db harness).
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
import { loadVersion, v1Engine } from '../../src/modules/security/scoring-registry.js';
import { registerSecurityJobTypesForApi } from '../../src/modules/security/jobs.js';
import { createSecurityService } from '../../src/modules/security/security.service.js';
import { notifyFindingChanges } from '../../src/modules/notifications/notifier.js';
import { createNotificationsService } from '../../src/modules/notifications/notifications.service.js';
import { ProviderError } from '../../src/modules/wallets/providers/provider-error.js';
import { createProviderRegistry } from '../../src/modules/wallets/providers/registry.js';
import { createWalletDataRetrieval } from '../../src/modules/wallets/providers/retrieval.js';
import { createWalletService } from '../../src/modules/wallets/wallet.service.js';
import { readFileSync } from 'node:fs';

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
const COVER = { ethereum: ['address_security', 'approvals', 'token_balances', 'token_security', 'allowance'], base: ['address_security', 'approvals', 'token_balances', 'token_security', 'allowance'], 'solana-mainnet': ['token_balances', 'token_security', 'token_accounts'] };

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

const assessorWith = (script, engineFor, now) =>
  createAssessor({ prisma: wk, retrieval: createWalletDataRetrieval({ registry: createProviderRegistry([adapter(script)]), timeoutMs: 2000 }), notify: notifyFindingChanges, engineFor, now });
const v2 = (p) => loadVersion(p, 'v2-provisional');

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


test('v2 through the assessor: stores the v2 version, coverage and per-fact contributions; v1 history stays', { skip }, async () => {
  const { wn } = await setup();
  const r = await assessorWith(healthy(), v2).assess({ walletNetworkId: wn.id, force: true });
  assert.equal(r.assessed, true);
  const a = await owner.riskAssessment.findFirst({ where: { walletNetworkId: wn.id } });
  assert.equal(a.scoringVersionId, 'v2-provisional');
  assert.equal(a.explanation.engine, 'v2');
  assert.equal(a.explanation.coverage.level, 'full');
  assert.ok(a.explanation.contributions.length >= 1);
  assert.equal(a.explanation.parametersDigest.length, 16);
  // v1 still runs through the same assessor and records its own version.
  const r1 = await assessorWith(healthy(), async () => v1Engine()).assess({ walletNetworkId: wn.id, force: true });
  assert.equal(r1.assessed, true);
  const all = await owner.riskAssessment.findMany({ where: { walletNetworkId: wn.id }, orderBy: { calculatedAt: 'asc' } });
  assert.deepEqual(all.map((x) => x.scoringVersionId), ['v2-provisional', 'v1-provisional']);
  assert.equal(all[1].explanation.engine, undefined);
});

test('v2 carries an open finding forward when its check is not completed, and keeps its original timestamps', { skip }, async () => {
  const { wn } = await setup();
  const t0 = new Date('2026-12-01T00:00:00Z');
  await assessorWith(healthy(), v2, () => t0).assess({ walletNetworkId: wn.id, force: true });
  const open = await owner.securityFinding.findMany({ where: { walletNetworkId: wn.id, status: 'open' } });
  assert.ok(open.some((f) => f.findingKey.startsWith('held_token_security:')));
  // The token inventory fails in the next run, so no token check completes and the open finding is not re-checked.
  const t1 = new Date('2026-12-03T00:00:00Z');
  const down = healthy({ token_balances: () => { throw new ProviderError('provider_error', 'down'); } });
  const r = await assessorWith(down, v2, () => t1).assess({ walletNetworkId: wn.id, force: true });
  assert.equal(r.assessed, true);
  const a = await owner.riskAssessment.findFirst({ where: { walletNetworkId: wn.id }, orderBy: { calculatedAt: 'desc' } });
  const carried = a.explanation.contributions.filter((c) => c.carriedForward);
  assert.ok(carried.length >= 1, 'the open token finding is carried forward');
  assert.equal(carried[0].carriedForward.lastSeenAt, t0.toISOString(), 'original last seen time is kept');
  assert.equal(carried[0].carriedForward.status, 'open');
  assert.equal(a.explanation.coverage.level, 'partial');
  const still = await owner.securityFinding.findMany({ where: { walletNetworkId: wn.id, status: 'open', findingKey: { startsWith: 'held_token_security:' } } });
  assert.equal(still.length, 1, 'carrying forward neither resolves nor changes the finding');
  assert.equal(still[0].lastSeenAt.toISOString(), t0.toISOString());
  const links = await owner.riskAssessmentCheck.findMany({ where: { riskAssessmentId: a.id, role: 'contributing' } });
  assert.ok(links.length >= 1, 'a carried contribution is linked to the assessment through its latest check');
  // After the window the finding stays open but stops counting.
  const t2 = new Date('2027-02-01T00:00:00Z');
  await assessorWith(down, v2, () => t2).assess({ walletNetworkId: wn.id, force: true });
  const b = await owner.riskAssessment.findFirst({ where: { walletNetworkId: wn.id }, orderBy: { calculatedAt: 'desc' } });
  assert.equal(b.explanation.carriedForwardCount, 0);
  assert.ok(b.explanation.expiredContributions.length >= 1);
  assert.equal((await owner.securityFinding.count({ where: { walletNetworkId: wn.id, status: 'open', findingKey: { startsWith: 'held_token_security:' } } })), 1);
});

test('v2 prioritises priced tokens and reports the tokens it skipped', { skip }, async () => {
  const { wn } = await setup();
  const many = Array.from({ length: 20 }, (_, i) => `0x${String(i + 1).padStart(40, '0')}`);
  const priced = many[19];
  const snap = await owner.balanceSnapshot.create({ data: { walletNetworkId: wn.id, snapshotDate: new Date('2026-12-08'), assetCount: 20, pricedCount: 1, holdingsDiscovered: 20, holdingsCaptured: 20, valueUsd: 100 } });
  await owner.balanceSnapshotItem.create({ data: { snapshotId: snap.id, assetKey: priced, contract: priced, rawAmount: '5', priceUsd: 20, valueUsd: 100 } });
  const asked = [];
  const script = healthy({
    token_balances: () => ({ items: many.map((c) => ({ contract: c, rawAmount: '5', decimals: 18, symbol: 'T' })), complete: true }),
    token_security: ({ address }) => { asked.push(address.toLowerCase()); return { signals: sigs({ is_honeypot: false }), attributes: {}, complete: true }; },
  });
  await assessorWith(script, v2).assess({ walletNetworkId: wn.id, force: true });
  assert.equal(asked.length, 15);
  assert.ok(asked.includes(priced), 'the priced token is checked first');
  const a = await owner.riskAssessment.findFirst({ where: { walletNetworkId: wn.id } });
  assert.deepEqual([a.explanation.coverage.tokens.held, a.explanation.coverage.tokens.checked, a.explanation.coverage.tokens.skipped, a.explanation.coverage.tokens.pricedFirst], [20, 15, 5, true]);
  assert.equal(a.explanation.coverage.level, 'partial');
  // v1 keeps provider order and the same limit.
  asked.length = 0;
  await assessorWith(script, async () => v1Engine()).assess({ walletNetworkId: wn.id, force: true });
  assert.equal(asked.length, 15);
  assert.ok(!asked.includes(priced), 'v1 keeps provider order');
});

test('an active version the code cannot run stops the assessment and stores nothing', { skip }, async () => {
  const { wn } = await setup();
  const broken = async () => { throw new Error('scoring version nope does not exist'); };
  await assert.rejects(assessorWith(healthy(), broken).assess({ walletNetworkId: wn.id, force: true }), /does not exist/);
  assert.equal(await owner.riskAssessment.count({ where: { walletNetworkId: wn.id } }), 0);
  assert.equal(await owner.securityCheck.count({ where: { walletNetworkId: wn.id } }), 0);
});

test('API: v2 assessment adds state, coverage and contributions; a v1 assessment loads unchanged with unknown coverage', { skip }, async () => {
  const { w, wn } = await setup();
  await assessorWith(healthy({ address_security: () => ({ signals: sigs({ cybercrime: false }), dataSources: [], complete: true }), token_security: () => ({ signals: sigs({ is_honeypot: false }), attributes: {}, complete: true }), approvals: () => ({ items: [], complete: true }) }), async () => v1Engine(), () => new Date('2026-12-01T00:00:00Z')).assess({ walletNetworkId: wn.id, force: true });
  let net = (await security.walletSecurity(alice, w.id)).networks[0];
  assert.equal(net.assessment.engine, 'v1');
  assert.equal(net.assessment.scoringVersion, 'v1-provisional');
  assert.equal(net.assessment.coverage, null);
  assert.equal(net.assessment.score, 0);
  assert.equal(net.assessment.state, 'no_indicators_unknown_coverage', 'a legacy zero is never shown as no risk');
  assert.equal(net.assessment.atLeast, null);
  for (const k of ['id', 'score', 'category', 'scoringVersion', 'provisional', 'calculatedAt', 'explanation']) assert.ok(k in net.assessment, `v1 field ${k} is kept`);
  // A v2 assessment with a failed provider list: a zero is partial, never full.
  const down = healthy({ approvals: () => { throw new ProviderError('provider_error', 'down'); }, token_balances: () => ({ items: [], complete: true }) });
  await assessorWith(down, v2, () => new Date('2026-12-02T00:00:00Z')).assess({ walletNetworkId: wn.id, force: true });
  net = (await security.walletSecurity(alice, w.id)).networks[0];
  assert.equal(net.assessment.engine, 'v2');
  assert.equal(net.assessment.coverage.level, 'partial');
  assert.ok(['no_indicators_partial', 'findings'].includes(net.assessment.state));
  assert.notEqual(net.assessment.state, 'no_indicators_full');
  assert.ok(net.unavailableChecks.some((c) => c.checkId === 'approval_spender_risk'));
  assert.ok(Array.isArray(net.notApplicableChecks));
  assert.ok(Array.isArray(net.assessment.contributions));
  assert.ok(net.assessment.coverageNote);
});

// --- Quality gap 1: notification defaults and preserved preferences -------------------------------------------------
const LOWTOK = '0x3333333333333333333333333333333333333333';
const MEDTOK = '0x4444444444444444444444444444444444444444';
const withToken = (addr, flag) => healthy({
  approvals: () => ({ items: [], complete: true }),
  token_balances: () => ({ items: [{ contract: addr, rawAmount: '1', decimals: 18, symbol: 'T' }], complete: true }),
  token_security: () => ({ signals: sigs({ [flag]: true }), attributes: {}, complete: true }),
});
const countNotes = (userId) => owner.notification.count({ where: { userId } });

test('notifications: a new account with no stored preference defaults to Medium', { skip }, async () => {
  const notes = createNotificationsService({ prisma: api });
  assert.equal(await owner.notificationPreference.count({ where: { userId: alice.userId } }), 0, 'no stored row');
  assert.equal((await notes.preferences(alice)).minSeverity, 'medium');
  const { wn } = await setup();
  // A low finding is below Medium and creates no notification.
  await assessorWith(withToken(LOWTOK, 'is_blacklisted'), v2).assess({ walletNetworkId: wn.id, force: true });
  assert.equal(await owner.securityFinding.count({ where: { walletNetworkId: wn.id, severity: 'low' } }), 1);
  assert.equal(await countNotes(alice.userId), 0, 'low is below the Medium default');
  // A medium finding reaches the default.
  await assessorWith(withToken(MEDTOK, 'hidden_owner'), v2).assess({ walletNetworkId: wn.id, force: true });
  assert.ok((await countNotes(alice.userId)) >= 1, 'medium meets the default');
  const n = await owner.notification.findMany({ where: { userId: alice.userId } });
  assert.ok(n.every((x) => ['medium', 'high', 'critical'].includes(x.severity)));
});

test('notifications: stored preferences are honoured, lower and higher than the default', { skip }, async () => {
  const notes = createNotificationsService({ prisma: api });
  await notes.setPreferences(alice, { minSeverity: 'low' });
  const { wn } = await setup();
  await assessorWith(withToken(LOWTOK, 'is_blacklisted'), v2).assess({ walletNetworkId: wn.id, force: true });
  assert.equal(await countNotes(alice.userId), 1, 'a saved Low preference still gets low findings');
  assert.equal((await notes.preferences(alice)).minSeverity, 'low');
  const wb = await wallets.registerWatchOnly(bob, { address: EVM, networks: ['ethereum'] });
  const wnb = await owner.walletNetwork.findFirst({ where: { walletId: wb.id } });
  await createNotificationsService({ prisma: api }).setPreferences(bob, { minSeverity: 'critical' });
  await assessorWith(withToken(MEDTOK, 'hidden_owner'), v2).assess({ walletNetworkId: wnb.id, force: true });
  assert.equal(await countNotes(bob.userId), 0, 'a saved Critical preference suppresses a medium finding');
  assert.equal((await createNotificationsService({ prisma: api }).preferences(bob)).minSeverity, 'critical');
});

test('notifications: the migration backfill writes Low for accounts without a value and never changes a saved one', { skip }, async () => {
  const sql = readFileSync(new URL('../../prisma/migrations/20261209000007_scoring_v2_configuration/migration.sql', import.meta.url), 'utf8');
  const part = sql.slice(sql.indexOf('INSERT INTO notification_preference'));
  const stmts = part.split(';').map((x) => x.trim()).filter((x) => x && !x.startsWith('--'));
  assert.equal(stmts.length, 2, 'the backfill is two statements');
  const mk = async (name) => (await api.user.create({ data: { email: `${name}@example.com`, name, emailVerifiedAt: new Date() } })).id;
  const carol = await mk('carol');
  const dave = await mk('dave');
  const erin = await mk('erin');
  const fay = await mk('fay');
  await owner.notificationPreference.create({ data: { userId: dave, channel: 'in_app', enabled: true, settings: { minSeverity: 'high' } } });
  await owner.notificationPreference.create({ data: { userId: erin, channel: 'in_app', enabled: true, settings: {} } });
  await owner.notificationPreference.create({ data: { userId: fay, channel: 'in_app', enabled: false, settings: { minSeverity: 'critical' } } });
  for (const st of stmts) await owner.$executeRawUnsafe(st);
  const get = async (id) => (await owner.notificationPreference.findUnique({ where: { userId_channel: { userId: id, channel: 'in_app' } } }));
  assert.equal((await get(carol)).settings.minSeverity, 'low', 'no row becomes Low, the behaviour they had');
  assert.equal((await get(dave)).settings.minSeverity, 'high', 'a saved value is kept');
  assert.equal((await get(erin)).settings.minSeverity, 'low', 'a row without a value becomes Low');
  const f = await get(fay);
  assert.equal(f.settings.minSeverity, 'critical');
  assert.equal(f.enabled, false, 'a disabled preference stays disabled');
  const before = JSON.stringify(await owner.notificationPreference.findMany({ orderBy: { userId: 'asc' } }));
  for (const st of stmts) await owner.$executeRawUnsafe(st);
  assert.equal(JSON.stringify(await owner.notificationPreference.findMany({ orderBy: { userId: 'asc' } })), before, 'running it again changes nothing');
});

// --- Quality gap 2: one network never affects another ---------------------------------------------------------------
async function twoNetworks(user = alice, address = EVM) {
  const w = await wallets.registerWatchOnly(user, { address, networks: ['ethereum', 'base'] });
  const wns = await owner.walletNetwork.findMany({ where: { walletId: w.id } });
  return { w, eth: wns.find((x) => x.networkId === 'ethereum'), base: wns.find((x) => x.networkId === 'base') };
}
// Holds the same token the bad script flags, so a later clean check of it can resolve the finding.
const cleanScript = () => healthy({
  approvals: () => ({ items: [], complete: true }),
  token_balances: () => ({ items: [{ contract: BAD, rawAmount: '1', decimals: 18, symbol: 'BAD' }], complete: true }),
  token_security: () => ({ signals: sigs({ is_honeypot: false }), attributes: {}, complete: true }),
});
const badScript = () => healthy({
  approvals: () => ({ items: [], complete: true }),
  token_balances: () => ({ items: [{ contract: BAD, rawAmount: '1', decimals: 18, symbol: 'BAD' }], complete: true }),
  token_security: () => ({ signals: sigs({ is_honeypot: true }), attributes: {}, complete: true }),
});
const down = (script) => ({ ...script, token_balances: () => { throw new ProviderError('provider_error', 'down'); } });
const latest = (id) => owner.riskAssessment.findFirst({ where: { walletNetworkId: id }, orderBy: { calculatedAt: 'desc' } });

test('isolation: a finding on one network does not touch the assessment of another network of the same wallet', { skip }, async () => {
  const { eth, base } = await twoNetworks();
  await assessorWith(badScript(), v2).assess({ walletNetworkId: eth.id, force: true });
  const e1 = await latest(eth.id);
  assert.ok(e1.score >= 60);
  await assessorWith(cleanScript(), v2).assess({ walletNetworkId: base.id, force: true });
  const b = await latest(base.id);
  assert.equal(b.score, 0);
  assert.equal(b.explanation.contributions.length, 0);
  assert.equal(b.explanation.carriedForwardCount, 0);
  assert.equal(b.explanation.coverage.level, 'full');
  // Every check and link of the base assessment belongs to base.
  const links = await owner.riskAssessmentCheck.findMany({ where: { riskAssessmentId: b.id } });
  const checks = await owner.securityCheck.findMany({ where: { id: { in: links.map((l) => l.securityCheckId) } } });
  assert.ok(checks.length > 0 && checks.every((c) => c.walletNetworkId === base.id && c.networkId === 'base'));
  assert.equal(await owner.riskAssessment.count({ where: { walletNetworkId: eth.id } }), 1, 'the base run wrote nothing for ethereum');
  assert.equal(await owner.securityFinding.count({ where: { walletNetworkId: base.id } }), 0);
  const unchanged = await latest(eth.id);
  assert.deepEqual([unchanged.id, unchanged.score], [e1.id, e1.score]);
});

test('isolation: a carried-forward finding on one network is not carried into another network', { skip }, async () => {
  const { eth, base } = await twoNetworks();
  const t0 = new Date('2026-12-01T00:00:00Z');
  await assessorWith(badScript(), v2, () => t0).assess({ walletNetworkId: eth.id, force: true });
  // Same provider failure on both networks. Only ethereum has something to carry.
  const t1 = new Date('2026-12-03T00:00:00Z');
  await assessorWith(down(badScript()), v2, () => t1).assess({ walletNetworkId: eth.id, force: true });
  await assessorWith(down(cleanScript()), v2, () => t1).assess({ walletNetworkId: base.id, force: true });
  const e = await latest(eth.id);
  const b = await latest(base.id);
  assert.equal(e.explanation.carriedForwardCount, 1);
  assert.ok(e.score >= 60);
  assert.equal(b.explanation.carriedForwardCount, 0);
  assert.equal(b.score, 0);
  assert.equal(b.explanation.coverage.level, 'partial');
  const bLinks = await owner.riskAssessmentCheck.findMany({ where: { riskAssessmentId: b.id, role: 'contributing' } });
  assert.equal(bLinks.length, 0, 'no contributing check is linked to the base assessment');
});

test('isolation: a finding on the reverse direction and on another user wallet at the same address stays separate', { skip }, async () => {
  const { eth, base } = await twoNetworks();
  await assessorWith(badScript(), v2).assess({ walletNetworkId: base.id, force: true });
  await assessorWith(cleanScript(), v2).assess({ walletNetworkId: eth.id, force: true });
  assert.equal((await latest(eth.id)).score, 0, 'a base finding does not reach ethereum');
  assert.ok((await latest(base.id)).score >= 60);
  // Another user, same address, same network: its own rows.
  const other = await twoNetworks(bob);
  await assessorWith(down(cleanScript()), v2).assess({ walletNetworkId: other.base.id, force: true });
  const o = await latest(other.base.id);
  assert.equal(o.score, 0);
  assert.equal(o.explanation.carriedForwardCount, 0, 'alice finding is not carried into bob');
  // The API shows each network its own assessment.
  const res = (await security.walletSecurity(alice, eth.walletId)).networks;
  assert.equal(res.find((n) => n.networkId === 'ethereum').assessment.score, 0);
  assert.ok(res.find((n) => n.networkId === 'base').assessment.score >= 60);
});

// --- Quality gap 3: carried-forward expiry --------------------------------------------------------------------------
const DAY = 86400000;
async function foundAt(t0, wn, script = badScript()) {
  await assessorWith(script, v2, () => t0).assess({ walletNetworkId: wn.id, force: true });
}
const openHoneypots = (id) => owner.securityFinding.findMany({ where: { walletNetworkId: id, status: 'open', findingKey: { startsWith: 'held_token_security:' } } });

test('expiry: a carried finding counts at exactly 30 days and stops counting one second later, and stays open', { skip }, async () => {
  const { wn } = await setup();
  const t0 = new Date('2026-12-01T00:00:00Z');
  await foundAt(t0, wn);
  const [f0] = await openHoneypots(wn.id);
  // Exactly 30 days after it was last seen: still counted.
  await assessorWith(down(badScript()), v2, () => new Date(t0.getTime() + 30 * DAY)).assess({ walletNetworkId: wn.id, force: true });
  const at30 = await latest(wn.id);
  assert.equal(at30.explanation.carriedForwardCount, 1, 'age equal to the window still counts');
  assert.equal(at30.explanation.expiredContributions.length, 0);
  assert.ok(at30.score >= 60);
  // One second past the window: it no longer counts.
  await assessorWith(down(badScript()), v2, () => new Date(t0.getTime() + 30 * DAY + 1000)).assess({ walletNetworkId: wn.id, force: true });
  const past = await latest(wn.id);
  assert.equal(past.explanation.carriedForwardCount, 0);
  assert.equal(past.score, 0);
  assert.equal(past.explanation.contributions.length, 0);
  const ex = past.explanation.expiredContributions;
  assert.equal(ex.length, 1);
  assert.equal(ex[0].status, 'open');
  assert.equal(ex[0].lastSeenAt, t0.toISOString());
  assert.equal(ex[0].findingId, f0.id);
  assert.match(ex[0].reason, /more than 30 days.*no longer counts.*still open/);
  // The stored finding is untouched: open, original times, same latest check.
  const [f1] = await openHoneypots(wn.id);
  assert.deepEqual([f1.id, f1.status, f1.lastSeenAt.toISOString(), f1.firstSeenAt.toISOString(), f1.latestCheckId, f1.resolvedAt], [f0.id, 'open', t0.toISOString(), f0.firstSeenAt.toISOString(), f0.latestCheckId, null]);
  // Nothing completed and nothing counts: coverage is none and the API never calls it clean.
  assert.equal(past.explanation.coverage.level === 'none' || past.explanation.coverage.level === 'partial', true);
  const net = (await security.walletSecurity(alice, wn.walletId)).networks[0];
  assert.notEqual(net.assessment.state, 'no_indicators_full');
  assert.equal(net.assessment.expiredContributions.length, 1);
  assert.ok(net.findings.some((f) => f.id === f0.id && f.status === 'open'), 'the expired finding is still listed as open');
});

test('expiry: a re-confirmed finding restarts its window, and a resolved finding is never carried', { skip }, async () => {
  const { wn } = await setup();
  const t0 = new Date('2026-12-01T00:00:00Z');
  await foundAt(t0, wn);
  // Confirmed again 20 days later by a completed check: last seen moves.
  const t20 = new Date(t0.getTime() + 20 * DAY);
  await foundAt(t20, wn);
  const [f] = await openHoneypots(wn.id);
  assert.equal(f.lastSeenAt.toISOString(), t20.toISOString());
  assert.equal(f.firstSeenAt.toISOString(), t0.toISOString(), 'first seen is kept');
  // 45 days after the first sighting is 25 days after the last: still counts.
  await assessorWith(down(badScript()), v2, () => new Date(t0.getTime() + 45 * DAY)).assess({ walletNetworkId: wn.id, force: true });
  assert.equal((await latest(wn.id)).explanation.carriedForwardCount, 1);
  // A completed clean check resolves it. After that it is not carried.
  await assessorWith(cleanScript(), v2, () => new Date(t0.getTime() + 46 * DAY)).assess({ walletNetworkId: wn.id, force: true });
  assert.equal((await openHoneypots(wn.id)).length, 0);
  const resolved = await owner.securityFinding.findFirst({ where: { walletNetworkId: wn.id, status: 'resolved' } });
  assert.ok(resolved.resolvedAt && resolved.resolutionCheckId);
  await assessorWith(down(cleanScript()), v2, () => new Date(t0.getTime() + 47 * DAY)).assess({ walletNetworkId: wn.id, force: true });
  const after = await latest(wn.id);
  assert.equal(after.explanation.carriedForwardCount, 0);
  assert.equal(after.explanation.expiredContributions.length, 0);
  assert.equal(after.score, 0);
});

// --- Quality gap 5: T11 repeat across runs and T17 resolution through the assessor ----------------------------------
test('T11: the same finding in two runs is one finding and one contribution, never added twice', { skip }, async () => {
  const { wn } = await setup();
  await foundAt(new Date('2026-12-01T00:00:00Z'), wn);
  const a = await latest(wn.id);
  await foundAt(new Date('2026-12-02T00:00:00Z'), wn);
  const b = await latest(wn.id);
  assert.equal(await owner.securityFinding.count({ where: { walletNetworkId: wn.id, findingKey: { startsWith: 'held_token_security:' } } }), 1);
  assert.equal(b.score, a.score, 'same input, same score');
  assert.equal(b.explanation.contributions.length, a.explanation.contributions.length);
  assert.equal(b.explanation.carriedForwardCount, 0, 'a re-checked finding is current, not carried');
  // The score is stable across a third run as well.
  await foundAt(new Date('2026-12-03T00:00:00Z'), wn);
  assert.equal((await latest(wn.id)).score, a.score);
});

test('T17: a carried finding resolved by a completed clean check leaves the score and the contributions', { skip }, async () => {
  const { wn } = await setup();
  await foundAt(new Date('2026-12-01T00:00:00Z'), wn);
  assert.ok((await latest(wn.id)).score >= 60);
  await assessorWith(cleanScript(), v2, () => new Date('2026-12-02T00:00:00Z')).assess({ walletNetworkId: wn.id, force: true });
  const a = await latest(wn.id);
  assert.equal(a.score, 0);
  assert.equal(a.explanation.contributions.length, 0);
  assert.equal(a.explanation.coverage.level, 'full');
  assert.equal((await owner.securityFinding.count({ where: { walletNetworkId: wn.id, status: 'resolved' } })), 1);
});

// Shadow scoring: while v1 is active, v2 scores the same checks and is stored hidden beside the v1 result.
const shadowAssessor = (script, options = {}, shadowEngineFor) =>
  createAssessor({
    prisma: wk, retrieval: createWalletDataRetrieval({ registry: createProviderRegistry([adapter(script)]), timeoutMs: 2000 }),
    notify: notifyFindingChanges, engineFor: async () => v1Engine(), options, ...(shadowEngineFor ? { shadowEngineFor } : {}),
  });

test('shadow: v1 stays the stored score and v2 is kept hidden beside it', { skip }, async () => {
  const { w, wn } = await setup();
  const r = await shadowAssessor(healthy()).assess({ walletNetworkId: wn.id, force: true });
  assert.equal(r.assessed, true);
  const a = await owner.riskAssessment.findFirst({ where: { walletNetworkId: wn.id } });
  assert.equal(a.scoringVersionId, 'v1-provisional');
  assert.equal(a.explanation.engine, undefined, 'the stored score is v1');
  const s = a.explanation.shadow;
  assert.equal(s.scoringVersion, 'v2-provisional');
  assert.equal(typeof s.score, 'number');
  assert.equal(s.explanation.engine, 'v2');
  assert.equal(s.explanation.coverage.level, 'full');
  assert.equal(s.tokenOrder, 'v1');
  assert.ok(['findings', 'no_indicators_full', 'no_indicators_partial'].includes(s.state));
  // The API and the investigator read the v1 score only.
  const view = await security.walletSecurity(alice, w.id);
  const shown = view.networks[0].assessment;
  assert.equal(shown.score, a.score);
  assert.equal(shown.scoringVersion, 'v1-provisional');
  assert.equal(JSON.stringify(view).includes('v2-provisional'), false);
});

test('shadow: the v1 score, findings, links and notifications are the same with the shadow on or off', { skip }, async () => {
  // Two users with the same wallet run the same checks, one with the shadow on and one with it off.
  const run = async (who, options) => {
    const w = await wallets.registerWatchOnly(who, { address: EVM, networks: ['ethereum'] });
    const wn = await owner.walletNetwork.findFirst({ where: { walletId: w.id } });
    await shadowAssessor(healthy(), options).assess({ walletNetworkId: wn.id, force: true });
    const a = await owner.riskAssessment.findFirst({ where: { walletNetworkId: wn.id } });
    const { shadow, startedAt, ...explanation } = a.explanation;
    return {
      shadow,
      score: a.score,
      category: a.category,
      contributions: explanation.contributions?.length ?? null,
      findings: (await owner.securityFinding.findMany({ where: { walletNetworkId: wn.id }, select: { findingKey: true, severity: true, status: true } })).map((f) => `${f.findingKey.split(':')[0]}|${f.severity}|${f.status}`).sort(),
      links: (await owner.riskAssessmentCheck.findMany({ where: { riskAssessmentId: a.id }, select: { role: true } })).map((l) => l.role).sort(),
      notifications: await owner.notification.count({ where: { userId: who.userId } }),
    };
  };
  const on = await run(alice, {});
  const off = await run(bob, { shadowVersionId: null });
  assert.ok(on.shadow);
  assert.equal(off.shadow, undefined);
  assert.equal(on.score, off.score);
  assert.equal(on.category, off.category);
  assert.equal(on.contributions, off.contributions);
  assert.deepEqual(on.findings, off.findings);
  assert.deepEqual(on.links, off.links);
  assert.equal(on.notifications, off.notifications);
});

test('shadow: a failing shadow version leaves the v1 run stored and records why', { skip }, async () => {
  const { wn } = await setup();
  const broken = async () => { throw new Error('boom'); };
  const r = await shadowAssessor(healthy(), {}, broken).assess({ walletNetworkId: wn.id, force: true });
  assert.equal(r.assessed, true);
  const a = await owner.riskAssessment.findFirst({ where: { walletNetworkId: wn.id } });
  assert.equal(a.scoringVersionId, 'v1-provisional');
  assert.deepEqual(a.explanation.shadow, { scoringVersion: 'v2-provisional', score: null, category: null, state: 'shadow_failed', error: 'shadow_failed' });
  // An unknown shadow version is a configuration problem, recorded the same way.
  const r2 = await shadowAssessor(healthy(), { shadowVersionId: 'v9-missing' }).assess({ walletNetworkId: wn.id, force: true });
  assert.equal(r2.assessed, true);
  const b = await owner.riskAssessment.findFirst({ where: { walletNetworkId: wn.id }, orderBy: { calculatedAt: 'desc' } });
  assert.equal(b.explanation.shadow.error, 'version_not_runnable');
});

test('shadow: no shadow is stored when v2 itself is the active version', { skip }, async () => {
  const { wn } = await setup();
  await assessorWith(healthy(), v2).assess({ walletNetworkId: wn.id, force: true });
  const a = await owner.riskAssessment.findFirst({ where: { walletNetworkId: wn.id } });
  assert.equal(a.scoringVersionId, 'v2-provisional');
  assert.equal(a.explanation.shadow, undefined);
});

test('shadow: v2 carries an open finding forward in the shadow while v1 leaves it out', { skip }, async () => {
  const { wn } = await setup();
  await shadowAssessor(healthy()).assess({ walletNetworkId: wn.id, force: true });
  const down = healthy({ token_balances: () => { throw new ProviderError('provider_error', 'down'); } });
  await shadowAssessor(down).assess({ walletNetworkId: wn.id, force: true });
  const a = await owner.riskAssessment.findFirst({ where: { walletNetworkId: wn.id }, orderBy: { calculatedAt: 'desc' } });
  assert.equal(a.scoringVersionId, 'v1-provisional');
  assert.ok(a.explanation.shadow.explanation.carriedForwardCount >= 1, 'v2 carries the open token finding');
  assert.ok(a.explanation.shadow.score > a.score, 'v1 omits the finding that was not re-checked');
});
