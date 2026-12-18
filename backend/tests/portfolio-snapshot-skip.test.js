// A wallet network that holds nothing is skipped, never stored as a zero and never retried.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSnapshotter, holdsNothing, snapshotDiag } from '../src/modules/portfolio/snapshots.js';

const noNative = { status: 'unavailable', reason: 'missing_data', data: null };
const emptyTokens = (over = {}) => ({ status: 'available', reason: null, data: { items: [], holdingsReported: 0, malformedRows: 0, duplicateRows: 0, freshness: 'provider_timestamp', ...over } });

const wn = { id: '11111111-1111-4111-8111-111111111111', monitoringSelected: true, wallet: { address: 'FAC2', removedAt: null }, network: { id: 'solana', ecosystem: 'solana', chainId: null } };
function setup(native, tokens) {
  const writes = [];
  const prisma = {
    walletNetwork: { findUnique: async () => wn },
    balanceSnapshot: { findUnique: async () => null },
    $transaction: async () => { writes.push('snapshot'); },
  };
  const retrieval = { retrieve: async (_t, cap) => ({ networks: [cap === 'native_balance' ? native : tokens] }) };
  return { writes, s: createSnapshotter({ prisma, retrieval, queue: { enqueue: async () => {} }, now: () => new Date('2026-12-17T20:00:00Z') }) };
}

test('an empty wallet network is skipped without a write or a retry', async () => {
  const { writes, s } = setup(noNative, emptyTokens());
  assert.deepEqual(await s.snapshot({ walletNetworkId: wn.id }), { stored: false, reason: 'no_holdings' });
  assert.deepEqual(writes, []);
});

test('a missing native row with tokens held still fails and is retried', async () => {
  const { s } = setup(noNative, emptyTokens({ items: [{ contract: 'x' }], holdingsReported: 1 }));
  await assert.rejects(s.snapshot({ walletNetworkId: wn.id }), /snapshot read incomplete: missing_data/);
});

test('holdsNothing needs a complete, timestamped, clean zero from the token read', () => {
  assert.equal(holdsNothing(noNative, emptyTokens()), true);
  assert.equal(holdsNothing(noNative, emptyTokens({ freshness: 'unknown' })), false);
  assert.equal(holdsNothing(noNative, emptyTokens({ malformedRows: 1 })), false);
  assert.equal(holdsNothing(noNative, { ...emptyTokens(), status: 'partial' }), false);
  assert.equal(holdsNothing({ status: 'unavailable', reason: 'provider_timeout' }, emptyTokens()), false);
  assert.equal(holdsNothing({ status: 'available', reason: null, data: {} }, emptyTokens()), false);
});

test('snapshotDiag carries counts and reasons only', () => {
  assert.equal(snapshotDiag(noNative, emptyTokens()), 'native=unavailable/missing_data;tokens=available/-;reported=0;returned=0;malformed=0;duplicates=0;freshness=provider_timestamp');
});
