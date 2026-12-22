// Telegram bot commands with fake services (MOCK). Proves which chats see account data, what each
// command says and that limits apply. Not evidence that Telegram accepts the messages.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import express from 'express';
import request from 'supertest';
import { BOT_COMMANDS, chatMarkup, chunkText, createTelegramBot, investigationText, parseCommand, scoreLine, sendInvestigationToTelegram } from '../src/modules/notifications/telegram-bot.js';
import { createTelegramLinks } from '../src/modules/notifications/telegram.js';
import { b, plainText, toTelegramHtml } from '../src/modules/notifications/telegram-format.js';
import { createTelegramWebhookRouter } from '../src/modules/notifications/notifications.routes.js';
import { TooManyRequestsError, ValidationError } from '../src/utils/errors.js';

const USER = '11111111-1111-4111-8111-111111111111';
const INV = '22222222-2222-4222-8222-222222222222';
const LINKED_CHAT = 42;
const ADDR = '0x5aaeb6053f3e94c9b9a09f33669435e7ef1beaed';
// An address that is not saved yet, for /add.
const NEW_ADDR = '0xfb6916095ca1df60bb79ce92ce3ea74c37c5d359';
const NETWORKS = [
  { id: 'solana-mainnet', ecosystem: 'solana', name: 'Solana Mainnet' },
  { id: 'ethereum', ecosystem: 'evm', name: 'Ethereum' },
  { id: 'base', ecosystem: 'evm', name: 'Base' },
  { id: 'arbitrum', ecosystem: 'evm', name: 'Arbitrum One' },
  { id: 'bnb-smart-chain', ecosystem: 'evm', name: 'BNB Smart Chain' },
  { id: 'polygon', ecosystem: 'evm', name: 'Polygon PoS' },
  { id: 'monad', ecosystem: 'evm', name: 'Monad' },
];

function fakePrisma({ verified = true, status = 'active' } = {}) {
  return {
    telegramLink: {
      findUnique: async ({ where }) => {
        if (where.chatId !== undefined) return where.chatId === BigInt(LINKED_CHAT) ? { userId: USER, chatId: BigInt(LINKED_CHAT) } : null;
        return where.userId === USER ? { userId: USER, chatId: BigInt(LINKED_CHAT) } : null;
      },
    },
    user: { findUnique: async () => ({ id: USER, status, deletedAt: null, emailVerifiedAt: verified ? new Date() : null }) },
    investigation: {
      findUnique: async () => ({ id: INV, userId: USER, question: 'Is my wallet ok?', status: 'completed', explanation: 'One approval is unlimited.', guardNotes: [], createdAt: new Date(), parentInvestigationId: null }),
    },
  };
}

function fakeServices(calls = []) {
  const net = (over = {}) => ({ networkId: 'ethereum', name: 'Ethereum', assessment: { score: 12, category: 'low', atLeast: false, state: 'findings' }, findings: [{ id: 'f' }], unavailableChecks: [], assessmentPending: null, ...over });
  return {
    wallets: {
      listWallets: async (auth) => { calls.push(['wallets', auth.userId]); return { items: [{ id: 'w1', label: 'Main', address: ADDR }] }; },
      listNetworks: async () => NETWORKS,
    },
    security: {
      walletSecurity: async () => ({ networks: [net(), net({ networkId: 'base', name: 'Base', assessment: null, findings: [] })] }),
      threats: async () => ({ counts: { critical: 0, high: 1, medium: 0, low: 0, informational: 0 }, items: [{ severity: 'high', title: 'Unlimited approval to an unverified contract', walletLabel: 'Main', walletAddress: ADDR, networkName: 'Ethereum' }] }),
    },
    publicScan: {
      scan: async (networkId, address) => {
        calls.push(['scan', networkId, address]);
        return {
          address, network: { id: networkId, name: networkId === 'base' ? 'Base' : 'Ethereum' },
          reputation: { status: 'completed', outcome: 'no_indicator', severity: null, title: null },
          approvalList: null,
          summary: { approvals: 2, flagged: 1, unlimited: 1 },
          approvals: [{ token: { symbol: 'USDT', address: ADDR }, spender: { name: null, address: ADDR }, outcome: 'potential_risk', severity: 'high', title: 'Spender is on a doubt list' }],
        };
      },
    },
    investigator: {
      create: async (auth, body, opts) => { calls.push(['ask', body.question, opts]); return { id: INV }; },
      list: async () => ({ items: [{ id: INV }] }),
      get: async () => ({ id: INV, question: 'Is my wallet ok?', status: 'completed', explanation: 'One approval is unlimited.', guardNotes: [] }),
      reportPdf: async () => ({ filename: 'cupa-report.pdf', buffer: Buffer.from('%PDF') }),
    },
    notifications: {
      list: async () => ({ items: [{ severity: 'critical', title: 'New risky approval', createdAt: '2026-12-11T18:20:00.000Z' }] }),
      preferences: async () => ({ externalChannels: [{ channel: 'telegram', enabled: false, minSeverity: 'high' }] }),
      setPreferences: async (auth, body) => { calls.push(['prefs', body]); return { externalChannels: [{ channel: 'telegram', enabled: body.enabled, minSeverity: 'high' }] }; },
    },
  };
}

function fakeLimiter(over = new Set()) {
  const hits = [];
  return { hits, async hit(scope, id) { hits.push([scope, id]); if (over.has(scope)) throw new TooManyRequestsError(600); } };
}

const say = async (bot, chatId, text, extra = {}) => (await bot.handle({ chatId, text, ...extra }));
const textOf = (msgs) => plainText(msgs.map((m) => m.text ?? '').join('\n'));

test('parseCommand reads the command, a bot suffix and the arguments', () => {
  assert.deepEqual(parseCommand('/scan 0xabc base'), { name: 'scan', args: '0xabc base' });
  assert.deepEqual(parseCommand('/Wallets@CupaBot'), { name: 'wallets', args: '' });
  assert.equal(parseCommand('hello'), null);
});

test('a chat that is not linked sees no account data and gets the scan and the way to link', async () => {
  const calls = [];
  const bot = createTelegramBot({ prisma: fakePrisma(), services: fakeServices(calls) });
  for (const cmd of ['/wallets', '/findings', '/alerts', '/alerts_on', '/ask is it safe', '/answer', '/report']) {
    const t = textOf(await say(bot, 7, cmd));
    assert.match(t, /not linked to a CUPA account/, cmd);
  }
  assert.match(textOf(await say(bot, 7, '/help')), /\/scan <address or transaction>/);
  assert.equal(calls.length, 0);
});

test('a linked chat gets wallets with scores, findings and alerts', async () => {
  const bot = createTelegramBot({ prisma: fakePrisma(), services: fakeServices() });
  const w = textOf(await say(bot, LINKED_CHAT, '/wallets'));
  assert.match(w, /1\. Main \(0x5aae…eaed\)/);
  assert.match(w, /Ethereum: Low risk, 12 of 100, 1 open finding/);
  assert.match(w, /Base: Not assessed yet/);
  assert.doesNotMatch(w, /safe/i);
  assert.match(textOf(await say(bot, LINKED_CHAT, '/findings')), /1 open finding: 1 high\.\n\nHigh: Unlimited approval to an unverified contract \(Main, Ethereum\)/);
  const a = textOf(await say(bot, LINKED_CHAT, '/alerts'));
  assert.match(a, /Critical, 2026-12-11 18:20 UTC\nNew risky approval/);
  assert.match(a, /Telegram alerts are off/);
  const help = textOf(await say(bot, LINKED_CHAT, '/start'));
  for (const [c] of BOT_COMMANDS) assert.match(help, new RegExp(`/${c} - `));
});

test('alerts on and off change only the Telegram preference', async () => {
  const calls = [];
  const bot = createTelegramBot({ prisma: fakePrisma(), services: fakeServices(calls) });
  assert.match(textOf(await say(bot, LINKED_CHAT, '/alerts_on')), /on\. CUPA will send alerts of high severity and above/);
  assert.match(textOf(await say(bot, LINKED_CHAT, '/alerts_off')), /Telegram alerts are off/);
  assert.deepEqual(calls.filter((c) => c[0] === 'prefs').map((c) => c[1]), [{ channel: 'telegram', enabled: true }, { channel: 'telegram', enabled: false }]);
});

test('scan works without an account, under the landing page limits keyed by chat', async () => {
  const calls = [];
  const limiter = fakeLimiter();
  const bot = createTelegramBot({ prisma: fakePrisma(), limiter, services: fakeServices(calls) });
  const t = textOf(await say(bot, 7, `/scan ${ADDR} base`));
  assert.match(t, /Quick scan of 0x5aae…eaed on Base/);
  assert.match(t, /Approvals: 2, flagged: 1, unlimited: 1/);
  assert.match(t, /High: Spender is on a doubt list \(USDT to 0x5aae…eaed\)/);
  assert.deepEqual(limiter.hits, [['public_scan_ip', 'telegram:7'], ['public_scan_all', 'all']]);
  assert.deepEqual(calls[0], ['scan', 'base', ADDR]);
  // Bad input is answered before any limit is spent.
  assert.match(textOf(await say(bot, 7, '/scan 0x123')), /Enter a wallet, token or contract address, or a transaction hash/);
  assert.match(textOf(await say(bot, 7, `/scan ${ADDR} solana`)), /That is an EVM address/);
  assert.match(textOf(await say(bot, 7, `/scan ${ADDR} optimism`)), /covers solana, ethereum/);
  assert.equal(limiter.hits.length, 2);
  const capped = createTelegramBot({ prisma: fakePrisma(), limiter: fakeLimiter(new Set(['public_scan_ip'])), services: fakeServices() });
  assert.match(textOf(await say(capped, 7, `/scan ${ADDR}`)), /limit for this for now\. Try again in 10 minutes/);
});

test('a Solana address scans on Solana by default and lists delegates and risky tokens', async () => {
  const calls = [];
  const services = fakeServices(calls);
  services.publicScan.scan = async (networkId, address) => {
    calls.push(['scan', networkId, address]);
    return {
      ecosystem: 'solana', address, network: { id: networkId, name: 'Solana Mainnet' }, accountList: null,
      summary: { accounts: 3, delegated: 1, fullBalance: 1, riskyTokens: 1, tokenNotes: 2 },
      delegates: [{ outcome: 'confirmed_finding', severity: 'medium', title: 'USDC token account A111…1111: Toke…5DA can transfer your whole balance without asking you again' }],
      tokens: [{ outcome: 'confirmed_finding', severity: 'high', title: "Mint So11…1112: Toke…5DA is a permanent delegate and can move any holder's balance" }],
    };
  };
  const bot = createTelegramBot({ prisma: fakePrisma(), limiter: fakeLimiter(), services });
  const SOL = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM';
  const t = textOf(await say(bot, 7, `/scan ${SOL}`));
  assert.deepEqual(calls[0], ['scan', 'solana-mainnet', SOL]);
  assert.match(t, /Quick scan of 9WzDXw…AWWM on Solana Mainnet/);
  assert.match(t, /Token accounts: 3, with a delegate: 1, whole balance delegated: 1/);
  assert.match(t, /Medium: USDC token account/);
  assert.match(t, /High: Mint So11/);
  assert.match(t, /2 held tokens have a lower-level note/);
  assert.match(textOf(await say(bot, 7, `/scan ${SOL} base`)), /That is a Solana address/);
});

test('scan says what was sent: a transaction, a Solana token or an EVM contract', async () => {
  const services = fakeServices([]);
  const HASH = `0x${'ab'.repeat(32)}`;
  const MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
  const results = {
    [HASH]: { kind: 'transaction', ecosystem: 'evm', hash: HASH, network: { name: 'Base' }, lookup: { status: 'available' }, facts: ['The transaction was mined and succeeded.'], from: ADDR, to: ADDR, decoded: { function: { name: 'approve' } }, findings: [{ severity: 'medium', title: 'Granted an unlimited token allowance', note: 'Spender 0x1111. Check whether it is still active.' }] },
    [MINT]: { kind: 'token', ecosystem: 'solana', address: MINT, network: { name: 'Solana Mainnet' }, mint: { mintAuthority: null }, authority: { status: 'completed', outcome: 'confirmed_finding', severity: 'low', title: 'Mint EPjF…Dt1v: the freeze authority can freeze your token account' }, report: { status: 'completed', outcome: 'no_issue_detected', symbol: 'USDC' } },
    [ADDR]: { kind: 'contract', ecosystem: 'evm', address: ADDR, network: { name: 'Ethereum' }, contract: { isToken: true, proxy: { kind: 'eip1967' } }, reputation: { status: 'completed', outcome: 'no_issue_detected' }, report: { status: 'completed', outcome: 'potential_risk', severity: 'high', title: 'BAD: GoPlus reports is honeypot', symbol: 'BAD' } },
  };
  services.publicScan.scan = async (_n, input) => results[input];
  const bot = createTelegramBot({ prisma: fakePrisma(), limiter: fakeLimiter(), services });
  const tx = textOf(await say(bot, 7, `/scan ${HASH} base`));
  assert.match(tx, /Transaction 0xabab…abab on Base/);
  assert.match(tx, /Call: approve/);
  assert.match(tx, /Medium: Granted an unlimited token allowance\. Spender/);
  const tok = textOf(await say(bot, 7, `/scan ${MINT}`));
  assert.match(tok, /Quick scan of USDC EPjFWd…Dt1v on Solana Mainnet/);
  assert.match(tok, /This is a token \(Solana mint\)/);
  assert.match(tok, /Low: Mint EPjF…Dt1v: the freeze authority/);
  assert.match(tok, /Mint authority: none, so supply is fixed/);
  const c = textOf(await say(bot, 7, `/scan ${ADDR}`));
  assert.match(c, /This is a token contract\./);
  assert.match(c, /It is a proxy/);
  assert.match(c, /High: BAD: GoPlus reports is honeypot/);
  assert.match(textOf(await say(bot, 7, `/scan ${HASH} solana`)), /That is an EVM address or hash/);
});

test('ask queues an investigation that reports to Telegram, answer and report read the latest', async () => {
  const calls = [];
  const limiter = fakeLimiter();
  const bot = createTelegramBot({ prisma: fakePrisma(), limiter, services: fakeServices(calls) });
  assert.match(textOf(await say(bot, LINKED_CHAT, '/ask')), /Add your question/);
  assert.match(textOf(await say(bot, LINKED_CHAT, '/ask Which approvals look risky?')), /answer will be sent here/);
  assert.deepEqual(calls.find((c) => c[0] === 'ask'), ['ask', 'Which approvals look risky?', { notify: 'telegram' }]);
  assert.deepEqual(limiter.hits, [['investigation_user', USER]]);
  assert.match(textOf(await say(bot, LINKED_CHAT, '/answer')), /You asked: Is my wallet ok\?\n\nOne approval is unlimited\./);
  assert.match(textOf(await say(bot, LINKED_CHAT, '/report')), /cannot be sent from this chat yet/);
  const doc = await say(bot, LINKED_CHAT, '/report', { canSendFiles: true });
  assert.equal(doc[0].document.filename, 'cupa-report.pdf');
});

test('service errors that are safe to show are passed on, others are not', async () => {
  const services = fakeServices();
  services.investigator.create = async () => { throw new ValidationError('Ask a question of 3 to 2000 characters.'); };
  services.security.threats = async () => { throw new Error('db password leaked in message'); };
  const bot = createTelegramBot({ prisma: fakePrisma(), services });
  assert.match(textOf(await say(bot, LINKED_CHAT, '/ask hi')), /3 to 2000 characters/);
  const t = textOf(await say(bot, LINKED_CHAT, '/findings'));
  assert.doesNotMatch(t, /password/);
  assert.match(t, /did not work just now/);
});

test('an account that is disabled reads as not linked', async () => {
  const bot = createTelegramBot({ prisma: fakePrisma({ status: 'disabled' }), services: fakeServices() });
  assert.match(textOf(await say(bot, LINKED_CHAT, '/wallets')), /not linked/);
});

test('score lines follow the app: never safe, zero without full coverage is neutral', () => {
  assert.equal(scoreLine({ assessment: { score: 0, state: 'no_indicators_partial' } }), 'No risk indicators in the checks that ran, but coverage is incomplete');
  assert.equal(scoreLine({ assessment: { score: 40, category: 'medium', atLeast: true } }), 'Medium risk, at least 40 of 100');
  assert.equal(scoreLine({ assessment: null, unavailableChecks: [{}] }), 'Not assessed: every check was unavailable');
});

test('long text is split under the limit on line breaks', () => {
  const parts = chunkText(['a'.repeat(30), 'b'.repeat(30), 'c'.repeat(30)].join('\n'), 64);
  assert.deepEqual(parts, [`${'a'.repeat(30)}\n${'b'.repeat(30)}`, 'c'.repeat(30)]);
  assert.ok(chunkText('x'.repeat(150), 64).every((p) => p.length <= 64));
  assert.match(plainText(investigationText({ question: 'q', status: 'failed', failureReason: 'Ask again.' })), /Not answered\. Ask again\./);
});

test('worker sends a finished answer only to the linked chat', async () => {
  const sent = [];
  const sender = { configured: true, sendMessage: async (chatId, text) => sent.push([String(chatId), text]) };
  assert.deepEqual(await sendInvestigationToTelegram({ prisma: fakePrisma(), sender, investigationId: INV }), { sent: true });
  assert.equal(sent[0][0], String(LINKED_CHAT));
  assert.match(sent[0][1], /One approval is unlimited/);
  assert.deepEqual(await sendInvestigationToTelegram({ prisma: fakePrisma(), sender: { configured: false }, investigationId: INV }), { sent: false });
});

test('webhook: wrong secret 401, inline reply without a token, Bot API sends with one', async () => {
  const config = { telegram: { botUsername: 'CupaBot', webhookSecret: 'wh-secret-1234567890', botToken: null } };
  const bot = createTelegramBot({ prisma: fakePrisma(), services: fakeServices() });
  const update = { message: { chat: { id: LINKED_CHAT, type: 'private' }, text: '/findings' } };
  const app = (sender) => {
    const a = express();
    a.use(express.json());
    a.use('/t', createTelegramWebhookRouter({ config, telegramLinks: createTelegramLinks({ prisma: fakePrisma(), config, bot }), telegramSender: sender }));
    return a;
  };
  await request(app({ configured: false })).post('/t/webhook').set('x-telegram-bot-api-secret-token', 'nope').send(update).expect(401);
  const inline = await request(app({ configured: false })).post('/t/webhook').set('x-telegram-bot-api-secret-token', 'wh-secret-1234567890').send(update).expect(200);
  assert.equal(inline.body.method, 'sendMessage');
  assert.equal(inline.body.chat_id, LINKED_CHAT);
  assert.match(inline.body.text, /1 open finding/);
  const sent = [];
  const sender = { configured: true, sendMessage: async (id, text) => sent.push([id, text]), sendDocument: async (id, doc) => sent.push([id, doc.filename]) };
  const viaApi = await request(app(sender)).post('/t/webhook').set('x-telegram-bot-api-secret-token', 'wh-secret-1234567890').send(update).expect(200);
  assert.deepEqual(viaApi.body, { ok: true });
  assert.equal(sent.length, 1);
  assert.match(sent[0][1], /1 open finding/);
  // When the Bot API cannot be reached, the first text goes back in the webhook response.
  const down = { configured: true, sendMessage: async () => { throw new Error('unreachable'); } };
  const fallback = await request(app(down)).post('/t/webhook').set('x-telegram-bot-api-secret-token', 'wh-secret-1234567890').send(update).expect(200);
  assert.match(fallback.body.text, /1 open finding/);
  // Groups are ignored.
  const group = await request(app(sender)).post('/t/webhook').set('x-telegram-bot-api-secret-token', 'wh-secret-1234567890').send({ message: { chat: { id: 5, type: 'group' }, text: '/wallets' } }).expect(200);
  assert.deepEqual(group.body, { ok: true });
});

test('bold marks become HTML only at send time, and everything else is escaped', () => {
  assert.equal(toTelegramHtml(`${b('High')}: <script> & co`), '<b>High</b>: &lt;script&gt; &amp; co');
  // A label or question can never open a tag of its own.
  assert.equal(toTelegramHtml(`${b('<b>x</b>')}`), '<b>&lt;b&gt;x&lt;/b&gt;</b>');
  // A chunk cut through a bold part is sent plain, never as broken HTML.
  assert.equal(toTelegramHtml('\u0001half'), 'half');
  assert.equal(chatMarkup('**Verdict:** two approvals\n- one unlimited'), `${b('Verdict:')} two approvals\n• one unlimited`);
});

test('the webhook reply is sent in HTML mode with the verdict in bold', async () => {
  const config = { telegram: { botUsername: 'CupaBot', webhookSecret: 'wh-secret-1234567890', botToken: null } };
  const bot = createTelegramBot({ prisma: fakePrisma(), services: fakeServices() });
  const a = express();
  a.use(express.json());
  a.use('/t', createTelegramWebhookRouter({ config, telegramLinks: createTelegramLinks({ prisma: fakePrisma(), config, bot }), telegramSender: { configured: false } }));
  const r = await request(a).post('/t/webhook').set('x-telegram-bot-api-secret-token', 'wh-secret-1234567890').send({ message: { chat: { id: LINKED_CHAT, type: 'private' }, text: '/findings' } }).expect(200);
  assert.equal(r.body.parse_mode, 'HTML');
  assert.match(r.body.text, /^<b>1 open finding<\/b>: 1 high\./);
  assert.match(r.body.text, /<b>High<\/b>: Unlimited approval/);
});

test('/approvals says why a network could not be read: not supported, partial list, busy, or a glitch', async () => {
  const calls = [];
  const services = fakeServices(calls);
  const net = (name, status, reason) => ({ name, list: { status, reason }, allowanceRead: { status: 'available', reason: null }, items: [] });
  services.protection = {
    approvals: async () => ({
      ecosystem: 'evm',
      connected: true,
      networks: [
        net('Ethereum', 'partial', null),
        net('Arbitrum One', 'unavailable', 'missing_data'),
        net('Monad', 'unavailable', 'unsupported_capability'),
        net('Base', 'unavailable', 'rate_limited'),
        net('Polygon', 'unavailable', 'provider_error'),
      ],
    }),
  };
  const bot = createTelegramBot({ prisma: fakePrisma(), limiter: fakeLimiter(), services, appUrl: 'https://app.test' });
  const ap = textOf(await say(bot, LINKED_CHAT, '/approvals 1'));
  assert.match(ap, /Not fully read\./);
  assert.match(ap, /Arbitrum One: GoPlus only has part of this wallet's approvals right now, so the list is not shown\. CUPA asks again on the next check\./);
  assert.match(ap, /Monad: approvals are not supported on this network yet, so CUPA cannot list them\./);
  assert.match(ap, /Base: the data provider is busy\. Try \/approvals again in a minute\./);
  assert.match(ap, /Polygon: could not be read just now\. That is not a sign there are none\./);
  assert.doesNotMatch(ap, /Ethereum:/);
});

test('a linked chat can run the product: portfolio, approvals, check and add', async () => {
  const calls = [];
  const services = fakeServices(calls);
  services.portfolio = { portfolio: async () => ({ wallets: [{ id: 'w1' }], totals: { valuedUsd: 1234.5, valuedAssets: 2, unpricedAssets: 1, wallets: 1, networks: 2, networksPartial: 0, networksUnavailable: 1 }, assets: [{ symbol: 'SOL', networkId: 'solana-mainnet', valued: true, valueUsd: 1000, amount: '5' }, { symbol: 'USDC', networkId: 'ethereum', valued: true, valueUsd: 234.5, amount: '234.5' }, { symbol: 'X', valued: false }], changes: { available: false } }) };
  services.protection = { approvals: async (auth, walletId) => { calls.push(['approvals', walletId]); return { ecosystem: 'evm', connected: false, networks: [{ name: 'Ethereum', list: { status: 'available' }, allowanceRead: { status: 'available' }, items: [{ kind: 'erc20', state: 'active', isUnlimited: true, token: { symbol: 'USDT', address: ADDR }, spender: { name: 'Router', address: ADDR } }, { kind: 'erc20', state: 'revoked', isUnlimited: false, token: { symbol: 'DAI', address: ADDR }, spender: { name: null, address: ADDR } }] }] }; } };
  services.security.requestAssessment = async (auth, walletId) => { calls.push(['assess', walletId]); return { walletId, queued: 2, networks: 2 }; };
  services.wallets.registerWatchOnly = async (auth, body) => { calls.push(['add', body]); return { id: 'w2', label: body.label ?? null, address: body.address }; };
  const limiter = fakeLimiter();
  const bot = createTelegramBot({ prisma: fakePrisma(), limiter, services, appUrl: 'https://app.test' });

  const p = textOf(await say(bot, LINKED_CHAT, '/portfolio'));
  assert.match(p, /^Portfolio · \$1,234\.50/);
  assert.match(p, /• SOL on Solana: \$1,000\.00 \(5\)/);
  assert.match(p, /1 token without a price is not counted/);
  assert.match(p, /1 network could not be read just now/);

  const ap = textOf(await say(bot, LINKED_CHAT, '/approvals 1'));
  assert.match(ap, /1 active approval, 1 unlimited/);
  assert.match(ap, /• USDT to Router on Ethereum: unlimited/);
  assert.doesNotMatch(ap, /DAI/);
  assert.match(ap, /watch-only\. Connect it on its page in CUPA first \(https:\/\/app\.test\/wallets\/w1\)/);
  assert.match(textOf(await say(bot, LINKED_CHAT, '/approvals 5')), /There is no wallet 5\. You have 1 wallet/);

  assert.match(textOf(await say(bot, LINKED_CHAT, '/check')), /Checks started on Main \(0x5aae…eaed\), 2 networks/);
  assert.deepEqual(calls.find((c) => c[0] === 'assess'), ['assess', 'w1']);

  const added = textOf(await say(bot, LINKED_CHAT, `/add ${NEW_ADDR} base trading desk`));
  assert.match(added, /Now watching trading desk \(0xfb69…d359\) on Base\./);
  assert.match(added, /first security checks are running/);
  assert.match(added, /send \/add with the address and that network/);
  assert.deepEqual(calls.find((c) => c[0] === 'add')[1], { address: NEW_ADDR, ecosystem: undefined, accessType: 'watch_only', networks: ['base'], label: 'trading desk' });
  assert.match(textOf(await say(bot, LINKED_CHAT, '/add hello')), /public Solana or EVM/);
  assert.match(textOf(await say(bot, LINKED_CHAT, `/add ${ADDR} solana`)), /That is an EVM address/);
  assert.deepEqual(limiter.hits.map((h) => h[0]), ['portfolio_user', 'guardian_user']);

  // Not linked: none of these reach the account.
  for (const cmd of ['/portfolio', '/approvals 1', '/check', `/add ${ADDR}`]) assert.match(textOf(await say(bot, 7, cmd)), /not linked/, cmd);
});

test('/monitor turns live monitoring on or off, and /add starts it', async () => {
  const calls = [];
  const services = fakeServices(calls);
  services.monitoring = { setEnabled: async (auth, walletId, body) => { calls.push(['monitor', walletId, body.enabled]); return { walletId, networks: [{ networkId: 'ethereum', name: 'Ethereum' }] }; } };
  services.security.requestAssessment = async () => ({ queued: 1, networks: 1 });
  services.wallets.registerWatchOnly = async (auth, body) => ({ id: 'w2', label: null, address: body.address });
  const bot = createTelegramBot({ prisma: fakePrisma(), services });

  const on = textOf(await say(bot, LINKED_CHAT, '/monitor 1'));
  assert.match(on, /^Live monitoring is on for Main \(0x5aae…eaed\) on Ethereum\./);
  assert.match(on, /each send, receive and swap/);
  assert.deepEqual(calls.at(-1), ['monitor', 'w1', true]);

  assert.match(textOf(await say(bot, LINKED_CHAT, '/monitor 1 off')), /^Live monitoring is off/);
  assert.deepEqual(calls.at(-1), ['monitor', 'w1', false]);

  const added = textOf(await say(bot, LINKED_CHAT, `/add ${NEW_ADDR}`));
  assert.match(added, /Live monitoring is on/);
  assert.deepEqual(calls.at(-1), ['monitor', 'w2', true]);
  assert.match(textOf(await say(bot, 7, '/monitor 1')), /not linked/);
});

test('/add with no network watches an EVM address on every EVM network and a Solana address on Solana', async () => {
  const calls = [];
  const services = fakeServices(calls);
  services.security.requestAssessment = async () => ({ queued: 5, networks: 5 });
  services.monitoring = { setEnabled: async (auth, walletId, body) => { calls.push(['monitor', walletId, body]); return {}; } };
  services.wallets.registerWatchOnly = async (auth, body) => { calls.push(['add', body]); return { id: 'w2', label: body.label ?? null, address: body.address }; };
  const bot = createTelegramBot({ prisma: fakePrisma(), services });

  const evm = textOf(await say(bot, LINKED_CHAT, `/add ${NEW_ADDR} savings`));
  assert.deepEqual(calls.find((c) => c[0] === 'add')[1].networks, ['ethereum', 'base', 'arbitrum', 'bnb-smart-chain', 'polygon', 'monad']);
  assert.match(evm, /on Ethereum, Base, Arbitrum, BNB Chain, Polygon, Monad\./);
  assert.match(evm, /on every network above/);
  assert.doesNotMatch(evm, /send \/add/);
  assert.deepEqual(calls.at(-1), ['monitor', 'w2', { enabled: true }]);

  const SOL = 'DRpbCBMxVnDK7maPM5tGv6MvB3v1sRMC86PZ8okm21hy';
  const sol = textOf(await say(bot, LINKED_CHAT, `/add ${SOL}`));
  assert.deepEqual(calls.filter((c) => c[0] === 'add').at(-1)[1].networks, ['solana-mainnet']);
  assert.match(sol, /on Solana\./);
});

test('/add on a saved address adds the networks it is missing instead of refusing it', async () => {
  const calls = [];
  const services = fakeServices(calls);
  let selected = ['ethereum'];
  services.wallets.listWallets = async () => ({ items: [{ id: 'w1', label: 'Main', address: ADDR.toUpperCase().replace('0X', '0x'), networks: selected.map((networkId) => ({ networkId, monitoringSelected: true })) }], nextCursor: null });
  services.wallets.addNetworks = async (auth, walletId, networks) => { calls.push(['addNetworks', walletId, networks]); selected = [...selected, ...networks]; return {}; };
  services.wallets.registerWatchOnly = async () => { throw new Error('should not register a saved address again'); };
  services.security.requestAssessment = async (auth, walletId) => { calls.push(['assess', walletId]); return { queued: 5 }; };
  services.monitoring = { setEnabled: async (auth, walletId, body) => { calls.push(['monitor', walletId, body]); return {}; } };
  const bot = createTelegramBot({ prisma: fakePrisma(), services });

  const one = textOf(await say(bot, LINKED_CHAT, `/add ${ADDR} base`));
  assert.match(one, /^Added Base to Main/);
  assert.deepEqual(calls.find((c) => c[0] === 'addNetworks'), ['addNetworks', 'w1', ['base']]);
  assert.deepEqual(calls.find((c) => c[0] === 'monitor'), ['monitor', 'w1', { enabled: true, networks: ['base'] }]);

  const rest = textOf(await say(bot, LINKED_CHAT, `/add ${ADDR}`));
  assert.match(rest, /^Added Arbitrum, BNB Chain, Polygon, Monad to Main/);
  assert.deepEqual(calls.filter((c) => c[0] === 'addNetworks').at(-1), ['addNetworks', 'w1', ['arbitrum', 'bnb-smart-chain', 'polygon', 'monad']]);

  assert.match(textOf(await say(bot, LINKED_CHAT, `/add ${ADDR}`)), /^Already watching Main .* on Ethereum, Base, Arbitrum, BNB Chain, Polygon, Monad\./);
  assert.equal(calls.filter((c) => c[0] === 'addNetworks').length, 2);
});

test('/add with monad or mon watches the address on Monad only', async () => {
  for (const word of ['monad', 'mon']) {
    const calls = [];
    const services = fakeServices(calls);
    services.security.requestAssessment = async () => ({ queued: 1, networks: 1 });
    services.monitoring = { setEnabled: async () => ({}) };
    services.wallets.registerWatchOnly = async (auth, body) => { calls.push(['add', body]); return { id: 'w2', label: null, address: body.address }; };
    const bot = createTelegramBot({ prisma: fakePrisma(), services });
    const text = textOf(await say(bot, LINKED_CHAT, `/add ${NEW_ADDR} ${word}`));
    assert.deepEqual(calls.find((c) => c[0] === 'add')[1].networks, ['monad']);
    assert.match(text, /on Monad\./);
  }
});
