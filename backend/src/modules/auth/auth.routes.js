import { Router } from 'express';
import { requireAuthenticatedUser } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';
import { sendSuccess } from '../../utils/response.js';
import { cookieNames, oauthCookieOptions, sessionCookieOptions } from './cookies.js';
import { randomToken, safeEqual, seal, unseal } from './crypto.js';
import { GoogleAuthError } from './google.js';
import * as v from './auth.validation.js';
import { noopAudit } from '../audit/audit.js';
import { clientIpOf } from '../../utils/client-ip.js';

// /api/v1/auth
// A return path after sign-in: a same-site path of plain segments such as /portfolio or /docs/approval-guardian.
// Anything else (another host, //, a backslash, a query) is dropped, so sign-in can never send someone off CUPA.
export function safeReturnPath(value) {
  return typeof value === 'string' && /^\/(?:[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*)?$/.test(value) && value.length <= 200 ? value : null;
}

export function createAuthRouter({ config, auth, sessions, google, limiter, logger, audit = noopAudit }) {
  const router = Router();
  const names = cookieNames(config);
  const clientIp = (req) => clientIpOf(req, { header: config.clientIpHeader ?? null });

  const setSession = (res, session) => res.cookie(names.session, session.token, sessionCookieOptions(config, sessions.ttlMs));
  const clearSession = (res) => res.clearCookie(names.session, { ...sessionCookieOptions(config, 0), maxAge: undefined });
  const googleUnavailable = () => new AppError('Google sign-in is not configured.', { status: 503, code: 'GOOGLE_NOT_CONFIGURED', category: 'dependency', expose: true });

  router.post('/register', async (req, res) => {
    const body = v.register(req.body);
    await limiter.hit('register_ip', clientIp(req));
    await limiter.hit('email_send_email', body.email);
    // Same response whether or not the email already has an account.
    sendSuccess(res, await auth.register(body), 202);
  });

  router.post('/login', async (req, res) => {
    const body = v.login(req.body);
    await limiter.hit('login_ip', clientIp(req));
    await limiter.hit('login_email', body.email);
    const { session, user } = await auth.login(body, { replacing: req.sessionToken });
    setSession(res, session);
    sendSuccess(res, { user, csrfToken: session.csrfToken });
  });

  router.post('/logout', async (req, res) => {
    await sessions.revoke(req.sessionToken);
    if (req.auth?.userId) await audit.record({ action: 'session.signed_out', subjectUserId: req.auth.userId });
    clearSession(res);
    res.status(204).end();
  });

  // Which sign-in methods work right now. Public, no account data. Password needs email delivery for verification.
  router.get('/methods', (req, res) => {
    sendSuccess(res, { password: Boolean(auth.emailConfigured), google: Boolean(google?.configured), wallet: true });
  });

  router.get('/me', requireAuthenticatedUser(), async (req, res) => {
    res.set('Cache-Control', 'no-store');
    sendSuccess(res, { user: await auth.userDto(req.auth.userId), csrfToken: req.auth.csrfToken });
  });

  router.post('/verify-email', async (req, res) => {
    const token = v.tokenOnly(req.body);
    await limiter.hit('token_ip', clientIp(req));
    sendSuccess(res, await auth.verifyEmail(token));
  });

  router.post('/resend-verification', async (req, res) => {
    const address = v.emailOnly(req.body);
    await limiter.hit('email_send_ip', clientIp(req));
    await limiter.hit('email_send_email', address);
    sendSuccess(res, await auth.resendVerification(address), 202);
  });

  router.post('/forgot-password', async (req, res) => {
    const address = v.emailOnly(req.body);
    await limiter.hit('email_send_ip', clientIp(req));
    await limiter.hit('email_send_email', address);
    sendSuccess(res, await auth.forgotPassword(address), 202);
  });

  router.post('/reset-password', async (req, res) => {
    const body = v.reset(req.body);
    await limiter.hit('token_ip', clientIp(req));
    await auth.resetPassword(body.token, body.password);
    clearSession(res);
    sendSuccess(res, { reset: true });
  });

  // ---- Wallet ----
  // Sign-in and sign-up with a Solana or EVM wallet. The wallet signs a plain-text message; nothing
  // is sent on-chain. The response sets the session cookie, as Google's callback does.
  router.post('/wallet/challenge', async (req, res) => {
    const body = v.walletChallenge(req.body);
    await limiter.hit('wallet_auth_ip', clientIp(req));
    sendSuccess(res, await auth.wallet.challenge({ intent: 'sign_in', ...body }), 201);
  });

  router.post('/wallet/sign-in', async (req, res) => {
    const body = v.walletSignature(req.body);
    await limiter.hit('wallet_auth_ip', clientIp(req));
    const { session, user, created } = await auth.wallet.signIn(body, { replacing: req.sessionToken });
    setSession(res, session);
    sendSuccess(res, { user, created, csrfToken: session.csrfToken });
  });

  // Linking is bound to the signed-in account and CSRF-protected.
  router.post('/wallet/link/challenge', requireAuthenticatedUser(), async (req, res) => {
    const body = v.walletChallenge(req.body);
    await limiter.hit('wallet_auth_ip', clientIp(req));
    sendSuccess(res, await auth.wallet.challenge({ intent: 'link', ...body }, req.auth), 201);
  });

  router.post('/wallet/link', requireAuthenticatedUser(), async (req, res) => {
    const body = v.walletSignature(req.body);
    await limiter.hit('wallet_auth_ip', clientIp(req));
    sendSuccess(res, { user: await auth.wallet.link(req.auth.userId, body) });
  });

  router.delete('/wallet/link/:ecosystem', requireAuthenticatedUser(), async (req, res) => {
    sendSuccess(res, { user: await auth.wallet.unlink(req.auth.userId, v.walletEcosystem(req.params.ecosystem)) });
  });

  // ---- Google ----
  function startGoogle(res, intent, extra = {}) {
    const state = randomToken(32);
    const nonce = randomToken(32);
    const codeVerifier = randomToken(48);
    const sealed = seal(config.sessionSecret, 'oauth', { state, nonce, codeVerifier, intent, exp: Date.now() + 10 * 60 * 1000, ...extra });
    res.cookie(names.oauth, sealed, oauthCookieOptions(config));
    return google.authorizationUrl({ state, nonce, codeVerifier });
  }

  router.get('/google', async (req, res) => {
    if (!google.configured) return res.redirect(303, `${config.appUrl}/sign-in?error=google_unavailable`);
    await limiter.hit('google_ip', clientIp(req));
    // The page the visitor was opening, kept in the sealed cookie. A plain same-site path only.
    const next = safeReturnPath(req.query.next);
    return res.redirect(303, startGoogle(res, 'signin', next ? { next } : {}));
  });

  // Linking starts from an authenticated, CSRF-protected request and is bound to this session.
  router.post('/google/link', requireAuthenticatedUser(), async (req, res) => {
    if (!google.configured) throw googleUnavailable();
    await limiter.hit('google_ip', clientIp(req));
    sendSuccess(res, { authorizationUrl: startGoogle(res, 'link', { userId: req.auth.userId, sessionId: req.auth.sessionId }) });
  });

  router.delete('/google/link', requireAuthenticatedUser(), async (req, res) => {
    sendSuccess(res, { user: await auth.unlinkGoogle(req.auth.userId) });
  });

  router.get('/google/callback', async (req, res) => {
    const flow = unseal(config.sessionSecret, 'oauth', req.cookies[names.oauth]);
    res.clearCookie(names.oauth, { ...oauthCookieOptions(config), maxAge: undefined });
    const back = (path, error) => res.redirect(303, `${config.appUrl}${path}${error ? `?error=${error}` : ''}`);
    const failPath = flow?.intent === 'link' ? '/settings' : '/sign-in';

    if (!google.configured) return back('/sign-in', 'google_unavailable');
    if (!flow || typeof flow.exp !== 'number' || flow.exp < Date.now()) return back(failPath, 'oauth_state');
    if (typeof req.query.state !== 'string' || !safeEqual(req.query.state, flow.state)) return back(failPath, 'oauth_state');
    if (req.query.error) return back(failPath, 'google_cancelled');
    if (typeof req.query.code !== 'string' || req.query.code.length > 2048) return back(failPath, 'google_failed');

    try {
      const idToken = await google.exchangeCode(req.query.code, flow.codeVerifier);
      const identity = await google.verifyIdToken(idToken, flow.nonce);
      if (flow.intent === 'link') {
        if (!req.auth || req.auth.userId !== flow.userId || req.auth.sessionId !== flow.sessionId) return back('/settings', 'link_session');
        await auth.linkGoogle(req.auth.userId, identity);
        return res.redirect(303, `${config.appUrl}/settings?linked=google`);
      }
      const { session } = await auth.googleSignIn(identity, { replacing: req.sessionToken });
      setSession(res, session);
      return res.redirect(303, `${config.appUrl}${safeReturnPath(flow.next) ?? '/'}`);
    } catch (err) {
      if (err instanceof GoogleAuthError) {
        logger?.warn({ module: 'auth', event: 'google_rejected', reason: err.reason, googleError: err.detail }, 'Google authentication rejected');
        return back(failPath, ['account_exists', 'identity_in_use', 'already_linked', 'google_unreachable'].includes(err.reason) ? err.reason : 'google_failed');
      }
      throw err;
    }
  });

  return router;
}
