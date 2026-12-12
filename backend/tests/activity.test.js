import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  activityItems, activityNotification, explorerLine, formatDecimal, formatUnits, MAX_ACTIVITY_ALERTS, notifyActivity, riskFor,
} from '../src/modules/notifications/activity.js';
import { planDeliveries } from '../src/modules/notifications/delivery.js';
import { parsePreferences } from '../src/modules/notifications/notifications.service.js';

const EVM_TX = `0x${'a'.repeat(64)}`;
const EVM_TX2 = `0x${'b'.repeat(64)}`;
const SOL_TX = '5'.repeat(88);
const ALICE = `0x${'1'.repeat(40)}`;
const USDC = `0x${'c'.repeat(40)}`;
const SCAM = `0x${'d'.repeat(40)}`;

const ev = (id, eventType, txHash, evidence, extra = {}) => ({ id, eventType, txHash, occurredAt: extra.occurredAt ?? new Date('2026-12-12T20:00:00Z'), evidence, ...extra });

test('formatUnits and formatDecimal give short exact amounts', () => {
  assert.equal(formatUnits('1500000000', 9), '1.5');
  assert.equal(formatUnits('200000000', 6), '200');
  assert.equal(formatUnits('1234567890000000000000', 18), '1,234.56789');
  assert.equal(formatUnits('1', 18), '<0.000001');
  assert.equal(formatUnits('12', 0), '12');
  assert.equal(formatUnits('x', 6), null);
  assert.equal(formatUnits('10', null), null);
  assert.equal(formatDecimal('0.5'), '0.5');
  assert.equal(formatDecimal('1234.56789'), '1,234.5679');
  assert.equal(formatDecimal('nope'), null);
});

test('explorerLine links only a well formed hash on a known network', () => {
  assert.equal(explorerLine('ethereum', 'evm', EVM_TX), `View on Etherscan: https://etherscan.io/tx/${EVM_TX}`);
  assert.equal(explorerLine('solana-mainnet', 'solana', SOL_TX), `View on Solscan: https://solscan.io/tx/${SOL_TX}`);
  assert.equal(explorerLine('ethereum', 'evm', 'javascript:alert(1)'), null);
  assert.equal(explorerLine('unknown', 'evm', EVM_TX), null);
});

test('activityItems: one item per transaction, swap first, then tokens, then native', () => {
  const items = activityItems([
    // A swap: the trade, a token transfer and a SOL change in one transaction.
    ev('e1', 'dex_trade', SOL_TX, { from: { token: 'So11111111111111111111111111111111111111112', amount: '1.5' }, to: { token: 'MintB', amount: '300' }, pool: { dex: 'raydium' }, providerFlags: { anomalous: null } }),
    ev('e2', 'token_transfer', SOL_TX, { direction: 'in', rawAmount: '300000000', token: { address: 'MintB', symbol: 'BONK', decimals: 6, decimalsKnown: true } }),
    ev('e3', 'native_transfer', SOL_TX, { direction: 'out', kind: 'balance_change', rawAmount: '1500005000', feePaid: '5000', decimals: 9 }),
  ], { ecosystem: 'solana', nativeSymbol: 'SOL' });
  assert.equal(items.length, 1);
  assert.equal(items[0].kind, 'trade');
  assert.equal(items[0].bought.token.symbol, 'BONK');
  assert.equal(items[0].bought.amount, '300');
  assert.equal(items[0].checkToken, 'MintB');
  assert.deepEqual(items[0].ids.sort(), ['e1', 'e2', 'e3']);
});

test('activityItems: a Solana change that is only the fee, a failed tx and zero dust give no alert', () => {
  const items = activityItems([
    ev('f1', 'native_transfer', SOL_TX, { direction: 'out', kind: 'balance_change', rawAmount: '5000', feePaid: '5000', decimals: 9 }),
    ev('f2', 'native_transfer', `${'6'.repeat(88)}`, { direction: 'in', kind: 'balance_change', rawAmount: '100', decimals: 9, failed: true }),
    ev('f3', 'token_transfer', EVM_TX, { direction: 'in', rawAmount: '0', token: { address: SCAM, symbol: 'FAKE', decimals: 18 }, from: ALICE }),
  ], { ecosystem: 'solana', nativeSymbol: 'SOL' });
  assert.equal(items.length, 0);
});

test('activityItems: received token keeps the sender and the token to check; sent native names the recipient', () => {
  const items = activityItems([
    ev('g1', 'token_transfer', EVM_TX, { direction: 'in', rawAmount: '200000000', from: ALICE, to: '0xme', token: { address: USDC, symbol: 'USDC', decimals: 6, decimalsKnown: true } }, { occurredAt: new Date('2026-12-12T20:00:00Z') }),
    ev('g2', 'native_transfer', EVM_TX2, { direction: 'out', kind: 'external', from: '0xme', to: ALICE, rawAmount: '500000000000000000', decimals: 18 }, { occurredAt: new Date('2026-12-12T21:00:00Z') }),
  ], { ecosystem: 'evm', nativeSymbol: 'ETH' });
  assert.equal(items.length, 2);
  const [send, receive] = items;
  assert.equal(send.kind, 'send');
  assert.equal(send.parts[0].amount, '0.5');
  assert.equal(send.counterparty, ALICE);
  assert.equal(receive.kind, 'receive');
  assert.equal(receive.checkToken, USDC);
  assert.equal(receive.counterparty, ALICE);
});

test('activityItems: baseline approvals and delegates are skipped, new ones kept', () => {
  const items = activityItems([
    ev('h1', 'approval_observed', null, { token: { address: USDC, symbol: 'USDC' }, spender: { address: ALICE, name: 'Router' }, amountAsReported: 'Unlimited', baseline: true }),
    ev('h2', 'approval_observed', null, { token: { address: USDC, symbol: 'USDC' }, spender: { address: ALICE, name: 'Router' }, amountAsReported: 'Unlimited', baseline: false }),
    ev('h3', 'delegate_observed', null, { mint: 'MintB', delegate: 'Del1', delegatedAmount: '5000000', decimals: 6, baseline: true }),
  ], { ecosystem: 'evm', nativeSymbol: 'ETH' });
  assert.equal(items.length, 1);
  assert.equal(items[0].kind, 'approval');
  assert.equal(items[0].unlimited, true);
});

function fakeRetrieval(answers) {
  const calls = [];
  return {
    calls,
    async retrieve([target], capability) {
      calls.push([capability, target.address]);
      const a = answers[`${capability}:${target.address}`];
      return { networks: [a ?? { status: 'unavailable', reason: 'provider_timeout', providerId: 'goplus' }] };
    },
  };
}
const ok = (data) => ({ status: 'available', providerId: 'goplus', retrievedAt: '2026-12-12T20:00:00Z', data });
const NETWORK = { id: 'ethereum', ecosystem: 'evm', chainId: 1 };

test('riskFor: a honeypot token received makes the alert high, and a failed check is never clean', async () => {
  const retrieval = fakeRetrieval({
    [`token_security:${SCAM}`]: ok({ signals: [{ name: 'is_honeypot', value: true }, { name: 'is_airdrop_scam', value: true }], attributes: { token_symbol: 'FAKE' } }),
    [`address_security:${ALICE}`]: ok({ signals: [{ name: 'phishing_activities', value: false }, { name: 'stealing_attack', value: false }] }),
  });
  const scam = { kind: 'receive', txHash: EVM_TX, ids: ['a'], parts: [{ amount: '1000', token: { address: SCAM, symbol: 'FAKE' } }], checkToken: SCAM, counterparty: ALICE };
  const unknown = { kind: 'receive', txHash: EVM_TX2, ids: ['b'], parts: [{ amount: '5', token: { address: USDC, symbol: 'USDC' } }], checkToken: USDC, counterparty: null };
  const risks = await riskFor([scam, unknown], { retrieval, network: NETWORK });
  assert.equal(risks.get(scam).risky, true);
  assert.equal(risks.get(scam).severity, 'high');
  assert.equal(risks.get(unknown).risky, false);
  assert.deepEqual(risks.get(unknown).checks, [{ about: 'token', outcome: 'unavailable' }]);

  const n = activityNotification(scam, risks.get(scam), { userId: 'u', walletId: 'w', walletName: 'Main', networkId: 'ethereum', networkName: 'Ethereum', ecosystem: 'evm' });
  assert.equal(n.kind, 'activity');
  assert.equal(n.severity, 'high');
  assert.match(n.title, /^Risky transaction on Ethereum: Received 1000 FAKE/);
  assert.match(n.body, /honeypot/);
  assert.match(n.body, /not independently confirmed/);
  assert.match(n.body, new RegExp(`View on Etherscan: https://etherscan.io/tx/${EVM_TX}`));
  const m = activityNotification(unknown, risks.get(unknown), { userId: 'u', walletId: 'w', walletName: 'Main', networkId: 'ethereum', networkName: 'Ethereum', ecosystem: 'evm' });
  assert.equal(m.severity, 'informational');
  assert.equal(m.title, 'Received 5 USDC on Ethereum');
  assert.match(m.body, /could not check this token/);
});

test('riskFor: a flagged counterparty is high; lookups are capped and cached', async () => {
  const retrieval = fakeRetrieval({ [`address_security:${ALICE}`]: ok({ signals: [{ name: 'stealing_attack', value: true }] }) });
  const items = Array.from({ length: 8 }, (_, i) => ({ kind: 'send', txHash: EVM_TX, ids: [`s${i}`], parts: [{ amount: '1', token: { symbol: 'ETH' } }], checkToken: null, counterparty: i < 2 ? ALICE : `0x${String(i).repeat(40)}` }));
  const risks = await riskFor(items, { retrieval, network: NETWORK, maxLookups: 3 });
  assert.equal(risks.get(items[0]).risky, true);
  assert.equal(risks.get(items[1]).risky, true);
  assert.equal(retrieval.calls.length, 3); // ALICE once (cached), then two more, then the cap
  assert.deepEqual(risks.get(items[7]).checks, []);
});

test('riskFor: Solana skips the address check, which GoPlus does not cover there', async () => {
  const retrieval = fakeRetrieval({});
  const item = { kind: 'send', txHash: SOL_TX, ids: ['x'], parts: [{ amount: '1', token: { symbol: 'SOL' } }], checkToken: null, counterparty: 'SomeSolAddress' };
  await riskFor([item], { retrieval, network: { id: 'solana-mainnet', ecosystem: 'solana', chainId: null } });
  assert.equal(retrieval.calls.length, 0);
});

function fakePrisma({ events, pref = null, link = true }) {
  const created = [];
  const deliveries = [];
  const db = {
    created, deliveries,
    monitoringEvent: { findMany: async () => events },
    notificationPreference: {
      findUnique: async () => pref,
      findMany: async () => (link ? [{ channel: 'telegram', enabled: true, settings: { minSeverity: 'high' } }] : []),
    },
    telegramLink: { findUnique: async () => (link ? { chatId: 1n } : null) },
    notification: {
      createMany: async ({ data }) => { created.push(...data); return { count: data.length }; },
      findMany: async ({ where }) => created.filter((n) => where.dedupKey.in.includes(n.dedupKey)).map((n, i) => ({ id: `n${i}`, severity: n.severity, kind: n.kind })),
    },
    notificationDelivery: { createMany: async ({ data }) => { deliveries.push(...data); return { count: data.length }; } },
    $transaction: async (fn) => fn(db),
  };
  return db;
}
const WN = { id: 'wn1', walletId: 'w1', networkId: 'ethereum', wallet: { userId: 'u1', label: 'Main', address: '0xme' }, network: { id: 'ethereum', ecosystem: 'evm', chainId: 1n, name: 'Ethereum', nativeCurrency: 'ETH' } };

test('notifyActivity: writes alerts and sends routine ones to Telegram despite a high minimum', async () => {
  const prisma = fakePrisma({ events: [ev('e1', 'native_transfer', EVM_TX, { direction: 'in', kind: 'external', from: ALICE, to: '0xme', rawAmount: '1000000000000000000', decimals: 18 })] });
  const retrieval = fakeRetrieval({ [`address_security:${ALICE}`]: ok({ signals: [{ name: 'stealing_attack', value: false }] }) });
  const n = await notifyActivity({ prisma, retrieval, walletNetwork: WN, runId: 'r1' });
  assert.equal(n, 1);
  assert.equal(prisma.created[0].title, 'Received 1 ETH on Ethereum');
  assert.equal(prisma.created[0].link, '/wallets/w1');
  assert.equal(prisma.deliveries.length, 1);
  assert.equal(prisma.deliveries[0].channel, 'telegram');
});

test('notifyActivity: the activity switch mutes routine alerts but never risky ones', async () => {
  const events = [
    ev('e1', 'token_transfer', EVM_TX, { direction: 'in', from: ALICE, rawAmount: '5', token: { address: SCAM, symbol: 'FAKE', decimals: 0 } }),
    ev('e2', 'native_transfer', EVM_TX2, { direction: 'in', kind: 'external', from: ALICE, rawAmount: '1000000000000000000', decimals: 18 }),
  ];
  const prisma = fakePrisma({ events, pref: { enabled: true, settings: { minSeverity: 'medium', activity: false } } });
  const retrieval = fakeRetrieval({ [`token_security:${SCAM}`]: ok({ signals: [{ name: 'is_airdrop_scam', value: true }] }) });
  await notifyActivity({ prisma, retrieval, walletNetwork: WN, runId: 'r1' });
  assert.equal(prisma.created.length, 1);
  assert.equal(prisma.created[0].severity, 'high');
});

test('notifyActivity: in-app off sends nothing; a busy run is capped with one summary', async () => {
  const off = fakePrisma({ events: [ev('e1', 'native_transfer', EVM_TX, { direction: 'in', rawAmount: '1', decimals: 0 })], pref: { enabled: false, settings: {} } });
  assert.equal(await notifyActivity({ prisma: off, retrieval: fakeRetrieval({}), walletNetwork: WN, runId: 'r1' }), 0);

  const many = Array.from({ length: 14 }, (_, i) => ev(`m${String(i).padStart(2, '0')}`, 'native_transfer', `0x${i.toString(16).padStart(64, '0')}`, { direction: 'out', rawAmount: '1', decimals: 0 }));
  const busy = fakePrisma({ events: many });
  await notifyActivity({ prisma: busy, retrieval: fakeRetrieval({}), walletNetwork: WN, runId: 'r9' });
  assert.equal(busy.created.length, MAX_ACTIVITY_ALERTS + 1);
  assert.equal(busy.created.at(-1).title, '4 more transactions on Ethereum');
  assert.equal(busy.created.at(-1).dedupKey, 'activity:run:r9');
});

test('planDeliveries: routine activity skips email below its minimum', async () => {
  const deliveries = [];
  const tx = {
    notificationPreference: { findMany: async () => [{ channel: 'email', enabled: true, settings: { minSeverity: 'medium' } }] },
    telegramLink: { findUnique: async () => null },
    notification: { findMany: async () => [{ id: 'n1', severity: 'informational', kind: 'activity' }] },
    notificationDelivery: { createMany: async ({ data }) => { deliveries.push(...data); return { count: data.length }; } },
  };
  assert.equal(await planDeliveries(tx, { userId: 'u', dedupKeys: ['k'] }), 0);
});

test('parsePreferences accepts the activity switch on the in-app channel only', () => {
  assert.deepEqual(parsePreferences({ activity: false }), { activity: false });
  assert.throws(() => parsePreferences({ activity: 'no' }), /boolean/);
  assert.throws(() => parsePreferences({ channel: 'telegram', activity: true }), /in-app/);
});
