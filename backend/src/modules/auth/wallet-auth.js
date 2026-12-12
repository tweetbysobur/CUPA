// Wallet sign-in (12 December 2026). A person proves control of a Solana or EVM wallet by signing a
// plain-text message, and CUPA opens the account that wallet belongs to, or creates one. The same
// proof adds a wallet to a signed-in account as a further sign-in method.
//
// Rules:
// - One wallet opens one account. A wallet already used for sign-in is never added to another
//   account, and never creates a second one.
// - Google and wallet accounts stay separate: a wallet sign-in never joins a Google account by
//   itself. Its owner links them from Settings while signed in.
// - An account always keeps a way to sign in: the last method cannot be removed.
// - The message authorises nothing on-chain. No signature is stored.
import { randomBytes } from 'node:crypto';
import { recoverSigner } from '../protection/ownership.js';
import { verifySolanaSignature } from '../protection/solana.js';
import { AddressError, normaliseAddress, toEip55 } from '../wallets/address.js';
import { AuthenticationRequiredError, ConflictError, NotFoundError, ValidationError } from '../../utils/errors.js';

export const WALLET_CHALLENGE_TTL_MS = 10 * 60 * 1000;
export const ECOSYSTEMS = ['solana', 'evm'];
const ECOSYSTEM_NAMES = { solana: 'Solana', evm: 'EVM' };

// The active sign-in wallets of a user, for "verified" checks and the account DTO.
export const ACTIVE_WALLETS = { where: { unlinkedAt: null }, select: { ecosystem: true, address: true, linkedAt: true }, orderBy: { linkedAt: 'asc' } };

/** A Google-verified email or a signed-in wallet both prove the account belongs to a real owner. */
export function isVerifiedAccount(user) {
  return Boolean(user?.emailVerifiedAt) || (user?.walletIdentities?.length ?? 0) > 0;
}

export const displayAddress = (ecosystem, address) => (ecosystem === 'evm' ? toEip55(address) : address);
const short = (address) => `${address.slice(0, 4)}…${address.slice(-4)}`;

/** The name a wallet account starts with. The owner can change it later. */
export function walletAccountName(ecosystem, address) {
  return `${ECOSYSTEM_NAMES[ecosystem]} wallet ${short(displayAddress(ecosystem, address))}`;
}

export function walletSignInMessage({ appUrl, intent, ecosystem, address, nonce, issuedAt, expiresAt }) {
  const host = new URL(appUrl).host;
  return [
    intent === 'link'
      ? `${host} asks you to add this wallet as a way to sign in to your CUPA account.`
      : `${host} asks you to sign in to CUPA with this wallet.`,
    '',
    `Wallet: ${displayAddress(ecosystem, address)}`,
    `Nonce: ${nonce}`,
    `Issued: ${issuedAt}`,
    `Expires: ${expiresAt}`,
    '',
    'Signing this message does not send a transaction, grant an approval or cost a fee.',
  ].join('\n');
}

function signatureMatches(challenge, signature) {
  if (challenge.ecosystem === 'solana') return verifySolanaSignature(challenge.message, signature, challenge.address);
  return recoverSigner(challenge.message, signature) === challenge.address;
}

function invalidSignature() {
  return new ValidationError('The signature is not a valid signature of this message by this wallet.', [{ field: 'signature', code: 'INVALID_SIGNATURE' }]);
}

export function createWalletAuth({ prisma, config, sessions, logger, audit, now, userDto }) {
  const log = (fields, msg) => logger?.info({ module: 'auth', ...fields }, msg);

  // Finds the challenge, checks it, checks the signature, then claims it. Of two concurrent
  // requests with the same challenge, one wins.
  async function consume(challengeId, signature, intent, userId = null) {
    const c = await prisma.walletSignInChallenge.findUnique({ where: { id: challengeId } });
    if (!c || c.intent !== intent || c.userId !== userId) throw new NotFoundError('Sign-in request not found. Start again.');
    if (c.usedAt) throw new ConflictError('This sign-in request was already used. Start again.', 'CHALLENGE_USED');
    if (c.expiresAt <= now()) throw new ConflictError('This sign-in request expired. Start again.', 'CHALLENGE_EXPIRED');
    if (!signatureMatches(c, signature)) {
      log({ event: 'wallet_signature_rejected', ecosystem: c.ecosystem }, 'wallet signature rejected');
      throw invalidSignature();
    }
    const claimed = await prisma.walletSignInChallenge.updateMany({ where: { id: c.id, usedAt: null }, data: { usedAt: now() } });
    if (claimed.count !== 1) throw new ConflictError('This sign-in request was already used. Start again.', 'CHALLENGE_USED');
    return c;
  }

  async function activeIdentity(ecosystem, address) {
    return prisma.walletIdentity.findFirst({ where: { ecosystem, address, unlinkedAt: null }, include: { user: true } });
  }

  return {
    async challenge({ intent, ecosystem, address: input }, auth = null) {
      if (intent === 'link' && !auth?.userId) throw new AuthenticationRequiredError();
      let address;
      try {
        ({ address } = normaliseAddress(ecosystem, input));
      } catch (err) {
        if (err instanceof AddressError) throw new ValidationError(err.message, [{ field: 'address', code: err.code }]);
        throw err;
      }
      const issued = now();
      const expires = new Date(issued.getTime() + WALLET_CHALLENGE_TTL_MS);
      const message = walletSignInMessage({ appUrl: config.appUrl, intent, ecosystem, address, nonce: randomBytes(16).toString('hex'), issuedAt: issued.toISOString(), expiresAt: expires.toISOString() });
      const c = await prisma.walletSignInChallenge.create({
        data: { intent, ecosystem, address, userId: intent === 'link' ? auth.userId : null, message, createdAt: issued, expiresAt: expires },
      });
      return { challengeId: c.id, message, expiresAt: expires.toISOString() };
    },

    // Opens the wallet's account, or creates one when the wallet has none.
    async signIn({ challengeId, signature }, { replacing } = {}) {
      const c = await consume(challengeId, signature, 'sign_in');
      let identity = await activeIdentity(c.ecosystem, c.address);
      let created = false;
      if (!identity) {
        try {
          await prisma.$transaction(async (tx) => {
            const user = await tx.user.create({ data: { name: walletAccountName(c.ecosystem, c.address), email: null } });
            await tx.walletIdentity.create({ data: { userId: user.id, ecosystem: c.ecosystem, address: c.address } });
          });
          created = true;
        } catch (err) {
          // The same wallet finished signing up at the same moment in another request: use that account.
          if (err?.code !== 'P2002') throw err;
        }
        identity = await activeIdentity(c.ecosystem, c.address);
      }
      if (!identity || identity.user.status !== 'active' || identity.user.deletedAt) {
        const err = new AuthenticationRequiredError('This account cannot sign in.');
        err.code = 'ACCOUNT_DISABLED';
        throw err;
      }
      const method = `wallet_${c.ecosystem}`;
      if (created) {
        log({ event: 'user_registered_wallet', userId: identity.userId, ecosystem: c.ecosystem }, 'user registered with a wallet');
        await audit.record({ action: 'auth.registered', subjectUserId: identity.userId, detail: { method } });
      }
      await audit.record({ action: 'auth.sign_in', subjectUserId: identity.userId, detail: { method } });
      return { session: await sessions.create(identity.userId, { replacing }), user: await userDto(identity.userId), created };
    },

    // Adds the wallet to the signed-in account as a sign-in method.
    async link(userId, { challengeId, signature }) {
      const c = await consume(challengeId, signature, 'link', userId);
      const taken = await activeIdentity(c.ecosystem, c.address);
      if (taken) {
        throw taken.userId === userId
          ? new ConflictError('This wallet is already linked to your account.', 'ALREADY_LINKED')
          : new ConflictError('This wallet already signs in to another CUPA account. Unlink it there first.', 'WALLET_IN_USE');
      }
      const own = await prisma.walletIdentity.findFirst({ where: { userId, ecosystem: c.ecosystem, unlinkedAt: null } });
      if (own) throw new ConflictError(`Your account already has a ${ECOSYSTEM_NAMES[c.ecosystem]} sign-in wallet. Unlink it first.`, 'ECOSYSTEM_LINKED');
      try {
        await prisma.walletIdentity.create({ data: { userId, ecosystem: c.ecosystem, address: c.address } });
      } catch (err) {
        if (err?.code === 'P2002') throw new ConflictError('This wallet was linked by another request. Reload to see it.', 'WALLET_IN_USE');
        throw err;
      }
      log({ event: 'wallet_linked', userId, ecosystem: c.ecosystem }, 'sign-in wallet linked');
      await audit.record({ action: 'auth.wallet_linked', subjectUserId: userId, detail: { ecosystem: c.ecosystem } });
      return userDto(userId);
    },

    // Refused when it would leave the account with no way to sign in.
    async unlink(userId, ecosystem) {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        include: { password: { select: { userId: true } }, oauthIdentities: { where: { unlinkedAt: null }, select: { id: true } }, walletIdentities: ACTIVE_WALLETS },
      });
      const target = user.walletIdentities.find((w) => w.ecosystem === ecosystem);
      if (!target) throw new ConflictError('No sign-in wallet of this kind is linked.', 'NOT_LINKED');
      const others = Boolean(user.password) + user.oauthIdentities.length + (user.walletIdentities.length - 1);
      if (others === 0) throw new ConflictError('Link Google or another wallet before you unlink this one, or you will not be able to sign in.', 'LAST_SIGN_IN_METHOD');
      await prisma.walletIdentity.updateMany({ where: { userId, ecosystem, unlinkedAt: null }, data: { unlinkedAt: now() } });
      log({ event: 'wallet_unlinked', userId, ecosystem }, 'sign-in wallet unlinked');
      await audit.record({ action: 'auth.wallet_unlinked', subjectUserId: userId, detail: { ecosystem } });
      return userDto(userId);
    },
  };
}
