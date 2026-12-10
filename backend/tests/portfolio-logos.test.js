import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLogoLookup, logoRequests } from '../src/modules/portfolio/logos.js';

const wallets = [{
  id: 'w1',
  results: [{
    networkId: 'ethereum',
    native: { status: 'available', data: { rawAmount: '5' } },
    tokens: { status: 'available', data: { items: [
      { contract: '0xAbC', rawAmount: '1', coingeckoCoinId: null },
      { contract: '0xabc', rawAmount: '2', coingeckoCoinId: 'abc-coin' },
      { contract: '0xdead', rawAmount: '0', coingeckoCoinId: 'zero' },
    ] } },
  }, {
    networkId: 'base',
    native: { status: 'available', data: { rawAmount: '0' } },
    tokens: null,
  }],
}];

test('logoRequests makes one request per asset key, keeps the coin id and skips zero balances', () => {
  assert.deepEqual(logoRequests(wallets), [
    { networkId: 'ethereum', native: true, contract: null, coinId: null },
    { networkId: 'ethereum', native: false, contract: '0xAbC', coinId: 'abc-coin' },
  ]);
});

test('createLogoLookup returns an empty map with no adapter, on failure and after its time budget', async () => {
  assert.equal((await createLogoLookup([]).lookup([{ networkId: 'ethereum', native: true }])).size, 0);
  const failing = createLogoLookup([{ tokenLogos: async () => { throw new Error('boom'); } }]);
  assert.equal((await failing.lookup([{ networkId: 'ethereum', native: true }])).size, 0);
  let aborted = false;
  const slow = createLogoLookup([{ tokenLogos: ({ signal }) => new Promise(() => { signal.addEventListener('abort', () => { aborted = true; }); }) }], { timeoutMs: 20 });
  assert.equal((await slow.lookup([{ networkId: 'ethereum', native: true }])).size, 0);
  assert.equal(aborted, true);
  const ok = createLogoLookup([{ tokenLogos: async () => new Map([['ethereum:native', 'https://coin-images.coingecko.com/x.png']]) }]);
  assert.equal((await ok.lookup([{ networkId: 'ethereum', native: true }])).get('ethereum:native'), 'https://coin-images.coingecko.com/x.png');
});
