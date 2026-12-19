import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createWalletService, networksToAdd } from '../src/modules/wallets/wallet.service.js';

// Six EVM networks seeded on 7 December 2026, Monad added on 19 December 2026.
const SEEDED = new Date('2026-12-07T00:00:00Z');
const MONAD_AT = new Date('2026-12-19T06:19:35Z');
const EVM = [
  ...['ethereum', 'base', 'arbitrum', 'bnb-smart-chain', 'polygon'].map((id) => ({ id, ecosystem: 'evm', createdAt: SEEDED })),
  { id: 'monad', ecosystem: 'evm', createdAt: MONAD_AT },
];
const FIVE = ['ethereum', 'base', 'arbitrum', 'bnb-smart-chain', 'polygon'];
const row = (networkId, over = {}) => ({ id: `wn-${networkId}`, networkId, monitoringSelected: true, monitoringEnabled: false, createdAt: new Date('2026-12-12T18:35:44Z'), ...over });
const wallet = (networks, over = {}) => ({ id: 'w1', userId: 'u1', ecosystem: 'evm', removedAt: null, walletNetworks: networks, ...over });

test('a wallet on every EVM network gets a network added after it', () => {
  assert.deepEqual(networksToAdd(wallet(FIVE.map((n) => row(n))), EVM).map((n) => n.id), ['monad']);
});

test('a wallet the owner narrowed is left as it is', () => {
  assert.deepEqual(networksToAdd(wallet([row('ethereum')]), EVM), [], 'Base and the rest existed when it was added');
  const deselected = FIVE.map((n) => row(n, { monitoringSelected: n !== 'base' }));
  assert.deepEqual(networksToAdd(wallet(deselected), EVM), [], 'a deselected network means the owner chose');
});

test('a wallet that already has the network, a Solana wallet or a removed wallet gets nothing', () => {
  assert.deepEqual(networksToAdd(wallet([...FIVE, 'monad'].map((n) => row(n))), EVM), []);
  assert.deepEqual(networksToAdd(wallet([row('solana-mainnet')], { ecosystem: 'solana' }), EVM), []);
  assert.deepEqual(networksToAdd(wallet(FIVE.map((n) => row(n)), { removedAt: new Date() }), EVM), []);
  assert.deepEqual(networksToAdd(wallet([]), EVM), []);
});

test('a wallet whose last change came after the new network existed is not changed', () => {
  // Saved after Monad was added, without Monad: the owner left it out.
  const later = FIVE.map((n) => row(n, { createdAt: new Date('2026-12-19T07:00:00Z') }));
  assert.deepEqual(networksToAdd(wallet(later), EVM), []);
});

function fakePrisma(wallets) {
  const created = [];
  const prisma = {
    created,
    network: { findMany: async ({ where }) => EVM.filter((n) => n.ecosystem === where.ecosystem) },
    wallet: {
      findMany: async ({ where }) => wallets.filter((w) => w.userId === where.userId && w.removedAt === null && (!where.ecosystem || w.ecosystem === where.ecosystem)),
    },
    walletNetwork: {
      findFirst: async ({ where }) => wallets.flatMap((w) => w.walletNetworks.map((wn) => ({ ...wn, walletId: w.id }))).find((wn) => wn.walletId === where.walletId && wn.networkId === where.networkId) ?? null,
      create: async ({ data }) => {
        const r = { id: `new-${data.networkId}-${data.walletId}`, ...data, createdAt: new Date() };
        created.push(r);
        wallets.find((w) => w.id === data.walletId).walletNetworks.push(r);
        return { id: r.id };
      },
    },
    $transaction: async (fn) => fn(prisma),
  };
  return prisma;
}

test('reading the wallet list adds the network once, mirrors monitoring and queues its first check', async () => {
  const w = wallet(FIVE.map((n) => row(n, { monitoringEnabled: true })));
  const narrow = wallet([row('ethereum')], { id: 'w2' });
  const prisma = fakePrisma([w, narrow]);
  prisma.wallet.findMany = (orig => async (args) => (args.include?.walletNetworks === true ? orig(args) : []))(prisma.wallet.findMany);
  const audits = [];
  const queued = [];
  const service = createWalletService({ prisma, retrieval: null, audit: { record: async (e) => audits.push(e) }, onNetworksAdded: async (ids) => queued.push(...ids) });
  await service.listWallets({ userId: 'u1' });
  assert.equal(prisma.created.length, 1);
  assert.equal(prisma.created[0].networkId, 'monad');
  assert.equal(prisma.created[0].walletId, 'w1');
  assert.equal(prisma.created[0].monitoringEnabled, true, 'monitoring was on for every other network');
  assert.deepEqual(queued, ['new-monad-w1']);
  assert.deepEqual(audits.map((a) => [a.action, a.detail]), [['wallet.networks_added', { networks: ['monad'], automatic: true }]]);
  await service.listWallets({ userId: 'u1' });
  assert.equal(prisma.created.length, 1, 'a second read adds nothing');
});

test('monitoring stays off on the new network unless it is on for every other one', async () => {
  const w = wallet(FIVE.map((n, i) => row(n, { monitoringEnabled: i === 0 })));
  const prisma = fakePrisma([w]);
  prisma.wallet.findMany = (orig => async (args) => (args.include?.walletNetworks === true ? orig(args) : []))(prisma.wallet.findMany);
  const service = createWalletService({ prisma, retrieval: null });
  await service.listWallets({ userId: 'u1' });
  assert.equal(prisma.created[0].monitoringEnabled, false);
});

test('a failure while adding never stops the wallet list from loading', async () => {
  const prisma = fakePrisma([]);
  prisma.network.findMany = async () => { throw new Error('db down'); };
  prisma.wallet.findMany = async () => [];
  const service = createWalletService({ prisma, retrieval: null });
  const r = await service.listWallets({ userId: 'u1' });
  assert.deepEqual(r.items, []);
});
