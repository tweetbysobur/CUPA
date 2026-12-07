// Google sign-in: OAuth 2.0 authorization code flow with PKCE, and ID token
// validation on the server (D-9). Nothing the browser sends about the user's
// identity is trusted: identity comes only from an ID token this server
// obtained from Google's token endpoint and verified itself.
import { createPublicKey, verify as verifySignature } from 'node:crypto';
import { pkceChallenge } from './crypto.js';

export const GOOGLE = {
  authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
  token: 'https://oauth2.googleapis.com/token',
  jwks: 'https://www.googleapis.com/oauth2/v3/certs',
  issuers: ['https://accounts.google.com', 'accounts.google.com'],
};
const CLOCK_SKEW_SEC = 60;
const TIMEOUT_MS = 8000;

// detail carries Google's OAuth error code (for example invalid_client) or an
// HTTP status. It never holds a token, code or secret, so it is safe to log.
export class GoogleAuthError extends Error {
  constructor(reason, detail) {
    super(reason);
    this.reason = reason;
    if (detail) this.detail = detail;
  }
}

const oauthErrorCode = (body, status) =>
  typeof body?.error === 'string' && /^[a-z_]{1,40}$/.test(body.error) ? body.error : `http_${status}`;

export function createGoogleClient({ config, fetchImpl = fetch, now = () => Date.now() }) {
  const google = config.google;
  let jwksCache = { keys: null, expiresAt: 0 };

  async function call(url, init) {
    try {
      return await fetchImpl(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      throw new GoogleAuthError('google_unreachable');
    }
  }

  async function signingKey(kid, { refresh = false } = {}) {
    if (refresh || !jwksCache.keys || jwksCache.expiresAt <= now()) {
      const res = await call(GOOGLE.jwks);
      if (!res.ok) throw new GoogleAuthError('jwks_unavailable');
      const body = await res.json().catch(() => null);
      if (!Array.isArray(body?.keys)) throw new GoogleAuthError('jwks_invalid');
      const maxAge = Number(/max-age=(\d+)/.exec(res.headers?.get?.('cache-control') ?? '')?.[1] ?? 3600);
      jwksCache = { keys: body.keys, expiresAt: now() + Math.min(maxAge, 86400) * 1000 };
    }
    const jwk = jwksCache.keys.find((k) => k.kid === kid && k.kty === 'RSA');
    if (!jwk && !refresh) return signingKey(kid, { refresh: true }); // key rotation
    if (!jwk) throw new GoogleAuthError('unknown_signing_key');
    return createPublicKey({ key: jwk, format: 'jwk' });
  }

  return {
    configured: Boolean(google),

    authorizationUrl({ state, nonce, codeVerifier }) {
      const u = new URL(GOOGLE.authorize);
      u.search = new URLSearchParams({
        client_id: google.clientId,
        redirect_uri: google.redirectUri,
        response_type: 'code',
        scope: 'openid email profile',
        state,
        nonce,
        code_challenge: pkceChallenge(codeVerifier),
        code_challenge_method: 'S256',
        prompt: 'select_account',
      }).toString();
      return u.toString();
    },

    async exchangeCode(code, codeVerifier) {
      const res = await call(GOOGLE.token, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: google.clientId,
          client_secret: google.clientSecret,
          redirect_uri: google.redirectUri,
          grant_type: 'authorization_code',
          code_verifier: codeVerifier,
        }).toString(),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || typeof body?.id_token !== 'string') throw new GoogleAuthError('code_exchange_failed', oauthErrorCode(body, res.status));
      return body.id_token; // access and refresh tokens are discarded, never stored
    },

    // Checks signature, issuer, audience, expiry, issue time, nonce and verified email.
    async verifyIdToken(idToken, expectedNonce) {
      const parts = String(idToken).split('.');
      if (parts.length !== 3) throw new GoogleAuthError('malformed_token');
      let header;
      let claims;
      try {
        header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
        claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
      } catch {
        throw new GoogleAuthError('malformed_token');
      }
      if (header.alg !== 'RS256' || typeof header.kid !== 'string') throw new GoogleAuthError('unsupported_algorithm');
      const key = await signingKey(header.kid);
      const valid = verifySignature('RSA-SHA256', Buffer.from(`${parts[0]}.${parts[1]}`), key, Buffer.from(parts[2], 'base64url'));
      if (!valid) throw new GoogleAuthError('invalid_signature');

      const t = Math.floor(now() / 1000);
      if (!GOOGLE.issuers.includes(claims.iss)) throw new GoogleAuthError('invalid_issuer');
      const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
      if (!audiences.includes(google.clientId) || (audiences.length > 1 && claims.azp !== google.clientId)) throw new GoogleAuthError('invalid_audience');
      if (typeof claims.exp !== 'number' || claims.exp + CLOCK_SKEW_SEC < t) throw new GoogleAuthError('expired');
      if (typeof claims.iat !== 'number' || claims.iat - CLOCK_SKEW_SEC > t) throw new GoogleAuthError('issued_in_future');
      if (typeof claims.nonce !== 'string' || claims.nonce !== expectedNonce) throw new GoogleAuthError('nonce_mismatch');
      if (typeof claims.sub !== 'string' || !claims.sub || claims.sub.length > 255) throw new GoogleAuthError('missing_subject');
      if (claims.email_verified !== true || typeof claims.email !== 'string') throw new GoogleAuthError('email_not_verified');
      return { subject: claims.sub, email: claims.email.trim().toLowerCase(), name: typeof claims.name === 'string' ? claims.name.trim() : null };
    },
  };
}
