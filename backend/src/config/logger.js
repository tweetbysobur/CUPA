// Structured JSON logging with pino. Sensitive keys are redacted at any depth
// before a record is written, so a caller cannot leak them by accident.
import pino from 'pino';

export const REDACTED = '[REDACTED]';

// Keys whose values must never reach a log line. Matched case-insensitively
// after removing separators, so "private_key", "privateKey" and "PRIVATE-KEY" all match.
const SENSITIVE_KEY_PARTS = [
  'privatekey',
  'seed',
  'mnemonic',
  'recoveryphrase',
  'secret',
  'password',
  'passphrase',
  'apikey',
  'token',
  'authorization',
  'cookie',
  'signature',
  'databaseurl',
  'connectionstring',
  'credential',
];

export function isSensitiveKey(key) {
  const normalised = String(key).toLowerCase().replace(/[^a-z0-9]/g, '');
  return SENSITIVE_KEY_PARTS.some((part) => normalised.includes(part));
}

// Values that look like secrets even under an innocent key.
const SENSITIVE_VALUE_PATTERNS = [
  /\b0x[0-9a-fA-F]{64}\b/g, // 32-byte hex: EVM private key shape
  /postgres(?:ql)?:\/\/[^\s"']+/gi, // connection strings with credentials
  /\bBearer\s+[A-Za-z0-9._~+/=-]+/g,
];

export function redactString(value) {
  let out = value;
  for (const pattern of SENSITIVE_VALUE_PATTERNS) out = out.replace(pattern, REDACTED);
  return out;
}

export function redact(value, depth = 0, seen = new WeakSet()) {
  if (depth > 8) return '[Truncated]';
  if (typeof value === 'string') return redactString(value);
  if (value === null || typeof value !== 'object') return value;
  if (seen.has(value)) return '[Circular]';
  seen.add(value);
  if (value instanceof Error) {
    return redact({ name: value.name, message: value.message, code: value.code, stack: value.stack }, depth + 1, seen);
  }
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1, seen));
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    out[k] = isSensitiveKey(k) ? REDACTED : redact(v, depth + 1, seen);
  }
  return out;
}

export function createLogger({ level = 'info', destination } = {}) {
  return pino(
    {
      level,
      base: { service: 'cupa-backend' },
      timestamp: pino.stdTimeFunctions.isoTime,
      messageKey: 'message',
      formatters: {
        level: (label) => ({ level: label }),
        log: (object) => redact(object),
      },
      hooks: {
        // Redact secrets that appear in the message text itself.
        logMethod(args, method) {
          method.apply(
            this,
            args.map((a) => (typeof a === 'string' ? redactString(a) : a)),
          );
        },
      },
    },
    destination,
  );
}
