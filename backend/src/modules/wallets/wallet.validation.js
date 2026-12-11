// Request validation. Bodies are whitelisted: unknown fields are rejected, so
// no endpoint can accept a seed phrase, private key or signature by accident.
import { ValidationError } from '../../utils/errors.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NETWORK_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

function onlyKeys(body, allowed) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new ValidationError('The request body must be a JSON object.');
  const extra = Object.keys(body).filter((k) => !allowed.includes(k));
  if (extra.length) throw new ValidationError('The request contains unsupported fields.', extra.map((field) => ({ field, code: 'UNSUPPORTED_FIELD' })));
}

function networksField(value) {
  if (!Array.isArray(value) || value.length === 0 || value.length > 10 || !value.every((n) => typeof n === 'string' && NETWORK_RE.test(n))) {
    throw new ValidationError('networks must be a list of 1 to 10 network ids.', [{ field: 'networks', code: 'INVALID_NETWORKS' }]);
  }
  return value;
}

function labelField(value) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || value.trim().length < 1 || value.trim().length > 64) {
    throw new ValidationError('label must be 1 to 64 characters.', [{ field: 'label', code: 'INVALID_LABEL' }]);
  }
  return value.trim();
}

export function walletId(value) {
  if (!UUID_RE.test(value)) throw new ValidationError('The wallet id is invalid.', [{ field: 'walletId', code: 'INVALID_ID' }]);
  return value.toLowerCase();
}

export function networkId(value) {
  if (!NETWORK_RE.test(value)) throw new ValidationError('The network id is invalid.', [{ field: 'networkId', code: 'INVALID_ID' }]);
  return value;
}

export function registerBody(body) {
  onlyKeys(body, ['address', 'ecosystem', 'accessType', 'networks', 'label']);
  if (typeof body.address !== 'string' || body.address.length === 0 || body.address.length > 64) {
    throw new ValidationError('address is required.', [{ field: 'address', code: 'REQUIRED' }]);
  }
  if (body.ecosystem !== undefined && !['evm', 'solana'].includes(body.ecosystem)) {
    throw new ValidationError('ecosystem must be evm or solana.', [{ field: 'ecosystem', code: 'INVALID_ECOSYSTEM' }]);
  }
  if (!['watch_only', 'connected'].includes(body.accessType)) {
    throw new ValidationError('accessType must be watch_only or connected.', [{ field: 'accessType', code: 'INVALID_ACCESS_TYPE' }]);
  }
  return { address: body.address.trim(), ecosystem: body.ecosystem, accessType: body.accessType, networks: networksField(body.networks), label: labelField(body.label) };
}

export function networksBody(body) {
  onlyKeys(body, ['networks']);
  return networksField(body.networks);
}

export function labelBody(body) {
  onlyKeys(body, ['label']);
  return labelField(body.label);
}

export function listQuery(query) {
  const limit = query.limit === undefined ? 20 : Number(query.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new ValidationError('limit must be an integer from 1 to 100.', [{ field: 'limit', code: 'INVALID_LIMIT' }]);
  }
  return { limit, cursor: query.cursor };
}

// History queries for /activity (token transfers) and /trades (DEX trades).
// One request covers one window of at most 30 days (CoinGecko's limit). With
// no window the last 7 days are used and the window is returned, so a client
// never mistakes one window for the full history. Further pages use the
// opaque cursor returned per network, which pins the network and window.
const DAY_MS = 24 * 60 * 60 * 1000;
export const HISTORY_MAX_WINDOW_MS = 30 * DAY_MS;
export const HISTORY_DEFAULT_WINDOW_MS = 7 * DAY_MS;
const PROVIDER_CURSOR_RE = /^[A-Za-z0-9._~+/=-]{1,2048}$/;

function instant(value, field) {
  if (typeof value !== 'string' || value.length > 40 || !/^\d{4}-\d{2}-\d{2}T/.test(value) || Number.isNaN(Date.parse(value))) {
    throw new ValidationError(`${field} must be an ISO 8601 date and time.`, [{ field, code: 'INVALID_DATE' }]);
  }
  return Date.parse(value);
}

export function encodeHistoryCursor({ walletId: w, capability: k, networkId: n, window, providerCursor: c }) {
  return Buffer.from(JSON.stringify({ w, k, n, f: window.from, t: window.to, c })).toString('base64url');
}

function decodeHistoryCursor(cursor, walletIdValue, capability) {
  const bad = () => new ValidationError('The cursor is invalid.', [{ field: 'cursor', code: 'INVALID_CURSOR' }]);
  if (typeof cursor !== 'string' || cursor.length > 4096) throw bad();
  let d;
  try {
    d = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    throw bad();
  }
  if (!d || d.w !== walletIdValue || d.k !== capability || typeof d.n !== 'string' || !NETWORK_RE.test(d.n)) throw bad();
  if (typeof d.c !== 'string' || !PROVIDER_CURSOR_RE.test(d.c)) throw bad();
  const from = Date.parse(d.f);
  const to = Date.parse(d.t);
  if (Number.isNaN(from) || Number.isNaN(to) || from >= to || to - from > HISTORY_MAX_WINDOW_MS) throw bad();
  return { networkId: d.n, window: { from: new Date(from).toISOString(), to: new Date(to).toISOString() }, cursor: d.c };
}

export function historyQuery(query, { walletId: walletIdValue, capability, now = Date.now() }) {
  const allowed = ['from', 'to', 'network', 'cursor'];
  const extra = Object.keys(query).filter((k) => !allowed.includes(k));
  if (extra.length) throw new ValidationError('The request contains unsupported parameters.', extra.map((field) => ({ field, code: 'UNSUPPORTED_FIELD' })));
  if (query.cursor !== undefined) {
    if (query.from !== undefined || query.to !== undefined || query.network !== undefined) {
      throw new ValidationError('cursor cannot be combined with from, to or network.', [{ field: 'cursor', code: 'CURSOR_EXCLUSIVE' }]);
    }
    return decodeHistoryCursor(query.cursor, walletIdValue, capability);
  }
  if ((query.from === undefined) !== (query.to === undefined)) {
    throw new ValidationError('from and to must be given together.', [{ field: 'from', code: 'WINDOW_INCOMPLETE' }]);
  }
  let from;
  let to;
  if (query.from === undefined) {
    to = now;
    from = now - HISTORY_DEFAULT_WINDOW_MS;
  } else {
    from = instant(query.from, 'from');
    to = instant(query.to, 'to');
    if (from >= to) throw new ValidationError('from must be before to.', [{ field: 'from', code: 'INVALID_WINDOW' }]);
    if (to - from > HISTORY_MAX_WINDOW_MS) throw new ValidationError('The window cannot exceed 30 days.', [{ field: 'to', code: 'WINDOW_TOO_LONG' }]);
    if (to > now + 5 * 60 * 1000) throw new ValidationError('to cannot be in the future.', [{ field: 'to', code: 'INVALID_WINDOW' }]);
  }
  const networkIdValue = query.network === undefined ? null : networkId(query.network);
  return { networkId: networkIdValue, window: { from: new Date(from).toISOString(), to: new Date(to).toISOString() }, cursor: null };
}

// Routes that take no query parameters reject any, as the other wallet routes do.
export function noQuery(query) {
  const extra = Object.keys(query ?? {});
  if (extra.length) throw new ValidationError('The request contains unsupported parameters.', extra.map((field) => ({ field, code: 'UNSUPPORTED_FIELD' })));
}

// Length and character check only; the service validates the format for the network's ecosystem.
export function tokenAddress(value) {
  if (typeof value !== 'string' || !/^[0-9A-Za-z]{32,44}$/.test(value)) {
    throw new ValidationError('The token address is invalid.', [{ field: 'address', code: 'INVALID_ADDRESS' }]);
  }
  return value;
}

// PATCH /:walletId/monitoring. `networks` is optional: without it every selected network changes.
export function monitoringBody(body) {
  onlyKeys(body, ['enabled', 'networks']);
  if (typeof body.enabled !== 'boolean') {
    throw new ValidationError('enabled must be true or false.', [{ field: 'enabled', code: 'INVALID_ENABLED' }]);
  }
  return { enabled: body.enabled, networks: body.networks === undefined ? undefined : networksField(body.networks) };
}

// GET /:walletId/monitoring/events
export function monitoringEventsQuery(query) {
  onlyKeys(query, ['network', 'cursor', 'limit']);
  const limit = query.limit === undefined ? undefined : Number(query.limit);
  if (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > 50)) {
    throw new ValidationError('limit must be an integer from 1 to 50.', [{ field: 'limit', code: 'INVALID_LIMIT' }]);
  }
  if (query.cursor !== undefined && (typeof query.cursor !== 'string' || query.cursor.length > 200)) {
    throw new ValidationError('The cursor is invalid.', [{ field: 'cursor', code: 'INVALID_CURSOR' }]);
  }
  return { networkId: query.network === undefined ? undefined : networkId(query.network), cursor: query.cursor, limit };
}

// Shape only (0x and 40 hex characters); the service checks the EIP-55 checksum.
export function evmAddressShape(value) {
  if (typeof value !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(value)) {
    throw new ValidationError('Enter an EVM address: 0x followed by 40 hexadecimal characters.', [{ field: 'address', code: 'INVALID_ADDRESS' }]);
  }
  return value;
}

// Shape only for the quick scan: an EVM address, or a base58 Solana public key. The service checks the rest.
export function scanAddressShape(value) {
  if (typeof value !== 'string' || !(/^0x[0-9a-fA-F]{40}$/.test(value) || /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value))) {
    throw new ValidationError('Enter a Solana address or an EVM address (0x followed by 40 hexadecimal characters).', [{ field: 'address', code: 'INVALID_ADDRESS' }]);
  }
  return value;
}

// The quick scan takes an address (wallet, token or contract) or a transaction: an EVM hash
// (0x and 64 hexadecimal characters) or a Solana signature (64 to 88 base58 characters).
export function scanInputShape(value) {
  if (typeof value !== 'string' || !/^(0x[0-9a-fA-F]{40}|0x[0-9a-fA-F]{64}|[1-9A-HJ-NP-Za-km-z]{32,44}|[1-9A-HJ-NP-Za-km-z]{64,88})$/.test(value)) {
    throw new ValidationError('Enter a wallet, token or contract address, or a transaction hash, on Solana or an EVM network.', [{ field: 'address', code: 'INVALID_ADDRESS' }]);
  }
  return value;
}
