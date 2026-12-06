import assert from 'node:assert/strict';
import { test } from 'node:test';
import { base58Decode, detectEcosystem, normaliseAddress, normaliseEvmAddress, normaliseSolanaAddress, toEip55 } from '../src/modules/wallets/address.js';
import { keccak256 } from '../src/modules/wallets/keccak.js';

test('keccak256 matches published Ethereum vectors (not SHA3-256)', () => {
  assert.equal(keccak256(''), 'c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470');
  assert.equal(keccak256('abc'), '4e03657aea45a94fc7d47ba826c8d667c0d1e6e33a64a036ec44f58fa12d6c45');
  assert.equal(keccak256('The quick brown fox jumps over the lazy dog'), '4d741b6f1eb29cb2a9b9911c82f56fa8d73b04959d3d9d222895df6c0b28aa15');
});

// EIP-55 specification test vectors.
const EIP55 = [
  '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed',
  '0xfB6916095ca1df60bB79Ce92cE3Ea74c37c5d359',
  '0xdbF03B407c01E7cD3CBea99509d93f8DDDC8C6FB',
  '0xD1220A0cf47c7B9Be7A2E6BA89F429762e7b9aDb',
];

test('EVM: EIP-55 checksums are produced and verified', () => {
  for (const addr of EIP55) {
    assert.equal(toEip55(addr.toLowerCase()), addr);
    assert.deepEqual(normaliseEvmAddress(addr), { address: addr.toLowerCase(), display: addr, checksumVerified: true });
  }
});

test('EVM: single-case addresses are accepted and stored lowercase', () => {
  const lower = EIP55[0].toLowerCase();
  assert.equal(normaliseEvmAddress(lower).address, lower);
  assert.equal(normaliseEvmAddress(`0x${lower.slice(2).toUpperCase()}`).address, lower);
  assert.equal(normaliseEvmAddress(lower).checksumVerified, false);
});

test('EVM: a wrong checksum and malformed input are rejected', () => {
  const flipped = EIP55[0].replace('aA', 'Aa');
  assert.throws(() => normaliseEvmAddress(flipped), { code: 'INVALID_EVM_CHECKSUM' });
  for (const bad of ['', '0x', '5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed', '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAe', '0xZZAeb6053F3E94C9b9A09f33669435E7Ef1BeAed', null, 42]) {
    assert.throws(() => normaliseEvmAddress(bad), { code: 'INVALID_EVM_ADDRESS' });
  }
});

test('Solana: valid public keys keep their exact case', () => {
  for (const key of ['11111111111111111111111111111111', 'So11111111111111111111111111111111111111112', 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA']) {
    assert.equal(base58Decode(key).length, 32);
    assert.deepEqual(normaliseSolanaAddress(key), { address: key, display: key, checksumVerified: false });
  }
});

test('Solana: invalid characters, lengths and byte sizes are rejected', () => {
  const valid = 'So11111111111111111111111111111111111111112';
  for (const bad of [valid.replace('S', '0'), valid.replace('o', 'O'), valid.replace('S', 'l'), valid.replace('S', 'I'), valid.slice(0, 31), `${valid}2`, '', '1'.repeat(33), 'z'.repeat(44)]) {
    assert.throws(() => normaliseSolanaAddress(bad), { code: 'INVALID_SOLANA_ADDRESS' }, bad);
  }
});

test('ecosystem detection and cross-ecosystem rejection', () => {
  assert.equal(detectEcosystem(EIP55[0]), 'evm');
  assert.equal(detectEcosystem('So11111111111111111111111111111111111111112'), 'solana');
  assert.throws(() => normaliseAddress('solana', EIP55[0]), { code: 'INVALID_SOLANA_ADDRESS' });
  assert.throws(() => normaliseAddress('evm', 'So11111111111111111111111111111111111111112'), { code: 'INVALID_EVM_ADDRESS' });
  assert.throws(() => normaliseAddress('bitcoin', 'x'), { code: 'UNSUPPORTED_ECOSYSTEM' });
});
