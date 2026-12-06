// Small cryptographic helpers built on node:crypto only.
import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';

export const randomToken = (bytes = 32) => randomBytes(bytes).toString('base64url');
export const sha256Hex = (value) => createHash('sha256').update(value).digest('hex');
export const hmacHex = (key, value) => createHmac('sha256', key).update(value).digest('hex');

export function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export const pkceChallenge = (verifier) => createHash('sha256').update(verifier).digest('base64url');

const subKey = (secret, purpose) => Buffer.from(hkdfSync('sha256', secret, 'cupa', purpose, 32));

// Authenticated encryption (AES-256-GCM) for short-lived server state carried in a cookie.
export function seal(secret, purpose, payload) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', subKey(secret, purpose), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
}

export function unseal(secret, purpose, sealed) {
  try {
    const raw = Buffer.from(String(sealed), 'base64url');
    if (raw.length < 29) return null;
    const decipher = createDecipheriv('aes-256-gcm', subKey(secret, purpose), raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    return JSON.parse(Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8'));
  } catch {
    return null;
  }
}
