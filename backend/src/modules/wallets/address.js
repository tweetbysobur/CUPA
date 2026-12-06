// Deterministic address validation and normalisation (DATABASE_SCHEMA.md 17).
// A valid address is public data. It never proves who controls it.
import { keccak256 } from './keccak.js';

export class AddressError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const EVM_RE = /^0x[0-9a-fA-F]{40}$/;
const BASE58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const BASE58_RE = /^[1-9A-HJ-NP-Za-km-z]+$/;

export function toEip55(lowerHex) {
  const body = lowerHex.slice(2);
  const hash = keccak256(body);
  let out = '0x';
  for (let i = 0; i < 40; i += 1) out += parseInt(hash[i], 16) >= 8 ? body[i].toUpperCase() : body[i];
  return out;
}

// All-lowercase or all-uppercase input carries no checksum and is accepted.
// Mixed case must match EIP-55 exactly, because a mismatch usually means a typo.
export function normaliseEvmAddress(input) {
  if (typeof input !== 'string' || !EVM_RE.test(input)) {
    throw new AddressError('INVALID_EVM_ADDRESS', 'Not a valid EVM address. Expected 0x followed by 40 hexadecimal characters.');
  }
  const body = input.slice(2);
  const lower = `0x${body.toLowerCase()}`;
  const hasChecksum = body !== body.toLowerCase() && body !== body.toUpperCase();
  if (hasChecksum && toEip55(lower) !== input) {
    throw new AddressError('INVALID_EVM_CHECKSUM', 'The EVM address checksum does not match. Check the address for typos.');
  }
  return { address: lower, display: toEip55(lower), checksumVerified: hasChecksum };
}

export function base58Decode(input) {
  let n = 0n;
  for (const ch of input) n = n * 58n + BigInt(BASE58.indexOf(ch));
  const bytes = [];
  while (n > 0n) {
    bytes.unshift(Number(n & 0xffn));
    n >>= 8n;
  }
  let leading = 0;
  while (input[leading] === '1') leading += 1;
  return Buffer.from([...new Array(leading).fill(0), ...bytes]);
}

// A Solana public key is 32 bytes in base58. Case is significant and preserved.
// Whether the key is on the ed25519 curve is not checked: program-derived
// addresses are valid public addresses too.
export function normaliseSolanaAddress(input) {
  if (typeof input !== 'string' || input.length < 32 || input.length > 44 || !BASE58_RE.test(input)) {
    throw new AddressError('INVALID_SOLANA_ADDRESS', 'Not a valid Solana address. Expected a base58 public key.');
  }
  if (base58Decode(input).length !== 32) {
    throw new AddressError('INVALID_SOLANA_ADDRESS', 'Not a valid Solana address. A public key decodes to 32 bytes.');
  }
  return { address: input, display: input, checksumVerified: false };
}

export function normaliseAddress(ecosystem, input) {
  if (ecosystem === 'evm') return normaliseEvmAddress(input);
  if (ecosystem === 'solana') return normaliseSolanaAddress(input);
  throw new AddressError('UNSUPPORTED_ECOSYSTEM', 'Unsupported ecosystem.');
}

// Used when no ecosystem is given. EVM and Solana formats cannot overlap:
// EVM starts with 0x, and 0 is not a base58 character.
export function detectEcosystem(input) {
  if (typeof input === 'string' && input.startsWith('0x')) return 'evm';
  return 'solana';
}
