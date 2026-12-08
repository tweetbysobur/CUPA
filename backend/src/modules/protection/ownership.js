// Wallet ownership proof for a connected wallet. The owner signs a plain-text
// message with personal_sign (EIP-191) in their own wallet. CUPA recovers the
// signer and compares it with the wallet address. The message authorises nothing
// on-chain, and no signature is stored.
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { keccak256 } from '../wallets/keccak.js';

export const CHALLENGE_TTL_MS = 10 * 60 * 1000;

export function challengeMessage({ appUrl, address, nonce, issuedAt, expiresAt }) {
  const host = new URL(appUrl).host;
  return [
    `${host} asks you to prove you control this wallet.`,
    '',
    `Wallet: ${address}`,
    `Nonce: ${nonce}`,
    `Issued: ${issuedAt}`,
    `Expires: ${expiresAt}`,
    '',
    'Signing this message does not send a transaction, grant an approval or cost a fee.',
  ].join('\n');
}

function personalHash(message) {
  const body = Buffer.from(message, 'utf8');
  return Buffer.from(keccak256(Buffer.concat([Buffer.from(`\x19Ethereum Signed Message:\n${body.length}`, 'utf8'), body])), 'hex');
}

/** Returns the lowercase signer address, or null when the signature cannot be read. */
export function recoverSigner(message, signature) {
  if (typeof signature !== 'string' || !/^0x[0-9a-fA-F]{130}$/.test(signature)) return null;
  const bytes = Buffer.from(signature.slice(2), 'hex');
  let v = bytes[64];
  if (v >= 27) v -= 27;
  if (v !== 0 && v !== 1) return null;
  try {
    const recovered = Buffer.concat([Buffer.from([v]), bytes.subarray(0, 64)]);
    const pub = secp256k1.recoverPublicKey(recovered, personalHash(message), { prehash: false });
    const uncompressed = secp256k1.Point.fromBytes(pub).toBytes(false);
    return `0x${keccak256(Buffer.from(uncompressed.subarray(1))).slice(-40)}`;
  } catch {
    return null;
  }
}
