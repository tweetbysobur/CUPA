// Fixed-window rate limits stored in PostgreSQL, so every API instance shares
// them. Keys are hashes: raw emails and IP addresses are never stored.
import { TooManyRequestsError } from '../../utils/errors.js';
import { sha256Hex } from './crypto.js';

export const LIMITS = {
  login_ip: { limit: 30, windowSec: 900 },
  login_email: { limit: 10, windowSec: 900 },
  register_ip: { limit: 10, windowSec: 3600 },
  email_send_ip: { limit: 10, windowSec: 3600 },
  email_send_email: { limit: 3, windowSec: 3600 },
  token_ip: { limit: 20, windowSec: 900 },
  google_ip: { limit: 30, windowSec: 900 },
  // Wallet sign-in: each challenge is a database row, each verify checks a signature.
  wallet_auth_ip: { limit: 30, windowSec: 900 },
  // Phase 8: per signed-in user. Each call spends provider quota or issues a challenge.
  safe_trade_user: { limit: 30, windowSec: 3600 },
  guardian_user: { limit: 60, windowSec: 3600 },
  // Portfolio and token lookups spend provider quota per call.
  portfolio_user: { limit: 60, windowSec: 3600 },
  audit_user: { limit: 120, windowSec: 3600 },
  token_lookup_user: { limit: 60, windowSec: 3600 },
  // Each investigation can spend provider quota and model tokens.
  contract_analysis_user: { limit: 10, windowSec: 3600 },
  telegram_link_user: { limit: 10, windowSec: 3600 },
  investigation_user: { limit: 20, windowSec: 3600 },
  investigation_pdf_user: { limit: 30, windowSec: 3600 },
  ownership_challenge_user: { limit: 20, windowSec: 3600 },
  // Quick scan on the landing page, no account. Two GoPlus calls each: per visitor, and a cap for everyone
  // together so anonymous use cannot use up the GoPlus quota signed-in users depend on.
  public_scan_ip: { limit: 10, windowSec: 3600 },
  public_scan_all: { limit: 300, windowSec: 3600 },
};

export function createRateLimiter({ prisma, now = () => new Date() }) {
  return {
    // Throws 429 when over the limit. A database failure propagates: auth fails closed.
    async hit(scope, identifier) {
      const { limit, windowSec } = LIMITS[scope];
      const t = now().getTime();
      const windowStart = new Date(t - (t % (windowSec * 1000)));
      const key = `${scope}:${sha256Hex(String(identifier).toLowerCase())}`;
      const [{ count }] = await prisma.$queryRaw`
        INSERT INTO rate_limit_bucket (key, window_start, count) VALUES (${key}, ${windowStart}, 1)
        ON CONFLICT (key, window_start) DO UPDATE SET count = rate_limit_bucket.count + 1
        RETURNING count`;
      if (count > limit) {
        throw new TooManyRequestsError(Math.ceil((windowStart.getTime() + windowSec * 1000 - t) / 1000));
      }
    },
  };
}
