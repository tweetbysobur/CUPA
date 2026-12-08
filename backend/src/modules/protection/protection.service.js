// Approval Guardian and protective actions (Phase 8; SECURITY_MODEL.md 9; DATABASE_SCHEMA.md 11).
//
// CUPA prepares an unsigned approve(spender, 0) and shows what it does. The owner
// approves it by signing and sending it in their own wallet. CUPA never signs,
// never submits and never holds a key. The browser reports the transaction hash,
// and only the worker records the verification outcome.
//
// Every status change runs in a transaction that sets cupa.actor locally, so the
// database writes the lifecycle event (section 11.2). The database also enforces
// the lifecycle, eligibility, immutability and the intent hashes.
import { createHash, randomBytes } from 'node:crypto';
import { AuthenticationRequiredError, ConflictError, NotFoundError, ServiceUnavailableError, ValidationError } from '../../utils/errors.js';
import { canonicalIntent, revokeCalldata } from './intent.js';
import { challengeMessage, CHALLENGE_TTL_MS, recoverSigner } from './ownership.js';
import { enqueueVerification } from './jobs.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ADDR_RE = /^0x[0-9a-f]{40}$/;
const TX_HASH_RE = /^0x[0-9a-fA-F]{64}$/;
const IDEMPOTENCY_RE = /^[A-Za-z0-9_-]{16,100}$/;
// At or above 2^255 is treated as an unlimited approval (the common max-uint pattern).
const UNLIMITED = 2n ** 255n;
const OPEN = ['prepared', 'presented', 'submitted_by_owner', 'verification_pending'];
const iso = (d) => d?.toISOString() ?? null;

function requireUser(auth) {
  if (!auth?.userId) throw new AuthenticationRequiredError();
  return auth.userId;
}
const id = (v, field) => {
  if (!UUID_RE.test(v ?? '')) throw new ValidationError(`The ${field} is invalid.`, [{ field, code: 'INVALID_ID' }]);
  return v.toLowerCase();
};
const sha256 = (s) => createHash('sha256').update(s, 'utf8').digest('hex');

// Keys sorted at every level, so the payload hash does not depend on insertion order.
function stableJson(v) {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stableJson(v[k])}`).join(',')}}`;
  return JSON.stringify(v);
}

/** Runs fn inside a transaction with cupa.actor (and optional detail) set for that transaction only. */
export async function withActor(prisma, actor, detail, fn) {
  return prisma.$transaction(async (tx) => {
    const [cur] = await tx.$queryRaw`SELECT coalesce(current_setting('cupa.actor', true), '') AS a, coalesce(current_setting('cupa.event_detail', true), '') AS d`;
    if (cur.a !== '' || cur.d !== '') throw new Error('cupa.actor or cupa.event_detail was already set on this connection');
    await tx.$queryRaw`SELECT set_config('cupa.actor', ${actor}, true)`;
    if (detail) await tx.$queryRaw`SELECT set_config('cupa.event_detail', ${JSON.stringify(detail)}, true)`;
    return fn(tx);
  });
}

export function approvalState(rawAllowance) {
  if (rawAllowance === null || rawAllowance === undefined) return { state: 'unknown', amountRaw: null, isUnlimited: false };
  const n = BigInt(rawAllowance);
  return { state: n > 0n ? 'active' : 'revoked', amountRaw: n.toString(), isUnlimited: n >= UNLIMITED };
}

function actionDto(a, extra = {}) {
  return {
    id: a.id,
    approvalId: a.approvalId,
    walletNetworkId: a.walletNetworkId,
    actionType: a.actionType,
    status: a.status,
    preview: a.preview,
    txHash: a.txHash,
    preparedAt: iso(a.preparedAt),
    statusChangedAt: iso(a.statusChangedAt),
    verifiedAt: iso(a.verifiedAt),
    preparedIntent: a.preparedIntent,
    submittedPayload: a.submittedPayload,
    payloadMismatch: a.payloadMismatch,
    onchainStatus: a.onchainStatus,
    verificationNote: a.submittedTxDetails?.reason ?? null,
    ...extra,
  };
}

function approvalDto(a, openAction = null) {
  return {
    id: a.id,
    networkId: a.networkId,
    token: { address: a.tokenAddress, symbol: a.tokenSymbol },
    spender: { address: a.spender, name: a.spenderName },
    amountRaw: a.amountRaw === null ? null : a.amountRaw.toFixed(0),
    isUnlimited: a.isUnlimited,
    state: a.state,
    coverage: a.coverage,
    source: a.source,
    blockRef: a.blockRef,
    retrievedAt: iso(a.retrievedAt),
    openAction: openAction && { id: openAction.id, status: openAction.status },
  };
}

export function createProtectionService({ prisma, retrieval, queue = null, appUrl, now = () => new Date() }) {
  async function ownedWallet(userId, walletId) {
    const wallet = await prisma.wallet.findFirst({
      where: { id: walletId, userId, removedAt: null },
      include: {
        connections: { where: { status: 'connected' } },
        walletNetworks: { where: { monitoringSelected: true }, include: { network: true }, orderBy: [{ createdAt: 'asc' }, { networkId: 'asc' }] },
      },
    });
    if (!wallet) throw new NotFoundError('Wallet not found.');
    return wallet;
  }

  const target = (wallet, wn) => ({
    network: { id: wn.network.id, ecosystem: wn.network.ecosystem, chainId: wn.network.chainId === null ? null : Number(wn.network.chainId) },
    address: wallet.address,
  });

  function assertConnected(wallet) {
    if (wallet.ecosystem !== 'evm') throw new ConflictError('Protective actions are available for EVM wallets only.', 'UNSUPPORTED_ECOSYSTEM');
    if (wallet.accessType !== 'connected' || wallet.connections.length === 0) {
      throw new ConflictError('Connect this wallet and prove you control it before preparing a protective action.', 'WALLET_NOT_CONNECTED');
    }
  }

  async function ownedAction(userId, actionId) {
    const a = await prisma.protectiveAction.findUnique({ where: { id: id(actionId, 'actionId') } });
    if (!a) throw new NotFoundError('Action not found.');
    const wn = await prisma.walletNetwork.findUnique({ where: { id: a.walletNetworkId }, include: { wallet: true, network: true } });
    if (!wn || wn.wallet.userId !== userId) throw new NotFoundError('Action not found.');
    return { action: a, wn };
  }

  // Reads allowances on-chain for the given pairs and stores what was read.
  async function readAndStore(wallet, wn, items) {
    if (!items.length) return { status: 'available', reason: null, stored: [] };
    const res = await retrieval.retrieve([target(wallet, wn)], 'allowance', { pairs: items.map((i) => ({ token: i.token, spender: i.spender })) });
    const r = res.networks[0];
    const byRef = new Map((r.data?.items ?? []).map((x) => [`${x.token}|${x.spender}`, x]));
    const at = r.retrievedAt ? new Date(r.retrievedAt) : now();
    const stored = [];
    for (const i of items) {
      const read = r.status === 'unavailable' ? null : byRef.get(`${i.token}|${i.spender}`);
      const s = approvalState(read?.rawAllowance ?? null);
      const data = {
        tokenSymbol: i.symbol ?? undefined,
        spenderName: i.spenderName ?? undefined,
        amountRaw: s.amountRaw,
        isUnlimited: s.isUnlimited,
        state: s.state,
        coverage: s.state === 'unknown' ? 'unavailable' : 'complete',
        source: s.state === 'unknown' ? (i.source ?? 'goplus') : r.providerId,
        blockRef: s.state === 'unknown' ? null : (r.data?.blockRef ?? null),
        retrievedAt: at,
        updatedAt: now(),
      };
      stored.push(
        await prisma.approval.upsert({
          where: { walletNetworkId_tokenAddress_spender_kind: { walletNetworkId: wn.id, tokenAddress: i.token, spender: i.spender, kind: 'allowance' } },
          create: { walletNetworkId: wn.id, networkId: wn.networkId, ecosystem: 'evm', tokenAddress: i.token, spender: i.spender, kind: 'allowance', ...data },
          update: data,
        }),
      );
    }
    return { status: r.status, reason: r.reason, stored };
  }

  async function openActionsFor(approvalIds) {
    if (!approvalIds.length) return new Map();
    const rows = await prisma.protectiveAction.findMany({ where: { approvalId: { in: approvalIds }, status: { in: OPEN } } });
    return new Map(rows.map((r) => [r.approvalId, r]));
  }

  return {
    // ---- Ownership proof (connected wallet) ----

    async ownershipChallenge(auth, walletId) {
      const userId = requireUser(auth);
      const wallet = await ownedWallet(userId, id(walletId, 'walletId'));
      if (wallet.ecosystem !== 'evm') throw new ConflictError('Only EVM wallets can be connected for now.', 'UNSUPPORTED_ECOSYSTEM');
      const issued = now();
      const expires = new Date(issued.getTime() + CHALLENGE_TTL_MS);
      const message = challengeMessage({ appUrl, address: wallet.address, nonce: randomBytes(16).toString('hex'), issuedAt: issued.toISOString(), expiresAt: expires.toISOString() });
      const c = await prisma.walletOwnershipChallenge.create({ data: { userId, walletId: wallet.id, address: wallet.address, message, expiresAt: expires, createdAt: issued } });
      return { challengeId: c.id, message, expiresAt: expires.toISOString() };
    },

    /** The owner signed the challenge in their wallet. Marks the wallet connected. Stores no signature. */
    async verifyOwnership(auth, walletId, { challengeId, signature, connector }) {
      const userId = requireUser(auth);
      const wallet = await ownedWallet(userId, id(walletId, 'walletId'));
      if (!['injected', 'walletconnect'].includes(connector)) throw new ValidationError('connector must be injected or walletconnect.', [{ field: 'connector', code: 'INVALID_CONNECTOR' }]);
      const c = await prisma.walletOwnershipChallenge.findUnique({ where: { id: id(challengeId, 'challengeId') } });
      if (!c || c.walletId !== wallet.id || c.userId !== userId) throw new NotFoundError('Challenge not found.');
      if (c.usedAt) throw new ConflictError('This challenge was already used. Ask for a new one.', 'CHALLENGE_USED');
      if (c.expiresAt <= now()) throw new ConflictError('This challenge expired. Ask for a new one.', 'CHALLENGE_EXPIRED');
      const signer = recoverSigner(c.message, signature);
      if (!signer) throw new ValidationError('The signature could not be read.', [{ field: 'signature', code: 'INVALID_SIGNATURE' }]);
      if (signer !== wallet.address) throw new ValidationError('The signature was made by a different wallet.', [{ field: 'signature', code: 'SIGNER_MISMATCH' }]);
      const at = now();
      await prisma.$transaction(async (tx) => {
        const used = await tx.walletOwnershipChallenge.updateMany({ where: { id: c.id, usedAt: null }, data: { usedAt: at } });
        if (used.count !== 1) throw new ConflictError('This challenge was already used. Ask for a new one.', 'CHALLENGE_USED');
        await tx.wallet.update({ where: { id: wallet.id }, data: { accessType: 'connected', updatedAt: at } });
        if (!(await tx.walletConnection.findFirst({ where: { walletId: wallet.id, status: 'connected' } }))) {
          await tx.walletConnection.create({ data: { walletId: wallet.id, connector, status: 'connected', connectedAt: at, updatedAt: at } });
        }
      });
      return { walletId: wallet.id, accessType: 'connected', connector, connectedAt: at.toISOString() };
    },

    // ---- Approval Guardian ----

    /** Fresh approvals per selected EVM network: GoPlus lists them, Alchemy reads each allowance on-chain. */
    async approvals(auth, walletId) {
      const wallet = await ownedWallet(requireUser(auth), id(walletId, 'walletId'));
      if (wallet.ecosystem !== 'evm') return { walletId: wallet.id, connected: false, networks: [] };
      const networks = [];
      for (const wn of wallet.walletNetworks) {
        const listed = (await retrieval.retrieve([target(wallet, wn)], 'approvals')).networks[0];
        const known = await prisma.approval.findMany({ where: { walletNetworkId: wn.id } });
        const pairs = new Map();
        for (const i of listed.data?.items ?? []) {
          pairs.set(`${i.token.address}|${i.spender.address}`, { token: i.token.address, spender: i.spender.address, symbol: i.token.symbol, spenderName: i.spender.name, source: listed.providerId });
        }
        // Keep re-reading approvals stored earlier, so a revocation is seen even after the list drops it.
        for (const k of known) if (!pairs.has(`${k.tokenAddress}|${k.spender}`)) pairs.set(`${k.tokenAddress}|${k.spender}`, { token: k.tokenAddress, spender: k.spender });
        const valid = [...pairs.values()].filter((p) => ADDR_RE.test(p.token) && ADDR_RE.test(p.spender));
        const read = await readAndStore(wallet, wn, valid);
        const open = await openActionsFor(read.stored.map((a) => a.id));
        networks.push({
          networkId: wn.networkId,
          name: wn.network.name,
          list: { status: listed.status, reason: listed.reason, providerId: listed.providerId, retrievedAt: listed.retrievedAt },
          allowanceRead: { status: read.status, reason: read.reason },
          items: read.stored.map((a) => approvalDto(a, open.get(a.id))).sort((a, b) => (a.state === b.state ? 0 : a.state === 'active' ? -1 : 1)),
        });
      }
      return { walletId: wallet.id, connected: wallet.accessType === 'connected' && wallet.connections.length > 0, networks };
    },

    /** Step 5: prepare an unsigned revocation from a fresh on-chain read. Idempotent by key. */
    async prepareRevocation(auth, { approvalId, idempotencyKey }) {
      const userId = requireUser(auth);
      if (!IDEMPOTENCY_RE.test(idempotencyKey ?? '')) throw new ValidationError('idempotencyKey must be 16 to 100 letters, digits, - or _.', [{ field: 'idempotencyKey', code: 'INVALID_IDEMPOTENCY_KEY' }]);
      const repeat = await prisma.protectiveAction.findUnique({ where: { idempotencyKey } });
      if (repeat) {
        const { action } = await ownedAction(userId, repeat.id);
        return actionDto(action, { repeated: true });
      }
      const approval = await prisma.approval.findUnique({ where: { id: id(approvalId, 'approvalId') } });
      if (!approval) throw new NotFoundError('Approval not found.');
      const wn = await prisma.walletNetwork.findUnique({ where: { id: approval.walletNetworkId }, include: { network: true } });
      const wallet = wn && (await prisma.wallet.findFirst({ where: { id: wn.walletId, userId, removedAt: null }, include: { connections: { where: { status: 'connected' } } } }));
      if (!wallet) throw new NotFoundError('Approval not found.');
      assertConnected(wallet);
      if (approval.kind !== 'allowance') throw new ConflictError('Only ERC-20 allowance revocation is supported.', 'UNSUPPORTED_ACTION');
      if (wn.network.chainId === null) throw new ConflictError('This network has no chain id, so a transaction cannot be prepared.', 'UNSUPPORTED_NETWORK');
      const open = await prisma.protectiveAction.findFirst({ where: { approvalId: approval.id, status: { in: OPEN } } });
      if (open) return actionDto(open, { repeated: true });

      // SECURITY_MODEL.md 9.3: current permission state, freshly retrieved.
      const read = await readAndStore(wallet, { ...wn, network: wn.network }, [{ token: approval.tokenAddress, spender: approval.spender }]);
      const fresh = read.stored[0];
      if (fresh.state === 'unknown') throw new ServiceUnavailableError('The allowance could not be read on-chain just now, so no revocation was prepared. Try again shortly.', { reason: read.reason });
      if (fresh.state === 'revoked') throw new ConflictError('This approval is already zero on-chain. Nothing to revoke.', 'ALREADY_REVOKED');

      const chainId = wn.network.chainId.toString();
      const data = revokeCalldata(approval.spender);
      const payload = { chainId: `0x${BigInt(chainId).toString(16)}`, from: wallet.address, to: approval.tokenAddress, value: '0x0', data };
      const preparedIntent = canonicalIntent({ chainId, data, from: wallet.address, to: approval.tokenAddress, value: '0' });
      const preview = {
        network: { id: wn.networkId, name: wn.network.name, chainId },
        target: { address: approval.tokenAddress, label: fresh.tokenSymbol ? `${fresh.tokenSymbol} token contract` : 'Token contract' },
        function: 'approve(address spender, uint256 amount)',
        parameters: { spender: approval.spender, spenderName: fresh.spenderName, amount: '0' },
        token: { address: approval.tokenAddress, symbol: fresh.tokenSymbol },
        currentAllowanceRaw: fresh.amountRaw.toFixed(0),
        currentAllowanceUnlimited: fresh.isUnlimited,
        allowanceReadAtBlock: fresh.blockRef,
        allowanceReadAt: iso(fresh.retrievedAt),
        value: '0',
        estimatedFee: null,
        expectedEffect: `Sets the allowance this wallet gave ${approval.spender} for this token to 0. The spender can no longer move this token from the wallet.`,
        warnings: [
          'You pay the network fee for this transaction. CUPA does not estimate it; your wallet shows the fee before you send.',
          'Check in your wallet that the contract, function and spender match this preview before you send.',
        ],
        limitations: [
          'This revokes one ERC-20 allowance. It does not cover NFT approvals (setApprovalForAll) or Permit2 allowances.',
          'Tokens already moved by the spender are not returned.',
          'CUPA verifies the result on-chain after you send it. Until then, the revocation is not confirmed.',
        ],
      };
      const action = await withActor(prisma, 'user', { step: 'prepared' }, (tx) =>
        tx.protectiveAction.create({
          data: { walletNetworkId: wn.id, approvalId: approval.id, actionType: 'evm_approval_revocation', status: 'prepared', payload, payloadHash: sha256(stableJson(payload)), preview, idempotencyKey, preparedIntent },
        }),
      ).catch(async (err) => {
        // A concurrent request with the same key or for the same approval won the race.
        if (err?.code === 'P2002') {
          const winner = (await prisma.protectiveAction.findUnique({ where: { idempotencyKey } })) ?? (await prisma.protectiveAction.findFirst({ where: { approvalId: approval.id, status: { in: OPEN } } }));
          if (winner) return winner;
        }
        throw err;
      });
      return actionDto(action);
    },

    /** Step 6: the owner opened the transaction in their wallet. Returns the unsigned request for the wallet. */
    async present(auth, actionId) {
      const userId = requireUser(auth);
      const { action, wn } = await ownedAction(userId, actionId);
      if (action.status === 'presented') return { ...actionDto(action), transaction: action.payload };
      if (action.status !== 'prepared') throw new ConflictError(`This action is ${action.status.replaceAll('_', ' ')} and cannot be opened in the wallet.`, 'INVALID_STATUS');
      if (wn.wallet.accessType !== 'connected') throw new ConflictError('Connect this wallet first.', 'WALLET_NOT_CONNECTED');
      const updated = await withActor(prisma, 'user', null, (tx) => tx.protectiveAction.update({ where: { id: action.id }, data: { status: 'presented', updatedAt: now() } }));
      return { ...actionDto(updated), transaction: updated.payload };
    },

    /** Step 7 done in the wallet: record the hash the wallet returned, then hand over to verification. */
    async recordSubmission(auth, actionId, { txHash }) {
      const userId = requireUser(auth);
      if (!TX_HASH_RE.test(txHash ?? '')) throw new ValidationError('txHash must be a 32-byte hex transaction hash.', [{ field: 'txHash', code: 'INVALID_TX_HASH' }]);
      const { action } = await ownedAction(userId, actionId);
      const hash = txHash.toLowerCase();
      if (action.txHash === hash) return actionDto(action);
      if (action.status !== 'presented') throw new ConflictError(`This action is ${action.status.replaceAll('_', ' ')}; a transaction can no longer be recorded.`, 'INVALID_STATUS');
      const updated = await withActor(prisma, 'user', { txHash: hash }, async (tx) => {
        await tx.protectiveAction.update({ where: { id: action.id }, data: { status: 'submitted_by_owner', txHash: hash, updatedAt: now() } });
        return tx.protectiveAction.update({ where: { id: action.id }, data: { status: 'verification_pending', updatedAt: now() } });
      });
      if (queue) await enqueueVerification(queue, action.id);
      return actionDto(updated);
    },

    /** The owner declined in their wallet. */
    async reject(auth, actionId) {
      const { action } = await ownedAction(requireUser(auth), actionId);
      if (action.status !== 'presented') throw new ConflictError('Only an action opened in the wallet can be marked as rejected.', 'INVALID_STATUS');
      return actionDto(await withActor(prisma, 'user', null, (tx) => tx.protectiveAction.update({ where: { id: action.id }, data: { status: 'rejected', updatedAt: now() } })));
    },

    async cancel(auth, actionId) {
      const { action } = await ownedAction(requireUser(auth), actionId);
      if (!['prepared', 'presented'].includes(action.status)) throw new ConflictError('Only an unsent action can be cancelled.', 'INVALID_STATUS');
      return actionDto(await withActor(prisma, 'user', null, (tx) => tx.protectiveAction.update({ where: { id: action.id }, data: { status: 'cancelled', updatedAt: now() } })));
    },

    async action(auth, actionId) {
      const { action, wn } = await ownedAction(requireUser(auth), actionId);
      // A verification that lost its job (for example a failed enqueue) is queued again.
      if (action.status === 'verification_pending' && queue) await enqueueVerification(queue, action.id);
      const events = await prisma.protectiveActionEvent.findMany({ where: { protectiveActionId: action.id }, orderBy: { occurredAt: 'asc' } });
      return {
        ...actionDto(action, { walletId: wn.walletId, walletAddress: wn.wallet.address, networkName: wn.network.name }),
        events: events.map((e) => ({ from: e.fromStatus, to: e.toStatus, actor: e.actor, at: iso(e.occurredAt), detail: e.detail })),
      };
    },

    /** Action history across the user's wallets, newest first. */
    async history(auth) {
      const userId = requireUser(auth);
      const wns = await prisma.walletNetwork.findMany({ where: { wallet: { userId } }, include: { wallet: true, network: true } });
      if (!wns.length) return { items: [] };
      const byId = new Map(wns.map((w) => [w.id, w]));
      const rows = await prisma.protectiveAction.findMany({ where: { walletNetworkId: { in: [...byId.keys()] } }, orderBy: { createdAt: 'desc' }, take: 100 });
      return {
        items: rows.map((a) => {
          const wn = byId.get(a.walletNetworkId);
          return actionDto(a, { walletId: wn.walletId, walletLabel: wn.wallet.label, walletAddress: wn.wallet.address, networkName: wn.network.name });
        }),
      };
    },
  };
}
