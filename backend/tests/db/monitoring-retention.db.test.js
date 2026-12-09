// Monitoring event retention (D-10: 90 days) with the real cupa_retention role.
// Skipped unless the database URLs are set.
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { PrismaClient } from '@prisma/client';
import { clearDependents } from './cleanup.js';
import { createProviderRegistry } from '../../src/modules/wallets/providers/registry.js';
import { createWalletDataRetrieval } from '../../src/modules/wallets/providers/retrieval.js';
import { createWalletService } from '../../src/modules/wallets/wallet.service.js';
import { createRetention, policyFromEnv } from '../../src/modules/retention/retention.js';

const url = process.env.TEST_DATABASE_URL;
const apiUrl = process.env.TEST_API_DATABASE_URL;
const retUrl = process.env.TEST_RETENTION_DATABASE_URL;
const skip = url && apiUrl && retUrl ? false : 'database URLs not set';
const EVM = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed';
const DAY = 86400000;
let owner; let api; let ret; let user; let wallets; let wn; let run;

before(async () => {
  if (skip) return;
  owner = new PrismaClient({ datasources: { db: { url } } });
  api = new PrismaClient({ datasources: { db: { url: apiUrl } } });
  ret = new PrismaClient({ datasources: { db: { url: retUrl } } });
  wallets = createWalletService({ prisma: api, retrieval: createWalletDataRetrieval({ registry: createProviderRegistry([]) }) });
});
beforeEach(async () => {
  if (skip) return;
  for (const t of ['user_session', 'auth_token', 'user_password', 'oauth_identity']) await owner.$executeRawUnsafe(`DELETE FROM ${t}`);
  await clearDependents(owner);
  await owner.$executeRaw`DELETE FROM job`;
  for (const t of ['monitoring_event', 'monitoring_run', 'wallet_network', 'wallet_connection', 'wallet', 'app_user']) await owner.$executeRawUnsafe(`DELETE FROM ${t}`);
  user = await api.user.create({ data: { email: 'm@example.com', name: 'm', emailVerifiedAt: new Date() } });
  const w = await wallets.registerWatchOnly({ userId: user.id }, { address: EVM, networks: ['ethereum'], label: 'w' });
  wn = (await owner.walletNetwork.findMany({ where: { walletId: w.id } }))[0];
  run = await owner.monitoringRun.create({ data: { walletNetworkId: wn.id, networkId: wn.networkId, scheduledFor: new Date(), startedAt: new Date(), finishedAt: new Date(), status: 'completed' } });
});
after(async () => Promise.all([owner?.$disconnect(), api?.$disconnect(), ret?.$disconnect()]));

const seed = (key, daysOld) => owner.monitoringEvent.create({ data: { walletNetworkId: wn.id, networkId: wn.networkId, runId: run.id, eventType: 'native_transfer', dedupKey: key, providerId: 'p', retrievedAt: new Date(), evidence: {}, createdAt: new Date(Date.now() - daysOld * DAY) } });
const keys = async () => (await owner.monitoringEvent.findMany({ orderBy: { dedupKey: 'asc' } })).map((e) => e.dedupKey);
const retention = () => createRetention({ prisma: ret, batchSize: 2 });

test('policy: 90 days by default, cannot go lower, can go higher', { skip }, () => {
  assert.equal(policyFromEnv({}).monitoring_event, 90);
  assert.equal(policyFromEnv({ RETENTION_MONITORING_EVENT_DAYS: '180' }).monitoring_event, 180);
  assert.throws(() => policyFromEnv({ RETENTION_MONITORING_EVENT_DAYS: '89' }), /RETENTION_MONITORING_EVENT_DAYS/);
  assert.throws(() => policyFromEnv({ RETENTION_MONITORING_EVENT_DAYS: '1' }), /RETENTION_MONITORING_EVENT_DAYS/);
});

test('dry run counts, apply deletes only events older than 90 days, in batches', { skip }, async () => {
  await seed('a', 200); await seed('b', 120); await seed('c', 91); await seed('d', 89); await seed('e', 1);
  const dry = (await retention().run({ policy: { monitoring_event: 90 }, apply: false })).find((r) => r.class === 'monitoring_event');
  assert.deepEqual([dry.matched, dry.deleted], [3, 0]);
  assert.equal((await keys()).length, 5);
  const done = (await retention().run({ policy: { monitoring_event: 90 }, apply: true })).find((r) => r.class === 'monitoring_event');
  assert.equal(done.deleted, 3);
  assert.deepEqual(await keys(), ['d', 'e']);
  assert.equal(await owner.monitoringRun.count(), 1, 'runs are never pruned');
});

test('the database refuses to delete a young event even when the app period is one day', { skip }, async () => {
  await seed('young', 10); await seed('old', 100);
  // The app raises a shorter period to the 90 day minimum, so only the old event goes.
  const r = (await retention().run({ policy: { monitoring_event: 1 }, apply: true })).find((x) => x.class === 'monitoring_event');
  assert.equal(r.days, 90);
  assert.deepEqual(await keys(), ['young']);
  await seed('old', 100);
  await assert.rejects(ret.$executeRawUnsafe(`DELETE FROM monitoring_event WHERE dedup_key = 'young'`), /kept for at least 90 days/);
  assert.ok((await keys()).includes('young'));
  await ret.$executeRawUnsafe(`DELETE FROM monitoring_event WHERE dedup_key = 'old'`);
  assert.deepEqual(await keys(), ['young']);
});

test('events of a wallet network with a queued or running check are kept', { skip }, async () => {
  await seed('old', 200);
  const job = await owner.job.create({ data: { jobType: 'monitoring.check', payload: { walletNetworkId: wn.id }, status: 'pending', maxAttempts: 3 } });
  let r = (await retention().run({ policy: { monitoring_event: 90 }, apply: true })).find((x) => x.class === 'monitoring_event');
  assert.deepEqual([r.matched, r.deleted], [0, 0]);
  await owner.job.update({ where: { id: job.id }, data: { status: 'running', lockedBy: 'w', lockedAt: new Date(), lockExpiresAt: new Date(Date.now() + 60000) } });
  r = (await retention().run({ policy: { monitoring_event: 90 }, apply: true })).find((x) => x.class === 'monitoring_event');
  assert.equal(r.deleted, 0);
  await owner.job.update({ where: { id: job.id }, data: { status: 'succeeded', completedAt: new Date(), lockedBy: null, lockedAt: null, lockExpiresAt: null } });
  r = (await retention().run({ policy: { monitoring_event: 90 }, apply: true })).find((x) => x.class === 'monitoring_event');
  assert.equal(r.deleted, 1);
});

test('retention role can read and delete events but not update them, and does not reach findings or protective actions', { skip }, async () => {
  await seed('x', 100);
  assert.equal((await ret.$queryRaw`SELECT count(*)::int AS n FROM monitoring_event`)[0].n, 1);
  await assert.rejects(ret.$executeRawUnsafe(`UPDATE monitoring_event SET tx_hash = 'x'`), /permission denied/);
  await assert.rejects(ret.$executeRawUnsafe('DELETE FROM monitoring_run'), /permission denied/);
  for (const t of ['security_finding', 'evidence', 'protective_action', 'protective_action_event', 'approval']) {
    await assert.rejects(ret.$executeRawUnsafe(`DELETE FROM ${t}`), /permission denied/, t);
  }
  await assert.rejects(api.$executeRawUnsafe('DELETE FROM monitoring_event'), /permission denied/);
});

test('events survive when only audit and snapshot classes run', { skip }, async () => {
  await seed('old', 400);
  await retention().run({ policy: { audit_log: 365, balance_snapshot: 90 }, apply: true });
  assert.deepEqual(await keys(), ['old']);
});
