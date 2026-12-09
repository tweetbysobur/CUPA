// Email and Telegram adapters against a fake fetch (MOCK). These prove request shape and error
// handling only. They are not evidence that Resend, Postmark or Telegram accept the requests.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createEmailProvider } from '../src/modules/auth/email.js';
import { createTelegramSender } from '../src/modules/notifications/telegram.js';
import { messageFor } from '../src/modules/notifications/delivery.js';
import { parsePreferences } from '../src/modules/notifications/notifications.service.js';

const res = (status, body = '{}') => ({ ok: status < 300, status, text: async () => body, json: async () => JSON.parse(body) });
const cap = (status) => { const calls = []; return { calls, fetchImpl: async (u, o) => { calls.push({ u, o }); return res(status, '{"secret":"BODY-MUST-NOT-LEAK"}'); } }; };

test('resend sends a bearer request and never leaks the response body', async () => {
  const ok = cap(200);
  await createEmailProvider({ email: { provider: 'resend', apiKey: 'k-test', from: 'a@b.test' } }, { fetchImpl: ok.fetchImpl }).send({ to: 'u@x.test', from: 'a@b.test', subject: 's', text: 't' });
  assert.equal(ok.calls[0].u, 'https://api.resend.com/emails');
  assert.equal(ok.calls[0].o.headers.authorization, 'Bearer k-test');
  const bad = cap(500);
  await assert.rejects(createEmailProvider({ email: { provider: 'resend', apiKey: 'k', from: 'a@b.test' } }, { fetchImpl: bad.fetchImpl }).send({ to: 'u@x.test', from: 'a@b.test', subject: 's', text: 't' }), (e) => !/BODY-MUST-NOT-LEAK/.test(e.message));
});

test('postmark uses the server token header', async () => {
  const ok = cap(200);
  await createEmailProvider({ email: { provider: 'postmark', apiKey: 'pm-test', from: 'a@b.test' } }, { fetchImpl: ok.fetchImpl }).send({ to: 'u@x.test', from: 'a@b.test', subject: 's', text: 't' });
  assert.equal(ok.calls[0].u, 'https://api.postmarkapp.com/email');
  assert.equal(ok.calls[0].o.headers['x-postmark-server-token'], 'pm-test');
});

test('telegram sender: success, permanent 403, retryable 500, unreachable hides the token', async () => {
  const ok = cap(200);
  await createTelegramSender({ botToken: '123:abc', fetchImpl: ok.fetchImpl }).sendMessage(42, 'hi');
  assert.match(ok.calls[0].u, /\/bot123:abc\/sendMessage$/);
  assert.equal(JSON.parse(ok.calls[0].o.body).chat_id, '42');
  await assert.rejects(createTelegramSender({ botToken: 't', fetchImpl: cap(403).fetchImpl }).sendMessage(1, 'x'), (e) => e.permanent === true);
  await assert.rejects(createTelegramSender({ botToken: 't', fetchImpl: cap(500).fetchImpl }).sendMessage(1, 'x'), (e) => e.permanent === false);
  await assert.rejects(createTelegramSender({ botToken: 'SECRET-TOKEN', fetchImpl: async () => { throw new Error('connect SECRET-TOKEN failed'); } }).sendMessage(1, 'x'), (e) => !/SECRET-TOKEN/.test(e.message));
  assert.equal(createTelegramSender({ botToken: '' }).configured, false);
});

test('message text carries the title, body, link and the read-only statement', () => {
  const m = messageFor({ title: 'High risk', body: 'Unlimited approval found.', link: '/threats/1' }, 'https://app.test');
  assert.match(m.text, /High risk/);
  assert.match(m.text, /https:\/\/app\.test\/threats\/1/);
  assert.match(m.text, /never signs or sends transactions/);
});

test('preferences accept a channel and reject unknown ones', () => {
  assert.deepEqual(parsePreferences({ channel: 'email', enabled: true }), { channel: 'email', enabled: true });
  assert.throws(() => parsePreferences({ channel: 'sms', enabled: true }), /channel/);
});
