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
