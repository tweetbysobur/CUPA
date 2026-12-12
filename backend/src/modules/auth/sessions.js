// Server-side sessions (D-9). The browser holds a random 256-bit token in an
// HttpOnly cookie; the database holds only its SHA-256. CSRF tokens are an HMAC
// of the session token, so they change whenever the session rotates.
import { hmacHex, randomToken, sha256Hex } from './crypto.js';
import { ACTIVE_WALLETS } from './wallet-auth.js';

const LAST_SEEN_INTERVAL_MS = 15 * 60 * 1000;

export function createSessionStore({ prisma, config, now = () => new Date() }) {
  const ttlMs = config.sessionTtlHours * 3600 * 1000;
  const csrfFor = (token) => hmacHex(config.sessionSecret, `csrf:${token}`);

  return {
    ttlMs,
    csrfFor,

    // Rotation: the caller passes the token it arrived with; that session is revoked.
    async create(userId, { replacing } = {}) {
      const token = randomToken(32);
      const at = now();
      if (replacing) {
        await prisma.userSession.updateMany({ where: { tokenHash: sha256Hex(replacing), revokedAt: null }, data: { revokedAt: at } });
      }
      await prisma.userSession.create({ data: { userId, tokenHash: sha256Hex(token), createdAt: at, lastSeenAt: at, expiresAt: new Date(at.getTime() + ttlMs) } });
      return { token, csrfToken: csrfFor(token) };
    },

    async resolve(token) {
      if (!token || token.length !== 43) return null;
      const at = now();
      const session = await prisma.userSession.findUnique({ where: { tokenHash: sha256Hex(token) }, include: { user: { include: { walletIdentities: ACTIVE_WALLETS } } } });
      if (!session || session.revokedAt || session.expiresAt <= at || session.user.status !== 'active') return null;
      if (at - session.lastSeenAt > LAST_SEEN_INTERVAL_MS) {
        await prisma.userSession.update({ where: { id: session.id }, data: { lastSeenAt: at } }).catch(() => {});
      }
      return { sessionId: session.id, user: session.user, csrfToken: csrfFor(token) };
    },

    async revoke(token) {
      if (!token) return;
      await prisma.userSession.updateMany({ where: { tokenHash: sha256Hex(token), revokedAt: null }, data: { revokedAt: now() } });
    },

    async revokeAll(userId, client = prisma) {
      await client.userSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: now() } });
    },
  };
}
