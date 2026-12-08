// Canonical execution intent (DATABASE_SCHEMA.md 11.4, PO-3). One function builds both
// the prepared and the submitted side, so the database can compare two strings.
// Anything missing or not normalisable throws IntentError: the comparison is then
// impossible and the action can only end unverified.
export class IntentError extends Error {
  constructor(field, message) {
    super(message);
    this.field = field;
  }
}

const ADDR_RE = /^0x[0-9a-fA-F]{40}$/;
const HEX_DATA_RE = /^0x([0-9a-fA-F]{2})*$/;

function decimal(field, v) {
  if (typeof v === 'bigint') {
    if (v < 0n) throw new IntentError(field, `${field} is negative.`);
    return v.toString();
  }
  if (typeof v === 'string' && /^0x[0-9a-fA-F]+$/.test(v)) return BigInt(v).toString();
  if (typeof v === 'string' && /^(0|[1-9][0-9]*)$/.test(v)) return v;
  if (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0) return String(v);
  throw new IntentError(field, `${field} is missing or not an exact integer.`);
}

function address(field, v) {
  if (typeof v !== 'string' || !ADDR_RE.test(v)) throw new IntentError(field, `${field} is missing or not an address.`);
  return v.toLowerCase();
}

export function canonicalIntent({ chainId, data, from, to, value }) {
  const c = decimal('chainId', chainId);
  if (c === '0') throw new IntentError('chainId', 'chainId is zero.');
  const d = data === '' || data === undefined ? null : data;
  if (typeof d !== 'string' || !HEX_DATA_RE.test(d)) throw new IntentError('data', 'data is missing or not even-length hex.');
  // Fixed key order chainId, data, from, to, value, all strings, no whitespace (RFC 8785 for this shape).
  return JSON.stringify({ chainId: c, data: d.toLowerCase(), from: address('from', from), to: address('to', to), value: decimal('value', value) });
}

const pad32 = (hex) => hex.replace(/^0x/, '').toLowerCase().padStart(64, '0');

/** approve(spender, 0): the only calldata CUPA prepares. */
export function revokeCalldata(spender) {
  address('spender', spender);
  return `0x095ea7b3${pad32(spender)}${'0'.repeat(64)}`;
}
