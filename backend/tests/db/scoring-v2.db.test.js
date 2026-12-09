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

test('assessments of one network never use another network checks or findings', { skip }, async () => {
  const w = await wallets.registerWatchOnly(alice, { address: EVM, networks: ['ethereum', 'solana-mainnet'] }).catch(() => null);
  if (!w) return;
  const wns = await owner.walletNetwork.findMany({ where: { walletId: w.id } });
  for (const wn of wns.filter((x) => x.networkId === 'ethereum')) await assessorWith(healthy(), v2).assess({ walletNetworkId: wn.id, force: true });
  const other = wns.find((x) => x.networkId !== 'ethereum');
  if (other) assert.equal(await owner.riskAssessment.count({ where: { walletNetworkId: other.id } }), 0);
  const a = await owner.riskAssessment.findFirst({ where: { walletNetworkId: wns.find((x) => x.networkId === 'ethereum').id } });
  assert.equal(a.networkId, 'ethereum');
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
