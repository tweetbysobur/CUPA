// Accounts and authentication (D-9, D-17). Routes handle cookies; this service
// handles identity. It never returns password hashes, token hashes or tokens
// other than the ones it must hand to the browser (the session cookie value).
import { noopAudit } from '../audit/audit.js';
import { AuthenticationRequiredError, ConflictError, ForbiddenError, ServiceUnavailableError, ValidationError } from '../../utils/errors.js';
import { randomToken, sha256Hex } from './crypto.js';
import { EmailUnavailableError, templates } from './email.js';
import { GoogleAuthError } from './google.js';
import { hashPassword, verifyPassword } from './passwords.js';
import { ACTIVE_WALLETS, createWalletAuth, displayAddress, isVerifiedAccount } from './wallet-auth.js';

const VERIFICATION_TTL_MS = 24 * 3600 * 1000;
const RESET_TTL_MS = 30 * 60 * 1000;

export class InvalidTokenError extends ValidationError {
  constructor() {
    super('This link is invalid or has expired. Request a new one.');
    this.code = 'INVALID_OR_EXPIRED_TOKEN';
  }
}

// email is null for an account opened with a wallet. verified is what unlocks CUPA's features:
// a verified email or a signed-in wallet.
export function toUserDto(user, { hasPassword, google, wallets = [] }) {
  return {
    id: user.id,
    name: user.name,
    email: user.email ?? null,
    emailVerified: Boolean(user.emailVerifiedAt),
    verified: isVerifiedAccount({ emailVerifiedAt: user.emailVerifiedAt, walletIdentities: wallets }),
    hasPassword,
    google: google ? { linked: true, email: google.email } : { linked: false, email: null },
    wallets: wallets.map((w) => ({ ecosystem: w.ecosystem, address: displayAddress(w.ecosystem, w.address), linkedAt: w.linkedAt.toISOString() })),
    createdAt: user.createdAt.toISOString(),
  };
}

export function createAuthService({ prisma, config, sessions, email, google, logger, audit = noopAudit, now = () => new Date() }) {
  const log = (fields, msg) => logger?.info({ module: 'auth', ...fields }, msg);

  async function issueToken(client, userId, purpose, ttlMs) {
    const token = randomToken(32);
    const at = now();
    // A new link supersedes older unused ones of the same purpose.
    await client.authToken.updateMany({ where: { userId, purpose, usedAt: null }, data: { usedAt: at } });
    await client.authToken.create({ data: { userId, purpose, tokenHash: sha256Hex(token), createdAt: at, expiresAt: new Date(at.getTime() + ttlMs) } });
    return token;
  }

  // Single use is enforced by a conditional update: of two concurrent requests, one wins.
  async function consumeToken(client, token, purpose) {
    if (typeof token !== 'string' || token.length !== 43) throw new InvalidTokenError();
    const at = now();
    const row = await client.authToken.findUnique({ where: { tokenHash: sha256Hex(token) } });
    if (!row || row.purpose !== purpose || row.usedAt || row.expiresAt <= at) throw new InvalidTokenError();
    const claimed = await client.authToken.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: at } });
    if (claimed.count !== 1) throw new InvalidTokenError();
    return row.userId;
  }

  // Returns the delivery state. Depends only on configuration, never on whether
  // the account exists, so responses cannot be used to discover accounts.
  async function deliver(to, message) {
    if (!email.configured) return 'unavailable';
    try {
      await email.send({ to, from: config.email.from, ...message });
    } catch (err) {
      logger?.error({ module: 'auth', errorCategory: 'dependency', err: err instanceof EmailUnavailableError ? undefined : { name: err?.name } }, 'email delivery failed');
    }
    return 'accepted';
  }

  async function userDto(userId) {
    const user = await prisma.user.findUnique({ where: { id: userId }, include: { password: { select: { userId: true } }, oauthIdentities: { where: { unlinkedAt: null } }, walletIdentities: ACTIVE_WALLETS } });
    return toUserDto(user, { hasPassword: Boolean(user.password), google: user.oauthIdentities.find((i) => i.provider === 'google'), wallets: user.walletIdentities });
  }

  const wallet = createWalletAuth({ prisma, config, sessions, logger, audit, now, userDto });

  return {
    userDto,
    wallet,
    emailConfigured: Boolean(email.configured),

    async register({ name, email: address, password }) {
      // Without email delivery a password account could never be verified, so it could never sign in.
      // Refuse before any lookup, so the answer is the same for every address.
      if (!email.configured) {
        const err = new ServiceUnavailableError('Password sign-up needs email verification, which is not available yet. Continue with Google instead.');
        err.code = 'PASSWORD_SIGNUP_UNAVAILABLE';
        throw err;
      }
      const existing = await prisma.user.findUnique({ where: { email: address } });
      if (existing) {
        log({ event: 'register_existing_email' }, 'registration for an existing email');
        return { emailDelivery: await deliver(address, templates.accountExists(config.appUrl)) };
      }
      const passwordHash = await hashPassword(password);
      let token;
      let createdId;
      try {
        token = await prisma.$transaction(async (tx) => {
          const user = await tx.user.create({ data: { name, email: address } });
          createdId = user.id;
          await tx.userPassword.create({ data: { userId: user.id, passwordHash } });
          return issueToken(tx, user.id, 'email_verification', VERIFICATION_TTL_MS);
        });
      } catch (err) {
        // A concurrent registration for the same email: same answer as above.
        if (err?.code === 'P2002') return { emailDelivery: await deliver(address, templates.accountExists(config.appUrl)) };
        throw err;
      }
      log({ event: 'user_registered' }, 'user registered');
      await audit.record({ action: 'auth.registered', subjectUserId: createdId, detail: { method: 'password' } });
      return { emailDelivery: await deliver(address, templates.verification(config.appUrl, token)) };
    },

    async login({ email: address, password }, { replacing } = {}) {
      const user = await prisma.user.findUnique({ where: { email: address }, include: { password: true } });
      const ok = await verifyPassword(user?.password?.passwordHash, password);
      if (!user || !ok || user.status !== 'active') {
        if (user) await audit.record({ action: 'auth.sign_in_failed', subjectUserId: user.id, outcome: 'failure', detail: { method: 'password', reason: ok ? 'account_inactive' : 'invalid_credentials' } });
        const err = new AuthenticationRequiredError('The email or password is incorrect.');
        err.code = 'INVALID_CREDENTIALS';
        throw err;
      }
      if (!user.emailVerifiedAt) {
        await audit.record({ action: 'auth.sign_in_failed', subjectUserId: user.id, outcome: 'refused', detail: { method: 'password', reason: 'email_not_verified' } });
        const err = new ForbiddenError(email.configured
          ? 'Verify your email address before signing in.'
          : 'This email is not verified, and email verification is not available yet. Continue with Google using the same email to open this account.');
        err.code = 'EMAIL_NOT_VERIFIED';
        throw err;
      }
      const session = await sessions.create(user.id, { replacing });
      log({ event: 'login', userId: user.id }, 'signed in with password');
      await audit.record({ action: 'auth.sign_in', subjectUserId: user.id, detail: { method: 'password' } });
      return { session, user: await userDto(user.id) };
    },

    async verifyEmail(token) {
      let verifiedId;
      await prisma.$transaction(async (tx) => {
        const userId = await consumeToken(tx, token, 'email_verification');
        verifiedId = userId;
        await tx.user.updateMany({ where: { id: userId, emailVerifiedAt: null }, data: { emailVerifiedAt: now(), updatedAt: now() } });
      });
      await audit.record({ action: 'auth.email_verified', subjectUserId: verifiedId });
      return { verified: true };
    },

    async resendVerification(address) {
      const user = await prisma.user.findUnique({ where: { email: address } });
      if (!user || user.emailVerifiedAt || user.status !== 'active') return { emailDelivery: email.configured ? 'accepted' : 'unavailable' };
      const token = await issueToken(prisma, user.id, 'email_verification', VERIFICATION_TTL_MS);
      return { emailDelivery: await deliver(address, templates.verification(config.appUrl, token)) };
    },

    async forgotPassword(address) {
      const user = await prisma.user.findUnique({ where: { email: address } });
      if (!user || user.status !== 'active') return { emailDelivery: email.configured ? 'accepted' : 'unavailable' };
      const token = await issueToken(prisma, user.id, 'password_reset', RESET_TTL_MS);
      await audit.record({ action: 'auth.password_reset_requested', subjectUserId: user.id });
      return { emailDelivery: await deliver(address, templates.passwordReset(config.appUrl, token)) };
    },

    // Proves control of the email address, so it also verifies it. Every session
    // is revoked; the user signs in again with the new password.
    async resetPassword(token, password) {
      const passwordHash = await hashPassword(password);
      let resetId;
      await prisma.$transaction(async (tx) => {
        const userId = await consumeToken(tx, token, 'password_reset');
        resetId = userId;
        const at = now();
        await tx.userPassword.upsert({ where: { userId }, create: { userId, passwordHash }, update: { passwordHash, updatedAt: at } });
        await tx.user.updateMany({ where: { id: userId, emailVerifiedAt: null }, data: { emailVerifiedAt: at, updatedAt: at } });
        await tx.authToken.updateMany({ where: { userId, purpose: 'password_reset', usedAt: null }, data: { usedAt: at } });
        await sessions.revokeAll(userId, tx);
        log({ event: 'password_reset', userId }, 'password reset; sessions revoked');
      });
      await audit.record({ action: 'auth.password_reset', subjectUserId: resetId });
      return { reset: true };
    },

    // Google sign-in or sign-up. Never merges: an email that already has an
    // account is refused, and the owner links Google from settings after signing in.
    async googleSignIn(identity, { replacing } = {}) {
      const linked = await prisma.oAuthIdentity.findFirst({ where: { provider: 'google', subject: identity.subject, unlinkedAt: null }, include: { user: true } });
      if (linked) {
        if (linked.user.status !== 'active') throw new GoogleAuthError('account_disabled');
        if (linked.email !== identity.email) await prisma.oAuthIdentity.update({ where: { id: linked.id }, data: { email: identity.email } });
        await audit.record({ action: 'auth.sign_in', subjectUserId: linked.userId, detail: { method: 'google' } });
        return { session: await sessions.create(linked.userId, { replacing }), created: false };
      }
      const existing = await prisma.user.findUnique({ where: { email: identity.email }, include: { password: true } });
      if (existing) {
        // A verified or disabled account is never merged: its owner links Google from settings.
        if (existing.emailVerifiedAt || existing.status !== 'active') throw new GoogleAuthError('account_exists');
        // An unverified password account proved nothing about the address, and with email delivery off it can
        // never be verified. Google has now proved the address, so its owner claims the account. The old password
        // is replaced with a random one nobody knows and every session ends, so whoever registered the address
        // first (possibly not its owner) keeps no way in.
        const at = now();
        try {
          await prisma.$transaction(async (tx) => {
            if (existing.password) await tx.userPassword.update({ where: { userId: existing.id }, data: { passwordHash: await hashPassword(randomToken()), updatedAt: at } });
            await sessions.revokeAll(existing.id, tx);
            const claimed = await tx.user.updateMany({ where: { id: existing.id, emailVerifiedAt: null }, data: { emailVerifiedAt: at, updatedAt: at } });
            if (claimed.count !== 1) throw new GoogleAuthError('account_exists');
            await tx.oAuthIdentity.create({ data: { userId: existing.id, provider: 'google', subject: identity.subject, email: identity.email } });
          });
        } catch (err) {
          if (err?.code === 'P2002') throw new GoogleAuthError('account_exists');
          throw err;
        }
        log({ event: 'user_claimed_google', userId: existing.id }, 'unverified account claimed with Google');
        await audit.record({ action: 'auth.sign_in', subjectUserId: existing.id, detail: { method: 'google' } });
        return { session: await sessions.create(existing.id, { replacing }), created: false };
      }
      let userId;
      try {
        userId = await prisma.$transaction(async (tx) => {
          const user = await tx.user.create({
            data: { name: identity.name || identity.email.split('@')[0].slice(0, 100), email: identity.email, emailVerifiedAt: now() },
          });
          await tx.oAuthIdentity.create({ data: { userId: user.id, provider: 'google', subject: identity.subject, email: identity.email } });
          return user.id;
        });
      } catch (err) {
        if (err?.code === 'P2002') throw new GoogleAuthError('account_exists');
        throw err;
      }
      log({ event: 'user_registered_google', userId }, 'user registered with Google');
      await audit.record({ action: 'auth.registered', subjectUserId: userId, detail: { method: 'google' } });
      return { session: await sessions.create(userId, { replacing }), created: true };
    },

    async linkGoogle(userId, identity) {
      const taken = await prisma.oAuthIdentity.findFirst({ where: { provider: 'google', subject: identity.subject, unlinkedAt: null } });
      if (taken) throw new GoogleAuthError(taken.userId === userId ? 'already_linked' : 'identity_in_use');
      try {
        await prisma.oAuthIdentity.create({ data: { userId, provider: 'google', subject: identity.subject, email: identity.email } });
      } catch (err) {
        if (err?.code === 'P2002') throw new GoogleAuthError('already_linked');
        throw err;
      }
      log({ event: 'google_linked', userId }, 'Google linked');
      await audit.record({ action: 'auth.google_linked', subjectUserId: userId });
    },

    // Unlinking is refused when it would leave the account with no way to sign in.
    async unlinkGoogle(userId) {
      const user = await prisma.user.findUnique({ where: { id: userId }, include: { password: { select: { userId: true } }, walletIdentities: ACTIVE_WALLETS } });
      if (!user.password && user.walletIdentities.length === 0) throw new ConflictError('Link a wallet before unlinking Google, or you will not be able to sign in.', 'PASSWORD_REQUIRED');
      const done = await prisma.oAuthIdentity.updateMany({ where: { userId, provider: 'google', unlinkedAt: null }, data: { unlinkedAt: now() } });
      if (done.count === 0) throw new ConflictError('Google is not linked to this account.', 'NOT_LINKED');
      log({ event: 'google_unlinked', userId }, 'Google unlinked');
      await audit.record({ action: 'auth.google_unlinked', subjectUserId: userId });
      return userDto(userId);
    },
  };
}
