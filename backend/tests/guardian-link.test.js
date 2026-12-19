import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alertAction, alertButtons, buttonUrl, guardianPath, guardianPathForFinding, namesApproval } from '../src/modules/notifications/guardian-link.js';
import { activityItems, activityNotification } from '../src/modules/notifications/activity.js';
import { buildNotifications } from '../src/modules/notifications/notifier.js';
import { createDeliverer } from '../src/modules/notifications/delivery.js';
import { createTelegramSender, inlineKeyboard } from '../src/modules/notifications/telegram.js';
import { createTelegramBot } from '../src/modules/notifications/telegram-bot.js';
import { safeReturnPath } from '../src/modules/auth/auth.routes.js';

const WALLET = '33333333-3333-4333-8333-333333333333';
const TOKEN = `0x${'c'.repeat(40)}`;
const SPENDER = `0x${'d'.repeat(40)}`;
const TOKEN_ACCOUNT = '7F5V5jjGqk1t8m9Ue5x2wqBvW3zYxRkN6pLhDf4sAaB1';
const DELEGATE = '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin';
const APP = 'https://usecupa.vercel.app';

test('guardianPath: EVM names wallet, network, token and spender; Solana names the token account', () => {
  assert.equal(guardianPath({ walletId: WALLET, networkId: 'ethereum', token: TOKEN, spender: SPENDER }), `/guardian/${WALLET}/ethereum/${TOKEN}/${SPENDER}`);
  assert.equal(guardianPath({ walletId: WALLET, networkId: 'solana-mainnet', token: TOKEN_ACCOUNT, spender: DELEGATE }), `/guardian/${WALLET}/solana-mainnet/${TOKEN_ACCOUNT}/${DELEGATE}`);
  assert.equal(guardianPath({ walletId: WALLET, networkId: 'solana-mainnet', token: TOKEN_ACCOUNT }), `/guardian/${WALLET}/solana-mainnet/${TOKEN_ACCOUNT}`);
  assert.equal(guardianPath({ walletId: WALLET }), `/guardian/${WALLET}`);
});

test('guardianPath: anything that is not a plain segment falls back to the wallet, or to nothing', () => {
  assert.equal(guardianPath({ walletId: WALLET, networkId: 'ethereum', token: '../x' }), `/guardian/${WALLET}`);
  assert.equal(guardianPath({ walletId: WALLET, networkId: 'eth?x=1', token: TOKEN }), `/guardian/${WALLET}`);
  assert.equal(guardianPath({ walletId: WALLET, networkId: 'ethereum', token: TOKEN, spender: 'a b' }), `/guardian/${WALLET}/ethereum/${TOKEN}`);
  assert.equal(guardianPath({ walletId: 'a/b' }), null);
  assert.equal(guardianPath({ walletId: null }), null);
});

test('every guardian path survives sign-in: the return path check accepts it as is', () => {
  for (const p of [
    guardianPath({ walletId: WALLET }),
    guardianPath({ walletId: WALLET, networkId: 'ethereum', token: TOKEN, spender: SPENDER }),
    guardianPath({ walletId: WALLET, networkId: 'solana-mainnet', token: TOKEN_ACCOUNT, spender: DELEGATE }),
  ]) assert.equal(safeReturnPath(p), p);
});

test('guardianPathForFinding: approval and delegate findings open their approval, other findings get none', () => {
  assert.equal(guardianPathForFinding({ findingKey: `approval_spender_risk:base:${TOKEN}|${SPENDER}` }, WALLET), `/guardian/${WALLET}/base/${TOKEN}/${SPENDER}`);
  assert.equal(guardianPathForFinding({ findingKey: `solana_token_delegate:solana-mainnet:${TOKEN_ACCOUNT}` }, WALLET), `/guardian/${WALLET}/solana-mainnet/${TOKEN_ACCOUNT}`);
  assert.equal(guardianPathForFinding({ findingKey: `wallet_address_reputation:ethereum:${SPENDER}` }, WALLET), null);
  assert.equal(guardianPathForFinding({ findingKey: 'approval_spender_risk:ethereum:broken' }, WALLET), null);
  assert.equal(guardianPathForFinding({}, WALLET), null);
});

test('buildNotifications: opened and escalated approval findings link to the approval, resolved ones to the wallet', () => {
  const f = { id: 'f1', severity: 'high', classification: 'potential_risk', title: 'Spender is flagged', uncertaintyNote: null, findingKey: `approval_spender_risk:ethereum:${TOKEN}|${SPENDER}` };
  const other = { ...f, id: 'f2', findingKey: `wallet_address_reputation:ethereum:${SPENDER}` };
  const rows = buildNotifications({ userId: 'u', walletId: WALLET, networkName: 'Ethereum', opened: [f, other], escalated: [f], resolved: [f] });
  assert.equal(rows[0].link, `/guardian/${WALLET}/ethereum/${TOKEN}/${SPENDER}`);
  assert.equal(rows[1].link, `/wallets/${WALLET}`);
  assert.equal(rows[2].link, `/guardian/${WALLET}/ethereum/${TOKEN}/${SPENDER}`);
  assert.equal(rows[3].link, `/wallets/${WALLET}`);
});

test('activity: a new EVM approval and a new Solana delegate link to that approval in Approval Guardian', () => {
  const evm = activityItems([{ id: 'e1', eventType: 'approval_observed', txHash: null, occurredAt: new Date(), evidence: { token: { address: TOKEN, symbol: 'USDC' }, spender: { address: SPENDER }, amountAsReported: 'Unlimited' } }], { ecosystem: 'evm', nativeSymbol: 'ETH' });
  const n = activityNotification(evm[0], null, { userId: 'u', walletId: WALLET, walletName: 'Main', networkId: 'ethereum', networkName: 'Ethereum', ecosystem: 'evm' });
  assert.equal(n.link, `/guardian/${WALLET}/ethereum/${TOKEN}/${SPENDER}`);

  const sol = activityItems([{ id: 'e2', eventType: 'delegate_observed', txHash: null, occurredAt: null, evidence: { tokenAccount: TOKEN_ACCOUNT, mint: 'So11111111111111111111111111111111111111112', delegate: DELEGATE, delegatedAmount: '5', decimals: 0, baseline: false } }], { ecosystem: 'solana', nativeSymbol: 'SOL' });
  const m = activityNotification(sol[0], null, { userId: 'u', walletId: WALLET, walletName: 'Main', networkId: 'solana-mainnet', networkName: 'Solana', ecosystem: 'solana' });
  assert.equal(m.link, `/guardian/${WALLET}/solana-mainnet/${TOKEN_ACCOUNT}/${DELEGATE}`);
});

test('buttonUrl: only https on a public host name, which Telegram accepts on a button', () => {
  assert.equal(buttonUrl(APP, `/guardian/${WALLET}`), `${APP}/guardian/${WALLET}`);
  assert.equal(buttonUrl('http://usecupa.vercel.app', '/guardian'), null);
  assert.equal(buttonUrl('https://localhost:3000', '/guardian'), null);
  assert.equal(buttonUrl('https://127.0.0.1', '/guardian'), null);
  assert.equal(buttonUrl('https://intranet', '/guardian'), null);
  assert.equal(buttonUrl('https://user:pw@usecupa.vercel.app', '/guardian'), null);
  assert.equal(buttonUrl(null, '/guardian'), null);
  assert.equal(buttonUrl(APP, 'guardian'), null);
  assert.equal(buttonUrl('not a url', '/guardian'), null);
});

test('alertAction: Revoke on approval alerts, Check approvals on risky transactions, nothing on the rest', () => {
  const approvalLink = `/guardian/${WALLET}/ethereum/${TOKEN}/${SPENDER}`;
  assert.deepEqual(alertAction({ kind: 'finding_opened', severity: 'high', link: approvalLink }), { text: 'Revoke in Approval Guardian', path: approvalLink });
  assert.deepEqual(alertAction({ kind: 'activity', severity: 'high', link: `/wallets/${WALLET}` }), { text: 'Check approvals', path: `/guardian/${WALLET}` });
  assert.deepEqual(alertAction({ kind: 'activity', severity: 'critical', link: `/wallets/${WALLET}` }), { text: 'Check approvals', path: `/guardian/${WALLET}` });
  assert.equal(alertAction({ kind: 'activity', severity: 'informational', link: `/wallets/${WALLET}` }), null);
  assert.equal(alertAction({ kind: 'finding_resolved', severity: 'high', link: `/wallets/${WALLET}` }), null);
  assert.equal(alertAction({ kind: 'activity', severity: 'high', link: null }), null);
  assert.equal(namesApproval(`/guardian/${WALLET}`), false);
  assert.equal(namesApproval(approvalLink), true);
  assert.deepEqual(alertButtons({ kind: 'finding_opened', severity: 'high', link: approvalLink }, APP), [[{ text: 'Revoke in Approval Guardian', url: `${APP}${approvalLink}` }]]);
  assert.equal(alertButtons({ kind: 'finding_opened', severity: 'high', link: approvalLink }, 'http://localhost:3000'), null);
});

test('inlineKeyboard: keeps http(s) buttons with text, drops the rest', () => {
  assert.deepEqual(inlineKeyboard([[{ text: 'Revoke', url: 'https://a.b/c' }, { text: 'x', url: 'javascript:alert(1)' }, { text: '', url: 'https://a.b' }]]), { inline_keyboard: [[{ text: 'Revoke', url: 'https://a.b/c' }]] });
  assert.equal(inlineKeyboard([[{ text: 'x', url: 'tg://x' }]]), null);
  assert.equal(inlineKeyboard(null), null);
});

function fakeFetch(statuses) {
  const bodies = [];
  const fetchImpl = async (url, init) => {
    bodies.push(JSON.parse(init.body));
    const status = statuses.shift() ?? 200;
    return { ok: status === 200, status };
  };
  return { fetchImpl, bodies };
}

test('sender: buttons go out as an inline keyboard, and a refused button never loses the alert', async () => {
  const ok = fakeFetch([200]);
  await createTelegramSender({ botToken: 't', fetchImpl: ok.fetchImpl }).sendMessage(1, 'hi', { buttons: [[{ text: 'Revoke in Approval Guardian', url: `${APP}/guardian/${WALLET}` }]] });
  assert.deepEqual(ok.bodies[0].reply_markup, { inline_keyboard: [[{ text: 'Revoke in Approval Guardian', url: `${APP}/guardian/${WALLET}` }]] });

  const refused = fakeFetch([400, 200]);
  await createTelegramSender({ botToken: 't', fetchImpl: refused.fetchImpl }).sendMessage(1, 'hi', { buttons: [[{ text: 'Revoke', url: `${APP}/guardian/${WALLET}` }]] });
  assert.equal(refused.bodies.length, 2);
  assert.ok(refused.bodies[0].reply_markup);
  assert.equal(refused.bodies[1].reply_markup, undefined);
  assert.equal(refused.bodies[1].text, 'hi');

  const plain = fakeFetch([400]);
  await assert.rejects(createTelegramSender({ botToken: 't', fetchImpl: plain.fetchImpl }).sendMessage(1, 'hi'), (e) => e.permanent === true);
  assert.equal(plain.bodies.length, 1);
  assert.equal(plain.bodies[0].reply_markup, undefined);
});

test('deliverer: a Telegram approval alert carries the Revoke button; a routine one carries none', async () => {
  const notes = {
    a: { id: 'a', userId: 'u', kind: 'finding_opened', severity: 'high', title: 'High potential risk on Ethereum', body: 'Spender is flagged', link: `/guardian/${WALLET}/ethereum/${TOKEN}/${SPENDER}` },
    b: { id: 'b', userId: 'u', kind: 'activity', severity: 'informational', title: 'Received 1 ETH on Ethereum', body: 'Wallet: Main', link: `/wallets/${WALLET}` },
  };
  const sent = [];
  const prisma = {
    notificationDelivery: { findMany: async () => [{ id: 'd1', notificationId: 'a', channel: 'telegram', attempts: 0 }, { id: 'd2', notificationId: 'b', channel: 'telegram', attempts: 0 }], update: async () => ({ status: 'sent' }) },
    notification: { findUnique: async ({ where }) => notes[where.id] },
    telegramLink: { findUnique: async () => ({ chatId: 5n }) },
  };
  const telegram = { configured: true, sendMessage: async (chatId, text, opts) => sent.push({ chatId, text, opts }) };
  const r = await createDeliverer({ prisma, telegram, appUrl: APP }).run();
  assert.equal(r.sent, 2);
  assert.deepEqual(sent[0].opts.buttons, [[{ text: 'Revoke in Approval Guardian', url: `${APP}/guardian/${WALLET}/ethereum/${TOKEN}/${SPENDER}` }]]);
  assert.match(sent[0].text, new RegExp(`${APP}/guardian/${WALLET}/ethereum/`));
  assert.equal(sent[1].opts.buttons, null);
});

const LINKED = 42;
function botWith(guardian, appUrl = APP) {
  const prisma = {
    telegramLink: { findUnique: async ({ where }) => (where.chatId === BigInt(LINKED) ? { userId: 'u', chatId: BigInt(LINKED) } : null) },
    user: { findUnique: async () => ({ id: 'u', status: 'active', deletedAt: null, emailVerifiedAt: new Date() }) },
  };
  const services = {
    wallets: { listWallets: async () => ({ items: [{ id: WALLET, label: 'Main', address: TOKEN_ACCOUNT, ecosystem: guardian.ecosystem }] }) },
    security: {}, publicScan: {}, investigator: {}, notifications: {},
    protection: { approvals: async () => guardian },
  };
  return createTelegramBot({ prisma, services, appUrl });
}

const evmGuardian = (connected) => ({
  ecosystem: 'evm', connected,
  networks: [{ networkId: 'ethereum', name: 'Ethereum', list: { status: 'available' }, allowanceRead: { status: 'available' }, items: [
    { networkId: 'ethereum', kind: 'allowance', state: 'active', isUnlimited: true, token: { symbol: 'USDC', address: TOKEN }, spender: { name: 'Router', address: SPENDER } },
    { networkId: 'ethereum', kind: 'allowance', state: 'revoked', isUnlimited: false, token: { symbol: 'DAI', address: TOKEN }, spender: { name: null, address: SPENDER } },
  ] }],
});

test('/approvals on a connected EVM wallet: one Revoke button per active approval, on that approval', async () => {
  const out = await botWith(evmGuardian(true)).handle({ chatId: LINKED, text: '/approvals 1' });
  const last = out[out.length - 1];
  assert.deepEqual(last.buttons, [[{ text: 'Revoke USDC · Router', url: `${APP}/guardian/${WALLET}/ethereum/${TOKEN}/${SPENDER}` }]]);
  assert.match(last.text, /tap a button below/);
});

test('/approvals on a connected Solana wallet: the Revoke button opens the delegate on its token account', async () => {
  const g = { ecosystem: 'solana', connected: true, networks: [{ networkId: 'solana-mainnet', name: 'Solana', list: { status: 'available' }, allowanceRead: { status: 'available' }, items: [
    { networkId: 'solana-mainnet', kind: 'delegate', state: 'active', isUnlimited: false, token: { symbol: null, address: TOKEN_ACCOUNT }, spender: { name: null, address: DELEGATE } },
  ] }] };
  const out = await botWith(g).handle({ chatId: LINKED, text: '/approvals 1' });
  const last = out[out.length - 1];
  assert.equal(last.buttons.length, 1);
  assert.match(last.buttons[0][0].text, /^Revoke delegate 9xQeWv…VFin$/);
  assert.equal(last.buttons[0][0].url, `${APP}/guardian/${WALLET}/solana-mainnet/${TOKEN_ACCOUNT}/${DELEGATE}`);
});

test('/approvals on a watch-only wallet: one button to connect it first, no Revoke', async () => {
  const out = await botWith(evmGuardian(false)).handle({ chatId: LINKED, text: '/approvals 1' });
  const last = out[out.length - 1];
  assert.deepEqual(last.buttons, [[{ text: 'Connect wallet to revoke', url: `${APP}/wallets/${WALLET}` }]]);
  assert.match(last.text, /watch-only/);
});

test('/approvals: no buttons when nothing is active, or when the app address cannot go on a button', async () => {
  const none = { ...evmGuardian(true), networks: [{ ...evmGuardian(true).networks[0], items: [] }] };
  const a = await botWith(none).handle({ chatId: LINKED, text: '/approvals 1' });
  assert.equal(a.some((m) => m.buttons), false);
  const local = await botWith(evmGuardian(true), 'http://localhost:3000').handle({ chatId: LINKED, text: '/approvals 1' });
  assert.equal(local.some((m) => m.buttons), false);
  assert.doesNotMatch(local.map((m) => m.text).join('\n'), /tap a button/);
});

test('buildNotifications: a finding title ends with a full stop before its note', () => {
  const f = { id: 'f1', severity: 'medium', classification: 'potential_risk', title: '$YAPYO: GoPlus reports slippage modifiable', uncertaintyNote: 'Reported by GoPlus from its contract analysis. CUPA has not independently confirmed it.' };
  const [row] = buildNotifications({ userId: 'u', walletId: 'w', networkName: 'Arbitrum One', opened: [f] });
  assert.equal(row.body, '$YAPYO: GoPlus reports slippage modifiable. Reported by GoPlus from its contract analysis. CUPA has not independently confirmed it.');
  const [plain] = buildNotifications({ userId: 'u', walletId: 'w', opened: [{ ...f, title: 'Already ends.', uncertaintyNote: null }] });
  assert.equal(plain.body, 'Already ends.');
});
