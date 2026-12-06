// Argon2id password hashing (D-9). Parameters are OWASP's minimum recommendation:
// 19 MiB memory, 2 iterations, 1 lane. The PHC string stores them, so they can be raised later.
import { hash, verify } from '@node-rs/argon2';

const OPTIONS = { algorithm: 2, memoryCost: 19456, timeCost: 2, parallelism: 1 };
export const PASSWORD_MIN = 12;
export const PASSWORD_MAX = 128;

export const hashPassword = (password) => hash(password, OPTIONS);

// Verified against a real hash when the account does not exist, so the response
// time does not reveal whether an email is registered.
let dummy;
export async function verifyPassword(phc, password) {
  if (!phc) {
    dummy ??= await hashPassword('cupa-timing-equaliser');
    await verify(dummy, password).catch(() => false);
    return false;
  }
  return verify(phc, password).catch(() => false);
}
