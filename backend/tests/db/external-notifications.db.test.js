// Email and Telegram delivery against real PostgreSQL with the real cupa_api and cupa_worker roles.
// Email and Telegram senders are fakes (MOCK). No provider is contacted.
// Skipped unless TEST_DATABASE_URL, TEST_API_DATABASE_URL and TEST_WORKER_DATABASE_URL are set.
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { PrismaClient } from '@prisma/client';
import { clearDependents } from './cleanup.js';
import { createDeliverer, planDeliveries } from '../../src/modules/notifications/delivery.js';
import { createTelegramLinks, TelegramDeliveryError } from '../../src/modules/notifications/telegram.js';
import { createNotificationsService } from '../../src/modules/notifications/notifications.service.js';

const url = process.env.TEST_DATABASE_URL;
const apiUrl = process.env.TEST_API_DATABASE_URL;
const workerUrl = process.env.TEST_WORKER_DATABASE_URL;
const skip = url && apiUrl && workerUrl ? false : 'database URLs not set';
const config = { email: { provider: 'resend', apiKey: 'k', from: 'a@b.test' }, telegram: { botToken: '1:abc', botUsername: 'cupa_bot', webhookSecret: 'wh-secret-123' } };
let owner; let api; let worker; let alice; let bob; let links; let svc; let clock;

before(async () => {
  if (skip) return;
  owner = new PrismaClient({ datasources: { db: { url } } });
  api = new PrismaClient({ datasources: { db: { url: apiUrl } } });
  worker = new PrismaClient({ datasources: { db: { url: workerUrl } } });
});
beforeEach(async () => {
  if (skip) return;
  clock = new Date('2026-12-09T12:00:00Z');
  for (const t of ['user_session', 'auth_token', 'user_password', 'oauth_identity']) await owner.$executeRawUnsafe(`DELETE FROM ${t}`);
  await clearDependents(owner);
  for (const t of ['monitoring_event', 'monitoring_run', 'wallet_network', 'wallet_connection', 'wallet', 'app_user']) await owner.$executeRawUnsafe(`DELETE FROM ${t}`);
  const v = (n) => ({ data: { email: `${n}@example.com`, name: n, emailVerifiedAt: new Date() } });
  alice = { userId: (await api.user.create(v('alice'))).id };
  bob = { userId: (await api.user.create(v('bob'))).id };
  links = createTelegramLinks({ prisma: api, config, now: () => clock });
  svc = createNotificationsService({ prisma: api, config });
});
after(async () => Promise.all([owner?.$disconnect(), api?.$disconnect(), worker?.$disconnect()]));

const note = (userId, severity, key) => owner.notification.create({ data: { userId, kind: 'finding_opened', severity, title: `T ${key}`, body: 'B', link: '/threats', dedupKey: key } });
const linkChat = async (auth, chatId) => {
  const { url: u } = await links.startLink(auth);
  const code = u.split('start=')[1];
  return links.handleUpdate({ message: { chat: { id: chatId, type: 'private' }, text: `/start ${code}` } }, 'wh-secret-123');
};
const fakeEmail = (sent, fail) => ({ configured: true, async send(m) { if (fail) throw fail; sent.push(m); } });
const fakeTg = (sent, fail) => ({ configured: true, async sendMessage(c, t) { if (fail) throw fail; sent.push({ c, t }); } });
const deliverer = (email, telegram) => createDeliverer({ prisma: worker, email, telegram, appUrl: 'https://app.test', from: 'a@b.test' });

test('link flow: code is single use, expires, and a wrong secret is refused', { skip }, async () => {
  const r = await linkChat(alice, 555);
  assert.match(r.reply.text, /^Linked/);
  assert.equal((await links.status(alice)).linked, true);
  assert.equal((await links.status(bob)).linked, false);
  // Reuse of the same code fails.
  const { url: u } = await links.startLink(bob);
  const code = u.split('start=')[1];
  assert.equal((await links.handleUpdate({ message: { chat: { id: 777, type: 'private' }, text: `/start ${code}` } }, 'wh-secret-123')).reply.text.startsWith('Linked'), true);
  assert.match((await links.handleUpdate({ message: { chat: { id: 888, type: 'private' }, text: `/start ${code}` } }, 'wh-secret-123')).reply.text, /expired or was already used/);
  // Expiry.
  const e = (await links.startLink(alice)).url.split('start=')[1];
  clock = new Date(clock.getTime() + 16 * 60 * 1000);
  assert.match((await links.handleUpdate({ message: { chat: { id: 555, type: 'private' }, text: `/start ${e}` } }, 'wh-secret-123')).reply.text, /expired/);
  // Wrong or missing secret.
  assert.equal((await links.handleUpdate({}, 'nope')).status, 401);
  assert.equal((await links.handleUpdate({}, undefined)).status, 401);
  // Only a hash is stored.
  const rows = await owner.telegramLinkCode.findMany();
  assert.ok(rows.every((x) => x.codeHash.length === 64 && !u.includes(x.codeHash)));
});

test('a chat already linked to another account is refused', { skip }, async () => {
  await linkChat(alice, 555);
  assert.match((await linkChat(bob, 555)).reply.text, /already linked/);
  assert.equal((await links.status(bob)).linked, false);
});

test('group chats and non-start text never link', { skip }, async () => {
  const code = (await links.startLink(alice)).url.split('start=')[1];
  const r = await links.handleUpdate({ message: { chat: { id: 1, type: 'group' }, text: `/start ${code}` } }, 'wh-secret-123');
  assert.equal(r.reply, null);
  assert.equal((await links.status(alice)).linked, false);
});

test('preferences: external channels are opt in, Telegram needs a link, email needs a provider', { skip }, async () => {
  let p = await svc.preferences(alice);
  assert.deepEqual(p.externalChannels.map((c) => [c.channel, c.enabled]), [['email', false], ['telegram', false]]);
  await assert.rejects(svc.setPreferences(alice, { channel: 'telegram', enabled: true }), /Link Telegram/);
  await linkChat(alice, 555);
  p = await svc.setPreferences(alice, { channel: 'telegram', enabled: true, minSeverity: 'high' });
  assert.equal(p.externalChannels[1].enabled, true);
  assert.equal(p.externalChannels[1].minSeverity, 'high');
  p = await svc.setPreferences(alice, { channel: 'email', enabled: true });
  assert.equal(p.externalChannels[0].enabled, true);
  const off = createNotificationsService({ prisma: api, config: { ...config, email: { provider: 'none' } } });
  await assert.rejects(off.setPreferences(bob, { channel: 'email', enabled: true }), /not set up/);
  // Unlink turns Telegram off.
  await links.unlink(alice);
  assert.equal((await svc.preferences(alice)).externalChannels[1].enabled, false);
});

test('plan: only opted in channels, severity floor, no duplicates, other users untouched', { skip }, async () => {
  await linkChat(alice, 555);
  await svc.setPreferences(alice, { channel: 'telegram', enabled: true, minSeverity: 'high' });
  await svc.setPreferences(alice, { channel: 'email', enabled: true });
  const lo = await note(alice.userId, 'low', 'k1');
  const med = await note(alice.userId, 'medium', 'k2');
  const hi = await note(alice.userId, 'critical', 'k3');
  const bobNote = await note(bob.userId, 'critical', 'k4');
  const plan = () => worker.$transaction((tx) => planDeliveries(tx, { userId: alice.userId, dedupKeys: ['k1', 'k2', 'k3'] }));
  assert.equal(await plan(), 3); // email: medium and critical. telegram: critical.
  assert.equal(await plan(), 0);
  const rows = await owner.notificationDelivery.findMany();
  const has = (n, ch) => rows.some((r) => r.notificationId === n.id && r.channel === ch);
  assert.equal(has(lo, 'email'), false);
  assert.equal(has(med, 'email'), true);
  assert.equal(has(med, 'telegram'), false);
  assert.equal(has(hi, 'telegram'), true);
  assert.equal(rows.some((r) => r.notificationId === bobNote.id), false);
});

test('deliverer sends, retries a transient failure, and stops on a permanent one', { skip }, async () => {
  await linkChat(alice, 555);
  await svc.setPreferences(alice, { channel: 'telegram', enabled: true, minSeverity: 'low' });
  await svc.setPreferences(alice, { channel: 'email', enabled: true, minSeverity: 'low' });
  await note(alice.userId, 'high', 'k1');
  await worker.$transaction((tx) => planDeliveries(tx, { userId: alice.userId, dedupKeys: ['k1'] }));
  const mail = []; const tg = [];
  // Email fails transiently three times, Telegram blocked permanently.
  const d1 = deliverer(fakeEmail(mail, new Error('timeout')), fakeTg(tg, new TelegramDeliveryError('blocked', { permanent: true })));
  await d1.run();
  let rows = await owner.notificationDelivery.findMany();
  assert.equal(rows.find((r) => r.channel === 'telegram').status, 'failed');
  assert.equal(rows.find((r) => r.channel === 'telegram').attempts, 1);
  assert.equal(rows.find((r) => r.channel === 'email').status, 'queued');
  await d1.run();
  await d1.run();
  rows = await owner.notificationDelivery.findMany();
  assert.equal(rows.find((r) => r.channel === 'email').status, 'failed');
  assert.equal(rows.find((r) => r.channel === 'email').attempts, 3);
  // The notification itself is unchanged.
  assert.equal((await owner.notification.count()), 1);
  // A fresh delivery succeeds and sends once.
  await owner.notificationDelivery.deleteMany();
  await owner.notificationDelivery.createMany({ data: [{ notificationId: (await owner.notification.findFirst()).id, channel: 'email' }, { notificationId: (await owner.notification.findFirst()).id, channel: 'telegram' }] });
  const ok = deliverer(fakeEmail(mail), fakeTg(tg));
  assert.equal((await ok.run()).sent, 2);
  assert.equal((await ok.run()).processed, 0);
  assert.equal(mail.length, 1);
  assert.equal(mail[0].to, 'alice@example.com');
  assert.equal(tg[0].c, '555');
  assert.match(tg[0].t, /never signs or sends transactions/);
});

test('missing provider and unverified email are recorded as failed, not sent', { skip }, async () => {
  await owner.user.update({ where: { id: alice.userId }, data: { emailVerifiedAt: null } });
  const n = await note(alice.userId, 'high', 'k1');
  await owner.notificationDelivery.createMany({ data: [{ notificationId: n.id, channel: 'email' }, { notificationId: n.id, channel: 'telegram' }] });
  const mail = [];
  await deliverer(fakeEmail(mail), { configured: false }).run();
  const rows = await owner.notificationDelivery.findMany();
  assert.deepEqual(rows.map((r) => [r.channel, r.status, r.lastError]).sort(), [['email', 'failed', 'email_not_verified'], ['telegram', 'failed', 'telegram_not_configured']]);
  assert.equal(mail.length, 0);
});

test('grants: the API role cannot write deliveries or read other users link rows through the service', { skip }, async () => {
  await assert.rejects(api.notificationDelivery.create({ data: { notificationId: (await note(alice.userId, 'low', 'k9')).id, channel: 'email' } }), /permission denied|denied/i);
  await linkChat(alice, 555);
  assert.equal((await links.status(bob)).linked, false);
  await assert.rejects(worker.telegramLink.create({ data: { userId: bob.userId, chatId: 9n } }), /permission denied|denied/i);
});
