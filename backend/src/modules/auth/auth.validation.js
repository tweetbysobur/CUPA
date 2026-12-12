// Request validation for authentication. Unknown fields are rejected.
import { ValidationError } from '../../utils/errors.js';
import { PASSWORD_MAX, PASSWORD_MIN } from './passwords.js';

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function onlyKeys(body, allowed) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new ValidationError('The request body must be a JSON object.');
  const extra = Object.keys(body).filter((k) => !allowed.includes(k));
  if (extra.length) throw new ValidationError('The request contains unsupported fields.', extra.map((field) => ({ field, code: 'UNSUPPORTED_FIELD' })));
}

export function email(value) {
  const v = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!EMAIL_RE.test(v) || v.length > 254) throw new ValidationError('Enter a valid email address.', [{ field: 'email', code: 'INVALID_EMAIL' }]);
  return v;
}

function password(value, field = 'password') {
  if (typeof value !== 'string' || value.length < PASSWORD_MIN || value.length > PASSWORD_MAX) {
    throw new ValidationError(`Passwords must be ${PASSWORD_MIN} to ${PASSWORD_MAX} characters.`, [{ field, code: 'INVALID_PASSWORD' }]);
  }
  return value;
}

function token(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(value)) {
    throw new ValidationError('This link is invalid or has expired. Request a new one.', [{ field: 'token', code: 'INVALID_OR_EXPIRED_TOKEN' }]);
  }
  return value;
}

export function register(body) {
  onlyKeys(body, ['name', 'email', 'password']);
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (name.length < 1 || name.length > 100) throw new ValidationError('Enter your name (up to 100 characters).', [{ field: 'name', code: 'INVALID_NAME' }]);
  return { name, email: email(body.email), password: password(body.password) };
}

export function login(body) {
  onlyKeys(body, ['email', 'password']);
  if (typeof body.password !== 'string' || body.password.length === 0 || body.password.length > PASSWORD_MAX) {
    throw new ValidationError('Enter your password.', [{ field: 'password', code: 'REQUIRED' }]);
  }
  return { email: email(body.email), password: body.password };
}

export function emailOnly(body) {
  onlyKeys(body, ['email']);
  return email(body.email);
}

export function tokenOnly(body) {
  onlyKeys(body, ['token']);
  return token(body.token);
}

export function reset(body) {
  onlyKeys(body, ['token', 'password']);
  return { token: token(body.token), password: password(body.password) };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function walletEcosystem(value) {
  if (value !== 'solana' && value !== 'evm') throw new ValidationError('ecosystem must be solana or evm.', [{ field: 'ecosystem', code: 'INVALID_ECOSYSTEM' }]);
  return value;
}

// The address is checked and normalised by the service, which knows the ecosystem's format.
export function walletChallenge(body) {
  onlyKeys(body, ['ecosystem', 'address']);
  if (typeof body.address !== 'string' || body.address.length < 1 || body.address.length > 64) {
    throw new ValidationError('Enter the wallet address.', [{ field: 'address', code: 'INVALID_ADDRESS' }]);
  }
  return { ecosystem: walletEcosystem(body.ecosystem), address: body.address.trim() };
}

export function walletSignature(body) {
  onlyKeys(body, ['challengeId', 'signature']);
  if (typeof body.challengeId !== 'string' || !UUID_RE.test(body.challengeId)) {
    throw new ValidationError('The sign-in request is invalid. Start again.', [{ field: 'challengeId', code: 'INVALID_ID' }]);
  }
  if (typeof body.signature !== 'string' || body.signature.length < 1 || body.signature.length > 200) {
    throw new ValidationError('The signature is missing or too long.', [{ field: 'signature', code: 'INVALID_SIGNATURE' }]);
  }
  return { challengeId: body.challengeId.toLowerCase(), signature: body.signature };
}
