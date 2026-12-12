// Authentication and authorization boundary (D-9, D-17).
//
// Identity comes only from the server-side session named by the HttpOnly
// session cookie. Client-supplied user ids and headers are never trusted.
import { cookieNames, parseCookies } from '../modules/auth/cookies.js';
import { safeEqual } from '../modules/auth/crypto.js';
import { isVerifiedAccount } from '../modules/auth/wallet-auth.js';
import { AppError, AuthenticationRequiredError, ForbiddenError } from '../utils/errors.js';

export function resolveIdentity({ sessions, config } = {}) {
  const names = config ? cookieNames(config) : null;
  return async (req, res, next) => {
    req.auth = null;
    req.cookies = parseCookies(req.headers.cookie);
    if (!sessions) return next();
    const token = req.cookies[names.session];
    if (!token) return next();
    try {
      const s = await sessions.resolve(token);
      if (s) {
        req.sessionToken = token;
        req.auth = { userId: s.user.id, sessionId: s.sessionId, verified: isVerifiedAccount(s.user), csrfToken: s.csrfToken };
      }
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

export function requireAuthenticatedUser() {
  return (req, res, next) => {
    if (!req.auth?.userId) return next(new AuthenticationRequiredError());
    return next();
  };
}

// D-17: a registered and verified account is required for wallets. Verified means a verified
// email, or an account that signs in with a wallet (the signature proved its owner).
export function requireVerifiedUser() {
  return (req, res, next) => {
    if (!req.auth?.userId) return next(new AuthenticationRequiredError());
    if (!req.auth.verified) {
      const err = new ForbiddenError('Verify your email address first.');
      err.code = 'EMAIL_NOT_VERIFIED';
      return next(err);
    }
    return next();
  };
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

// CSRF protection for state-changing requests, in two layers:
// 1. Origin: a browser request from another site is refused (covers sign-in and sign-up forms too).
// 2. Token: a request carrying a session must send X-CSRF-Token, an HMAC of the session token
//    that only same-origin script can obtain (from /auth/me or the sign-in response).
export function csrfProtection(config) {
  const allowed = new Set([config.appUrl, ...config.corsOrigins]);
  const reject = () => new AppError('The request was refused by cross-site request protection.', { status: 403, code: 'CSRF_REJECTED', category: 'authorization', expose: true });
  return (req, res, next) => {
    if (SAFE_METHODS.has(req.method)) return next();
    const origin = req.headers.origin;
    if (origin && !allowed.has(origin)) return next(reject());
    const site = req.headers['sec-fetch-site'];
    if (!origin && site && site !== 'same-origin' && site !== 'none') return next(reject());
    if (req.auth && !safeEqual(req.headers['x-csrf-token'], req.auth.csrfToken)) return next(reject());
    return next();
  };
}

// Service-layer ownership check. Database constraints remain the primary
// boundary (DATABASE_SCHEMA.md 18.3); this is the second layer.
export function assertOwnership(auth, ownerUserId) {
  if (!auth?.userId) throw new AuthenticationRequiredError();
  if (!ownerUserId || ownerUserId !== auth.userId) throw new ForbiddenError();
}
