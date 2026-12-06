// Canonical provider error types (API_INTEGRATION.md 6.9.1). Adapters throw
// ProviderError; anything else is treated as an untyped provider_error.
export const PROVIDER_ERROR_TYPES = [
  'timeout', 'rate_limited', 'auth_failed', 'outage', 'invalid_response', 'unsupported_network',
  'unsupported_asset', 'missing_data', 'stale_data', 'partial_response',
];

const UNAVAILABLE_REASON = {
  timeout: 'provider_timeout',
  rate_limited: 'rate_limited',
  auth_failed: 'provider_error',
  outage: 'provider_error',
  invalid_response: 'invalid_response',
  unsupported_network: 'unsupported_network',
  unsupported_asset: 'unsupported_asset',
  missing_data: 'missing_data',
  stale_data: 'stale_data',
};

export class ProviderError extends Error {
  constructor(errorType, safeMessage) {
    super(safeMessage);
    this.errorType = PROVIDER_ERROR_TYPES.includes(errorType) ? errorType : 'provider_error';
    this.safeMessage = safeMessage;
  }
}

// Exactly one unavailable_reason per error (6.9.1). History operations map a
// partial response to incomplete_indexing; everything else to missing_data.
export function unavailableReason(err, { historyOperation = false } = {}) {
  if (!(err instanceof ProviderError)) return 'provider_error';
  if (err.errorType === 'partial_response') return historyOperation ? 'incomplete_indexing' : 'missing_data';
  return UNAVAILABLE_REASON[err.errorType] ?? 'provider_error';
}
