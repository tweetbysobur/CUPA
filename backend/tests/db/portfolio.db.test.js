// Portfolio service against a real PostgreSQL database with the cupa_api role.
// Skipped unless TEST_DATABASE_URL and TEST_API_DATABASE_URL are set. Deletes every wallet and user row.
import assert from 'node:assert/strict';
import { clearDependents } from './cleanup.js';
import { after, before, beforeEach, test } from 'node:test';
import { PrismaClient } from '@prisma/client';
import { createProviderRegistry } from '../../src/modules/wallets/providers/registry.js';
import { createWalletDataRetrieval } from '../../src/modules/wallets/providers/retrieval.js';
import { createWalletService } from '../../src/modules/wallets/wallet.service.js';
import { createPortfolioService } from '../../src/modules/portfolio/portfolio.service.js';
import { createTokenIntelService } from '../../src/modules/token-intel/token-intel.service.js';

const url = process.env.TEST_DATABASE_URL;
const apiUrl = process.env.TEST_API_DATABASE_URL;
const skip = url && apiUrl ? false : 'TEST_DATABASE_URL and TEST_API_DATABASE_URL not set';
let owner;
let api;
let wallets;
let alice;
let bob;
const EVM = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed';
const EVM2 = '0xde0B295669a9FD93d5F28D9Ec85E40f4cb697BAe';
const at = '2026-12-09T10:00:00.000Z';

// Balances keyed by wallet address and network. Anything not listed is unavailable.
function fakeRetrieval(table) {
  return {
    async retrieve(targets, capability) {
      const networks = targets.map((t) => {
        const hit = table[`${t.address}|${t.network.id}|${capability}`];
        if (!hit) return { networkId: t.network.id, status: 'unavailable', reason: 'provider_timeout', providerId: 'coingecko', retrievedAt: null, data: null };
        return { networkId: t.network.id, status: 'available', reason: null, providerId: 'coingecko', retrievedAt: at, data: hit };
      });
      return { capability, overall: 'complete', networks };
    },
  };
}
const nat = (rawAmount, usdValue) => ({ rawAmount, decimals: 18, symbol: 'ETH', valuation: { priceUsd: '2000', valueUsd: usdValue, status: 'available' }, freshness: 'provider_timestamp', complete: true });
const toks = (items = []) => ({ items, freshness: 'provider_timestamp', holdingsStatus: 'complete', complete: true });

before(async () => {
  if (skip) return;
  owner = new PrismaClient({ datasources: { db: { url } } });
  api = new PrismaClient({ datasources: { db: { url: apiUrl } } });
  wallets = createWalletService({ prisma: api, retrieval: createWalletDataRetrieval({ registry: createProviderRegistry([]) }) });
});
beforeEach(async () => {
  if (skip) return;
  for (const t of ['user_session', 'auth_token', 'user_password', 'oauth_identity']) await owner.$executeRawUnsafe(`DELETE FROM ${t}`);
  await clearDependents(owner);
  await owner.$executeRaw`DELETE FROM monitoring_event`;
  await owner.$executeRaw`DELETE FROM monitoring_run`;
  await owner.$executeRaw`DELETE FROM wallet_network`;
  await owner.$executeRaw`DELETE FROM wallet_connection`;
  await owner.$executeRaw`DELETE FROM wallet`;
  await owner.$executeRaw`DELETE FROM app_user`;
  const verified = (n) => ({ data: { email: `${n}@example.com`, name: n, emailVerifiedAt: new Date() } });
  alice = { userId: (await api.user.create(verified('alice'))).id };
  bob = { userId: (await api.user.create(verified('bob'))).id };
});
after(async () => Promise.all([owner?.$disconnect(), api?.$disconnect()]));

const lower = (a) => a.toLowerCase();

test('portfolio covers only the signed-in user\'s wallets and their selected networks', { skip }, async () => {
  const w1 = await wallets.registerWatchOnly(alice, { address: EVM, networks: ['ethereum', 'base'], label: 'A1' });
  await wallets.registerWatchOnly(bob, { address: EVM2, networks: ['ethereum'], label: 'B1' });
  const retrieval = fakeRetrieval({
    [`${lower(EVM)}|ethereum|native_balance`]: nat('1000000000000000000', '2000'),
    [`${lower(EVM)}|ethereum|token_balances`]: toks(),
    [`${lower(EVM)}|base|native_balance`]: nat('500000000000000000', '1000'),
    [`${lower(EVM)}|base|token_balances`]: toks(),
    [`${lower(EVM2)}|ethereum|native_balance`]: nat('9000000000000000000', '18000'),
    [`${lower(EVM2)}|ethereum|token_balances`]: toks(),
  });
  const svc = createPortfolioService({ prisma: api, retrieval });
  const p = await svc.portfolio(alice);
  assert.equal(p.wallets.length, 1);
  assert.equal(p.wallets[0].id, w1.id);
  assert.equal(p.totals.valuedUsd, 3000);
  assert.deepEqual(p.byNetwork.map((n) => [n.networkId, n.valueUsd, n.share]), [['ethereum', 2000, 0.6667], ['base', 1000, 0.3333]]);
  const bobs = await svc.portfolio(bob);
  assert.equal(bobs.totals.valuedUsd, 18000);
});

test('another user\'s wallet and a removed wallet are 404 for a single-wallet view', { skip }, async () => {
  const w = await wallets.registerWatchOnly(alice, { address: EVM, networks: ['ethereum'], label: 'A1' });
  const svc = createPortfolioService({ prisma: api, retrieval: fakeRetrieval({}) });
  await assert.rejects(svc.portfolio(bob, { walletId: w.id }), (e) => e.statusCode === 404 || /not found/i.test(e.message));
  await wallets.removeWallet(alice, w.id);
  await assert.rejects(svc.portfolio(alice, { walletId: w.id }), /not found/i);
  const all = await svc.portfolio(alice);
  assert.equal(all.wallets.length, 0);
});

test('a deselected network is not read, and a failing network is unavailable rather than zero', { skip }, async () => {
  const w = await wallets.registerWatchOnly(alice, { address: EVM, networks: ['ethereum', 'base'], label: 'A1' });
  await wallets.deselectNetwork(alice, w.id, 'base');
  const svc = createPortfolioService({ prisma: api, retrieval: fakeRetrieval({ [`${lower(EVM)}|ethereum|native_balance`]: nat('1000000000000000000', '2000') }) });
  const p = await svc.portfolio(alice);
  assert.equal(p.networkStatus.length, 1);
  assert.equal(p.networkStatus[0].networkId, 'ethereum');
  assert.equal(p.networkStatus[0].status, 'partial');
  assert.equal(p.totals.valuedUsd, 2000);
  assert.ok(p.issues.some((i) => i.part === 'tokens' && i.status === 'unavailable' && i.reason === 'provider_timeout'));
  assert.equal(p.basis, 'partial');
});

test('token lookup reads the network row and rejects a wrong-ecosystem address before any provider call', { skip }, async () => {
  let calls = 0;
  const retrieval = { retrieve: async () => { calls += 1; return { networks: [{ status: 'unavailable', reason: 'provider_timeout', providerId: 'goplus', retrievedAt: null, data: null }] }; } };
  const svc = createTokenIntelService({ prisma: api, retrieval });
  await assert.rejects(svc.lookup(alice, 'ethereum', 'So11111111111111111111111111111111111111112'), /./);
  await assert.rejects(svc.lookup(alice, 'solana-mainnet', EVM), /./);
  assert.equal(calls, 0);
  const r = await svc.lookup(alice, 'ethereum', EVM);
  assert.equal(r.status, 'unavailable');
  // Security, on-chain read and market data. A failed market read never turns into a price.
  assert.equal(calls, 3);
  assert.deepEqual([r.market.status, r.market.reason, 'priceUsd' in r.market], ['unavailable', 'provider_timeout', false]);
});
