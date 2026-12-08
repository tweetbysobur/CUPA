// Integration tests for Wallet Intelligence against a real PostgreSQL database
// with the wallet_intelligence migration and prisma/sql/grants_wallet.sql applied.
// TEST_DATABASE_URL: owner (cupa_migrate), used for cleanup and trigger checks.
// TEST_API_DATABASE_URL: cupa_api, the role the service runs as in production.
// Skipped unless both are set. Never point them at a shared or production
// database: the tests delete every wallet and user row.
import assert from 'node:assert/strict';
import { clearDependents } from './cleanup.js';
import { after, before, beforeEach, test } from 'node:test';
import { PrismaClient } from '@prisma/client';
import { createProviderRegistry } from '../../src/modules/wallets/providers/registry.js';
import { createWalletDataRetrieval } from '../../src/modules/wallets/providers/retrieval.js';
import { createWalletService } from '../../src/modules/wallets/wallet.service.js';

const url = process.env.TEST_DATABASE_URL;
const apiUrl = process.env.TEST_API_DATABASE_URL;
const skip = url && apiUrl ? false : 'TEST_DATABASE_URL and TEST_API_DATABASE_URL not set';
let owner;
let api;
let service;
let alice;
let bob;

const EVM = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed';
const SOL = 'So11111111111111111111111111111111111111112';

before(async () => {
  if (skip) return;
  owner = new PrismaClient({ datasources: { db: { url } } });
  api = new PrismaClient({ datasources: { db: { url: apiUrl } } });
  service = createWalletService({ prisma: api, retrieval: createWalletDataRetrieval({ registry: createProviderRegistry([]) }) });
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

test('the six initial networks exist and none is marked supported', { skip }, async () => {
  const nets = await service.listNetworks();
  assert.deepEqual(nets.map((n) => n.id).sort(), ['arbitrum', 'base', 'bnb-smart-chain', 'ethereum', 'polygon', 'solana-mainnet']);
  assert.ok(nets.every((n) => n.supportStatus === 'planned'));
  assert.equal(nets.find((n) => n.id === 'base').chainId, 8453);
  assert.equal(nets.find((n) => n.id === 'solana-mainnet').chainId, null);
});

test('watch-only registration stores the normalised address and honest network state', { skip }, async () => {
  const w = await service.registerWatchOnly(alice, { address: EVM, networks: ['ethereum', 'base'], label: 'Treasury' });
  assert.equal(w.address, EVM);
  assert.equal(w.accessType, 'watch_only');
  assert.equal(w.connection, null);
  assert.equal(w.networks.length, 2);
  for (const n of w.networks) {
    assert.equal(n.monitoringStatus, 'paused', 'monitoring starts off');
    assert.equal(n.monitoringEnabled, false);
    assert.equal(n.coverage, 'unavailable');
    assert.equal(n.lastSuccessfulCheckAt, null);
  }
  const [row] = await owner.$queryRaw`SELECT address, user_id FROM wallet WHERE id = ${w.id}::uuid`;
  assert.equal(row.address, EVM.toLowerCase());
  assert.equal(row.user_id, alice.userId);
  assert.equal(w.userId, undefined, 'the owner id is never returned');
});

test('Solana registration keeps case and links only Solana networks', { skip }, async () => {
  const w = await service.registerWatchOnly(alice, { address: SOL, networks: ['solana-mainnet'] });
  assert.equal(w.ecosystem, 'solana');
  assert.equal(w.address, SOL);
  await assert.rejects(service.registerWatchOnly(alice, { address: SOL, networks: ['ethereum'] }), (e) => e.details[0].code === 'NETWORK_ECOSYSTEM_MISMATCH');
  await assert.rejects(service.registerWatchOnly(alice, { address: EVM, networks: ['solana-mainnet'] }), (e) => e.details[0].code === 'NETWORK_ECOSYSTEM_MISMATCH');
  await assert.rejects(service.registerWatchOnly(alice, { address: EVM, networks: ['optimism'] }), (e) => e.details[0].code === 'UNKNOWN_NETWORK');
});

test('duplicates are rejected per user, in any letter case; other users may add the same address', { skip }, async () => {
  await service.registerWatchOnly(alice, { address: EVM, networks: ['ethereum'] });
  await assert.rejects(service.registerWatchOnly(alice, { address: EVM.toLowerCase(), networks: ['base'] }), (e) => e.code === 'DUPLICATE_WALLET' && e.status === 409);
  const b = await service.registerWatchOnly(bob, { address: EVM, networks: ['ethereum'] });
  assert.ok(b.id);
});

test('concurrent duplicate registrations create exactly one wallet', { skip }, async () => {
  const results = await Promise.allSettled(Array.from({ length: 5 }, () => service.registerWatchOnly(alice, { address: EVM, networks: ['ethereum'] })));
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.ok(results.filter((r) => r.status === 'rejected').every((r) => r.reason.code === 'DUPLICATE_WALLET'));
});

test('cross-user access is reported as not found for every operation', { skip }, async () => {
  const w = await service.registerWatchOnly(alice, { address: EVM, networks: ['ethereum'] });
  const ops = [
    () => service.getWallet(bob, w.id),
    () => service.updateLabel(bob, w.id, 'mine'),
    () => service.addNetworks(bob, w.id, ['base']),
    () => service.deselectNetwork(bob, w.id, 'ethereum'),
    () => service.disconnect(bob, w.id),
    () => service.removeWallet(bob, w.id),
    () => service.walletData(bob, w.id, 'native_balance'),
  ];
  for (const op of ops) await assert.rejects(op(), (e) => e.status === 404);
  assert.equal((await service.listWallets(bob)).items.length, 0);
  assert.equal((await service.getWallet(alice, w.id)).label, null, 'nothing changed');
  await assert.rejects(service.getWallet(null, w.id), (e) => e.status === 401);
});

test('network associations: add, deselect keeps the row, re-select, no duplicates', { skip }, async () => {
  const w = await service.registerWatchOnly(alice, { address: EVM, networks: ['ethereum'] });
  let r = await service.addNetworks(alice, w.id, ['base', 'ethereum', 'base']);
  assert.deepEqual(r.networks.map((n) => n.networkId), ['ethereum', 'base']);
  r = await service.deselectNetwork(alice, w.id, 'base');
  assert.equal(r.networks.find((n) => n.networkId === 'base').monitoringSelected, false);
  r = await service.addNetworks(alice, w.id, ['base']);
  assert.equal(r.networks.find((n) => n.networkId === 'base').monitoringSelected, true);
  const [{ count }] = await owner.$queryRaw`SELECT count(*)::int AS count FROM wallet_network WHERE wallet_id = ${w.id}::uuid`;
  assert.equal(count, 2);
  await assert.rejects(service.addNetworks(alice, w.id, ['solana-mainnet']), (e) => e.details[0].code === 'NETWORK_ECOSYSTEM_MISMATCH');
});

test('removal is soft, keeps history, and the address can be added again', { skip }, async () => {
  const w = await service.registerWatchOnly(alice, { address: EVM, networks: ['ethereum'] });
  await service.removeWallet(alice, w.id);
  await assert.rejects(service.getWallet(alice, w.id), (e) => e.status === 404);
  await assert.rejects(service.removeWallet(alice, w.id), (e) => e.status === 404);
  const [row] = await owner.$queryRaw`SELECT removed_at FROM wallet WHERE id = ${w.id}::uuid`;
  assert.ok(row.removed_at);
  const [{ count }] = await owner.$queryRaw`SELECT count(*)::int AS count FROM wallet_network WHERE wallet_id = ${w.id}::uuid`;
  assert.equal(count, 1);
  const again = await service.registerWatchOnly(alice, { address: EVM, networks: ['ethereum'] });
  assert.notEqual(again.id, w.id);
});

test('disconnect closes the open connection; removal closes it too', { skip }, async () => {
  const w = await service.registerWatchOnly(alice, { address: EVM, networks: ['ethereum'] });
  await assert.rejects(service.disconnect(alice, w.id), (e) => e.code === 'NOT_CONNECTED');
  // A connection row inserted directly: the service cannot create one until D-1 and D-9.
  await api.walletConnection.create({ data: { walletId: w.id, connector: 'test-connector' } });
  assert.equal((await service.getWallet(alice, w.id)).connection.status, 'connected');
  const r = await service.disconnect(alice, w.id);
  assert.equal(r.connection, null);
  await api.walletConnection.create({ data: { walletId: w.id, connector: 'test-connector' } });
  await service.removeWallet(alice, w.id);
  const rows = await owner.$queryRaw`SELECT status::text, disconnected_at FROM wallet_connection WHERE wallet_id = ${w.id}::uuid`;
  assert.equal(rows.length, 2);
  assert.ok(rows.every((c) => c.status === 'disconnected' && c.disconnected_at));
});

test('pagination is stable and scoped to the owner', { skip }, async () => {
  const addrs = ['0x0000000000000000000000000000000000000001', '0x0000000000000000000000000000000000000002', '0x0000000000000000000000000000000000000003'];
  for (const a of addrs) await service.registerWatchOnly(alice, { address: a, networks: ['ethereum'] });
  await service.registerWatchOnly(bob, { address: addrs[0], networks: ['ethereum'] });
  const p1 = await service.listWallets(alice, { limit: 2 });
  assert.equal(p1.items.length, 2);
  assert.ok(p1.nextCursor);
  const p2 = await service.listWallets(alice, { limit: 2, cursor: p1.nextCursor });
  assert.equal(p2.items.length, 1);
  assert.equal(p2.nextCursor, null);
  assert.equal(new Set([...p1.items, ...p2.items].map((w) => w.id)).size, 3);
  await assert.rejects(service.listWallets(alice, { cursor: 'garbage' }), (e) => e.status === 400);
});

test('balances and activity report each network unavailable while no provider exists', { skip }, async () => {
  const w = await service.registerWatchOnly(alice, { address: EVM, networks: ['ethereum', 'base'] });
  await service.deselectNetwork(alice, w.id, 'base');
  const bal = await service.walletData(alice, w.id, 'native_balance');
  assert.equal(bal.overall, 'unavailable');
  assert.deepEqual(bal.networks.map((n) => [n.networkId, n.status, n.reason]), [['ethereum', 'unavailable', 'unsupported_capability']]);
});

test('an unverified user cannot register wallets', { skip }, async () => {
  const carol = { userId: (await api.user.create({ data: { email: 'carol@example.com', name: 'Carol' } })).id };
  await assert.rejects(service.registerWatchOnly(carol, { address: EVM, networks: ['ethereum'] }), (e) => e.status === 401);
});

test('a disabled user cannot register wallets', { skip }, async () => {
  await api.user.update({ where: { id: alice.userId }, data: { status: 'disabled' } });
  await assert.rejects(service.registerWatchOnly(alice, { address: EVM, networks: ['ethereum'] }), (e) => e.status === 401);
});

// Database-level guarantees, tested as cupa_api and as the owner.
test('database: wallet and network ecosystems must match (composite keys)', { skip }, async () => {
  const w = await service.registerWatchOnly(alice, { address: EVM, networks: ['ethereum'] });
  await assert.rejects(
    api.$executeRaw`INSERT INTO wallet_network (wallet_id, network_id, ecosystem, monitoring_selected, monitoring_status, coverage) VALUES (${w.id}::uuid, 'solana-mainnet', 'evm', true, 'unsupported', 'unavailable')`,
    /wallet_network_network_fkey/,
  );
  await assert.rejects(
    api.$executeRaw`INSERT INTO wallet_network (wallet_id, network_id, ecosystem, monitoring_selected, monitoring_status, coverage) VALUES (${w.id}::uuid, 'solana-mainnet', 'solana', true, 'unsupported', 'unavailable')`,
    /wallet_network_wallet_fkey/,
  );
});

test('database: ownership and scope columns cannot change', { skip }, async () => {
  const w = await service.registerWatchOnly(alice, { address: EVM, networks: ['ethereum'] });
  // cupa_api has no UPDATE grant on them at all.
  await assert.rejects(api.$executeRaw`UPDATE wallet SET user_id = ${bob.userId}::uuid WHERE id = ${w.id}::uuid`, /permission denied/);
  await assert.rejects(api.$executeRaw`UPDATE wallet SET address = '0x0000000000000000000000000000000000000009' WHERE id = ${w.id}::uuid`, /permission denied/);
  await assert.rejects(api.$executeRaw`UPDATE wallet_network SET network_id = 'base' WHERE wallet_id = ${w.id}::uuid`, /permission denied/);
  // Even the table owner is stopped by the triggers.
  await assert.rejects(owner.$executeRaw`UPDATE wallet SET user_id = ${bob.userId}::uuid WHERE id = ${w.id}::uuid`, /immutable/);
  await assert.rejects(owner.$executeRaw`UPDATE wallet_network SET network_id = 'base' WHERE wallet_id = ${w.id}::uuid`, /immutable/);
});

test('database: runtime roles cannot hard-delete or change networks; worker-only columns are protected', { skip }, async () => {
  const w = await service.registerWatchOnly(alice, { address: EVM, networks: ['ethereum'] });
  await assert.rejects(api.$executeRaw`DELETE FROM wallet WHERE id = ${w.id}::uuid`, /permission denied/);
  await assert.rejects(api.$executeRaw`DELETE FROM wallet_network WHERE wallet_id = ${w.id}::uuid`, /permission denied/);
  await assert.rejects(api.$executeRaw`UPDATE network SET support_status = 'supported'`, /permission denied/);
  await assert.rejects(api.$executeRaw`UPDATE wallet_network SET monitoring_status = 'degraded' WHERE wallet_id = ${w.id}::uuid`, /permission denied/);
});

test('database: monitoring is never active without a successful check', { skip }, async () => {
  const w = await service.registerWatchOnly(alice, { address: EVM, networks: ['ethereum'] });
  await assert.rejects(owner.$executeRaw`UPDATE wallet_network SET monitoring_status = 'active' WHERE wallet_id = ${w.id}::uuid`, /wallet_network_active_needs_success/);
});

test('database: malformed addresses, label length and connection state are checked', { skip }, async () => {
  await assert.rejects(api.$executeRaw`INSERT INTO wallet (user_id, ecosystem, address, access_type) VALUES (${alice.userId}::uuid, 'evm', ${EVM}, 'watch_only')`, /wallet_address_format/);
  await assert.rejects(api.$executeRaw`INSERT INTO wallet (user_id, ecosystem, address, access_type) VALUES (${alice.userId}::uuid, 'solana', '0OIl', 'watch_only')`, /wallet_address_format/);
  const w = await service.registerWatchOnly(alice, { address: EVM, networks: ['ethereum'] });
  await assert.rejects(api.$executeRaw`INSERT INTO wallet_connection (wallet_id, connector, status) VALUES (${w.id}::uuid, 'x', 'disconnected')`, /wallet_connection_disconnected_at/);
  await api.$executeRaw`INSERT INTO wallet_connection (wallet_id, connector) VALUES (${w.id}::uuid, 'x')`;
  await assert.rejects(api.$executeRaw`INSERT INTO wallet_connection (wallet_id, connector) VALUES (${w.id}::uuid, 'y')`, /23505/);
  await assert.rejects(api.$executeRaw`UPDATE wallet SET label = ${'x'.repeat(65)} WHERE id = ${w.id}::uuid`, /wallet_label_length/);
});
