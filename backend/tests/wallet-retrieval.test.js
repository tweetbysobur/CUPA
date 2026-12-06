import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ProviderError } from '../src/modules/wallets/providers/provider-error.js';
import { createProviderRegistry } from '../src/modules/wallets/providers/registry.js';
import { createWalletDataRetrieval } from '../src/modules/wallets/providers/retrieval.js';

// These adapters are test doubles for the adapter contract. They exercise
// failure handling; they are not provider integrations and assert no real data.
const eth = { network: { id: 'ethereum', ecosystem: 'evm', chainId: 1 }, address: '0x5aaeb6053f3e94c9b9a09f33669435e7ef1beaed' };
const base = { network: { id: 'base', ecosystem: 'evm', chainId: 8453 }, address: eth.address };
const adapter = (id, networks, impl) => ({ id, coverage: Object.fromEntries(networks.map((n) => [n, ['native_balance', 'activity']])), nativeBalance: impl, activity: impl });

test('no registered provider gives an unavailable check, never a zero balance', async () => {
  const r = createWalletDataRetrieval({ registry: createProviderRegistry([]) });
  const out = await r.retrieve([eth, base], 'native_balance');
  assert.equal(out.overall, 'unavailable');
  for (const n of out.networks) {
    assert.equal(n.status, 'unavailable');
    assert.equal(n.reason, 'unsupported_capability');
    assert.equal(n.data, null);
  }
});

test('one network failing gives partial overall and keeps the other result', async () => {
  const ok = adapter('a', ['ethereum'], async () => ({ rawAmount: '1', decimals: 18, symbol: 'ETH' }));
  const down = adapter('b', ['base'], async () => { throw new ProviderError('outage', 'down'); });
  const out = await createWalletDataRetrieval({ registry: createProviderRegistry([ok, down]) }).retrieve([eth, base], 'native_balance');
  assert.equal(out.overall, 'partial');
  assert.equal(out.networks[0].status, 'available');
  assert.ok(out.networks[0].retrievedAt);
  assert.deepEqual([out.networks[1].status, out.networks[1].reason], ['unavailable', 'provider_error']);
});

test('provider errors map to exactly one unavailable reason', async () => {
  const cases = [['timeout', 'provider_timeout'], ['rate_limited', 'rate_limited'], ['invalid_response', 'invalid_response'], ['unsupported_network', 'unsupported_network'], ['stale_data', 'stale_data']];
  for (const [type, reason] of cases) {
    const a = adapter('x', ['ethereum'], async () => { throw new ProviderError(type, 'safe'); });
    const out = await createWalletDataRetrieval({ registry: createProviderRegistry([a]) }).retrieve([eth], 'native_balance');
    assert.equal(out.networks[0].reason, reason, type);
  }
  const untyped = adapter('x', ['ethereum'], async () => { throw new Error('socket hang up https://key@rpc'); });
  const out = await createWalletDataRetrieval({ registry: createProviderRegistry([untyped]) }).retrieve([eth], 'native_balance');
  assert.equal(out.networks[0].reason, 'provider_error');
  assert.ok(!JSON.stringify(out).includes('key@rpc'), 'raw provider errors are never returned');
});

test('a provider that never answers times out as unavailable', async () => {
  const hang = adapter('slow', ['ethereum'], () => new Promise(() => {}));
  const out = await createWalletDataRetrieval({ registry: createProviderRegistry([hang]), timeoutMs: 50 }).retrieve([eth], 'native_balance');
  assert.deepEqual([out.overall, out.networks[0].reason], ['unavailable', 'provider_timeout']);
});

test('an incomplete history is reported partial with incomplete_indexing', async () => {
  const a = adapter('idx', ['ethereum'], async () => ({ items: [], nextCursor: null, complete: false }));
  const out = await createWalletDataRetrieval({ registry: createProviderRegistry([a]) }).retrieve([eth], 'activity');
  assert.deepEqual([out.overall, out.networks[0].status, out.networks[0].reason], ['partial', 'partial', 'incomplete_indexing']);
});

test('no networks selected is unavailable, not empty success', async () => {
  const out = await createWalletDataRetrieval({ registry: createProviderRegistry([]) }).retrieve([], 'activity');
  assert.equal(out.overall, 'unavailable');
});
