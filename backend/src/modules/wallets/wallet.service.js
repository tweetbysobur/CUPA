// Wallet Intelligence service (PRD 7.1, FR-001 to FR-004; DATABASE_SCHEMA.md 5 and 6).
//
// Ownership: every method takes the authenticated identity resolved by the
// auth middleware and filters by it on the server. A wallet that belongs to
// another user is reported as not found, so ids cannot be probed.
// Database constraints are the first boundary; these checks are the second.
import { noopAudit } from '../audit/audit.js';
import { AuthenticationRequiredError, ConflictError, DecisionPendingError, NotFoundError, ValidationError } from '../../utils/errors.js';
import { AddressError, detectEcosystem, normaliseAddress } from './address.js';
import { toWalletDto } from './wallet.dto.js';
import { encodeHistoryCursor } from './wallet.validation.js';
import { ACTIVE_WALLETS, isVerifiedAccount } from '../auth/wallet-auth.js';

// The order every network list follows: Solana first, then the EVM chains as the app shows them.
const NETWORK_ORDER = ['solana-mainnet', 'ethereum', 'base', 'arbitrum', 'bnb-smart-chain', 'polygon', 'monad'];
const MONITORING_OFF_REASON = 'Background monitoring is off. Security checks still run when the wallet is added and when you press Check now.';
const INCLUDE = {
  walletNetworks: { include: { network: true }, orderBy: { createdAt: 'asc' } },
  connections: { where: { status: 'connected' } },
};

function requireUser(auth) {
  if (!auth?.userId) throw new AuthenticationRequiredError();
  return auth.userId;
}

function decodeCursor(cursor) {
  if (cursor === undefined) return null;
  try {
    const [createdAt, id] = Buffer.from(String(cursor), 'base64url').toString('utf8').split('|');
    const date = new Date(createdAt);
    if (Number.isNaN(date.getTime()) || !/^[0-9a-f-]{36}$/.test(id)) throw new Error('bad');
    return { createdAt: date, id };
  } catch {
    throw new ValidationError('The cursor is invalid.', [{ field: 'cursor', code: 'INVALID_CURSOR' }]);
  }
}
const encodeCursor = (w) => Buffer.from(`${w.createdAt.toISOString()}|${w.id}`).toString('base64url');

// A wallet that watches every EVM network gets each EVM network added after it, such as Monad
// (19 December 2026). It qualifies when every EVM network it lacks was added to CUPA after its own
// last network change, and every EVM network it has is still selected. A network the owner
// deselected, or one they never picked while it existed, is never added for them.
export function networksToAdd(wallet, evmNetworks) {
  if (wallet?.ecosystem !== 'evm' || wallet.removedAt) return [];
  const rows = wallet.walletNetworks ?? [];
  if (rows.length === 0 || rows.some((wn) => !wn.monitoringSelected)) return [];
  const have = new Set(rows.map((wn) => wn.networkId));
  const missing = evmNetworks.filter((n) => n.ecosystem === 'evm' && !have.has(n.id));
  if (missing.length === 0) return [];
  const lastChange = Math.max(...rows.map((wn) => new Date(wn.createdAt).getTime()));
  if (!Number.isFinite(lastChange)) return [];
  return missing.every((n) => new Date(n.createdAt).getTime() > lastChange) ? missing : [];
}

export function createWalletService({ prisma, retrieval, audit = noopAudit, now = () => new Date(), onNetworksAdded = null }) {
  const rec = (userId, action, walletId, detail) => audit.record({ action, subjectUserId: userId, target: { type: 'wallet', id: walletId }, detail });
  async function loadNetworks(ids, ecosystem) {
    const unique = [...new Set(ids)];
    const rows = await prisma.network.findMany({ where: { id: { in: unique } } });
    const problems = [];
    for (const id of unique) {
      const row = rows.find((r) => r.id === id);
      if (!row) problems.push({ field: 'networks', code: 'UNKNOWN_NETWORK', networkId: id });
      else if (row.ecosystem !== ecosystem) problems.push({ field: 'networks', code: 'NETWORK_ECOSYSTEM_MISMATCH', networkId: id });
    }
    if (problems.length) throw new ValidationError('One or more networks cannot be used with this address.', problems);
    return rows;
  }

  async function ownedWallet(userId, walletId, { includeRemoved = false } = {}) {
    const wallet = await prisma.wallet.findFirst({
      where: { id: walletId, userId, ...(includeRemoved ? {} : { removedAt: null }) },
      include: INCLUDE,
    });
    if (!wallet) throw new NotFoundError('Wallet not found.');
    return wallet;
  }

  async function activeUser(userId) {
    const user = await prisma.user.findUnique({ where: { id: userId }, include: { walletIdentities: ACTIVE_WALLETS } });
    if (!user || user.status !== 'active' || !isVerifiedAccount(user)) throw new AuthenticationRequiredError();
  }

  const newWalletNetwork = (network) => ({
    networkId: network.id,
    monitoringSelected: true,
    // Monitoring starts off (Phase 4). The worker sets status and coverage once the user turns it on.
    monitoringStatus: 'paused',
    monitoringEnabled: false,
    coverage: 'unavailable',
    coverageReason: MONITORING_OFF_REASON,
  });

  // Adds new EVM networks to the user's wallets that watch every EVM network (networksToAdd).
  // Runs when the wallet list is read, so the app and the Telegram bot both show it at once.
  // Monitoring follows the wallet: on for the new network only if it is on for every other one.
  // Best effort: a failure here never stops the list from loading.
  async function extendToNewNetworks(userId) {
    try {
      const evm = await prisma.network.findMany({ where: { ecosystem: 'evm' } });
      if (evm.length === 0) return [];
      const wallets = await prisma.wallet.findMany({ where: { userId, removedAt: null, ecosystem: 'evm' }, include: { walletNetworks: true } });
      const added = [];
      for (const w of wallets) {
        const toAdd = networksToAdd(w, evm);
        if (toAdd.length === 0) continue;
        const monitoringEnabled = w.walletNetworks.every((wn) => wn.monitoringEnabled);
        const created = await prisma.$transaction(async (tx) => {
          const ids = [];
          for (const n of toAdd) {
            const exists = await tx.walletNetwork.findFirst({ where: { walletId: w.id, networkId: n.id }, select: { id: true } });
            if (exists) continue; // another request added it first
            const row = await tx.walletNetwork.create({ data: { ...newWalletNetwork(n), monitoringEnabled, walletId: w.id, ecosystem: w.ecosystem }, select: { id: true } });
            ids.push(row.id);
          }
          return ids;
        });
        if (created.length === 0) continue;
        await rec(userId, 'wallet.networks_added', w.id, { networks: toAdd.map((n) => n.id), automatic: true });
        added.push(...created);
      }
      if (added.length && onNetworksAdded) await onNetworksAdded(added);
      return added;
    } catch {
      return [];
    }
  }

  return {
    // Token and contract security signals for one token (PRD 7.3). Provider
    // evidence only: no score and no finding is derived here.
    async tokenSecurity(auth, networkId, tokenAddress) {
      requireUser(auth);
      const network = await prisma.network.findUnique({ where: { id: networkId } });
      if (!network) throw new NotFoundError('Network not found.');
      let normalised;
      try {
        normalised = normaliseAddress(network.ecosystem, tokenAddress);
      } catch (err) {
        if (err instanceof AddressError) throw new ValidationError(err.message, [{ field: 'address', code: err.code }]);
        throw err;
      }
      const target = { network: { id: network.id, ecosystem: network.ecosystem, chainId: network.chainId === null ? null : Number(network.chainId) }, address: normalised.address };
      const result = await retrieval.retrieve([target], 'token_security');
      return { networkId: network.id, address: normalised.display, ...result };
    },

    // Solana is CUPA's main chain, so it leads every list. The EVM chains follow in the order the app shows them.
    async listNetworks() {
      const rows = await prisma.network.findMany();
      const rank = (id) => (NETWORK_ORDER.includes(id) ? NETWORK_ORDER.indexOf(id) : NETWORK_ORDER.length);
      rows.sort((a, b) => rank(a.id) - rank(b.id) || a.name.localeCompare(b.name));
      return rows.map((n) => ({
        id: n.id,
        ecosystem: n.ecosystem,
        chainId: n.chainId === null ? null : Number(n.chainId),
        name: n.name,
        nativeCurrency: n.nativeCurrency,
        supportStatus: n.supportStatus,
      }));
    },

    // FR-003. Watch-only: reading and monitoring only, never protective actions.
    async registerWatchOnly(auth, { address, ecosystem, networks, label }) {
      const userId = requireUser(auth);
      const eco = ecosystem ?? detectEcosystem(address);
      let normalised;
      try {
        normalised = normaliseAddress(eco, address);
      } catch (err) {
        if (err instanceof AddressError) throw new ValidationError(err.message, [{ field: 'address', code: err.code }]);
        throw err;
      }
      const networkRows = await loadNetworks(networks, eco);
      await activeUser(userId);
      try {
        const wallet = await prisma.wallet.create({
          data: {
            userId,
            ecosystem: eco,
            address: normalised.address,
            accessType: 'watch_only',
            label: label ?? null,
            walletNetworks: { create: networkRows.map(newWalletNetwork) },
          },
          include: INCLUDE,
        });
        await rec(userId, 'wallet.added', wallet.id, { ecosystem: eco, networks: networkRows.map((n) => n.id) });
        return toWalletDto(wallet);
      } catch (err) {
        if (err?.code === 'P2002') throw new ConflictError('This address is already in your wallets.', 'DUPLICATE_WALLET');
        throw err;
      }
    },

    // FR-001, FR-002. A connected address only becomes a connected wallet after
    // the owner proves control through the ownership challenge. Nothing is written here.
    async registerConnected() {
      // A wallet becomes connected only through the ownership proof (POST /wallets/:id/ownership/*),
      // never by a claim in the registration body.
      throw new DecisionPendingError('Add the address as watch-only, then connect it by signing a message in your wallet.', {
        decisions: ['D-1'],
      });
    },

    async listWallets(auth, { cursor, limit = 20 } = {}) {
      const userId = requireUser(auth);
      const after = decodeCursor(cursor);
      if (!after) await extendToNewNetworks(userId);
      const rows = await prisma.wallet.findMany({
        where: {
          userId,
          removedAt: null,
          ...(after ? { OR: [{ createdAt: { lt: after.createdAt } }, { createdAt: after.createdAt, id: { lt: after.id } }] } : {}),
        },
        include: INCLUDE,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit + 1,
      });
      const page = rows.slice(0, limit);
      return { items: page.map(toWalletDto), nextCursor: rows.length > limit ? encodeCursor(page.at(-1)) : null };
    },

    async getWallet(auth, walletId) {
      return toWalletDto(await ownedWallet(requireUser(auth), walletId));
    },

    async updateLabel(auth, walletId, label) {
      const userId = requireUser(auth);
      await ownedWallet(userId, walletId);
      await prisma.wallet.update({ where: { id: walletId }, data: { label, updatedAt: now() } });
      await rec(userId, 'wallet.label_changed', walletId);
      return toWalletDto(await ownedWallet(userId, walletId));
    },

    // Adds networks, or re-selects ones that were deselected. One wallet_network row per pair.
    async addNetworks(auth, walletId, networks) {
      const userId = requireUser(auth);
      const wallet = await ownedWallet(userId, walletId);
      const rows = await loadNetworks(networks, wallet.ecosystem);
      await prisma.$transaction(async (tx) => {
        for (const n of rows) {
          const existing = wallet.walletNetworks.find((wn) => wn.networkId === n.id);
          if (existing) {
            if (!existing.monitoringSelected) {
              await tx.walletNetwork.update({ where: { id: existing.id }, data: { monitoringSelected: true, updatedAt: now() } });
            }
          } else {
            await tx.walletNetwork.create({ data: { ...newWalletNetwork(n), walletId, ecosystem: wallet.ecosystem } });
          }
        }
      });
      await rec(userId, 'wallet.networks_added', walletId, { networks: rows.map((n) => n.id) });
      return toWalletDto(await ownedWallet(userId, walletId));
    },

    // Deselecting keeps the row and its history (DATABASE_SCHEMA.md 19.1).
    async deselectNetwork(auth, walletId, networkId) {
      const userId = requireUser(auth);
      const wallet = await ownedWallet(userId, walletId);
      const wn = wallet.walletNetworks.find((r) => r.networkId === networkId);
      if (!wn) throw new NotFoundError('This wallet is not associated with that network.');
      if (wn.monitoringSelected) {
        await prisma.walletNetwork.update({ where: { id: wn.id }, data: { monitoringSelected: false, updatedAt: now() } });
        await rec(userId, 'wallet.network_deselected', walletId, { networks: [networkId] });
      }
      return toWalletDto(await ownedWallet(userId, walletId));
    },

    // Ends the current wallet connection. The wallet stays, with its history.
    async disconnect(auth, walletId) {
      const userId = requireUser(auth);
      const wallet = await ownedWallet(userId, walletId);
      const open = wallet.connections[0];
      if (!open) throw new ConflictError('This wallet has no active connection.', 'NOT_CONNECTED');
      const at = now();
      await prisma.walletConnection.update({ where: { id: open.id }, data: { status: 'disconnected', disconnectedAt: at, updatedAt: at } });
      await rec(userId, 'wallet.disconnected', walletId);
      return toWalletDto(await ownedWallet(userId, walletId));
    },

    // Soft removal (PRD 10.3, DATABASE_SCHEMA.md 19.1). Closes any open
    // connection in the same transaction. Rows and history are kept; hard
    // deletion waits for D-10 and is never available to the API role.
    async removeWallet(auth, walletId) {
      const userId = requireUser(auth);
      const wallet = await ownedWallet(userId, walletId);
      const at = now();
      await prisma.$transaction(async (tx) => {
        for (const c of wallet.connections) {
          await tx.walletConnection.update({ where: { id: c.id }, data: { status: 'disconnected', disconnectedAt: at, updatedAt: at } });
        }
        const done = await tx.wallet.updateMany({ where: { id: walletId, userId, removedAt: null }, data: { removedAt: at, updatedAt: at } });
        if (done.count !== 1) throw new NotFoundError('Wallet not found.');
      });
      await rec(userId, 'wallet.removed', walletId);
    },

    // FR-004, activity and trades. Each selected network is reported separately.
    // History params ({ networkId, window, cursor }) narrow to one network when
    // paging, and provider cursors are returned wrapped so they stay tied to
    // this wallet, capability, network and window.
    async walletData(auth, walletId, capability, params = {}) {
      const wallet = await ownedWallet(requireUser(auth), walletId);
      const { networkId: onlyNetwork = null, ...providerParams } = params;
      const selected = wallet.walletNetworks.filter((wn) => wn.monitoringSelected);
      if (onlyNetwork && !selected.some((wn) => wn.networkId === onlyNetwork)) {
        throw new NotFoundError('This wallet is not monitoring that network.');
      }
      const targets = selected
        .filter((wn) => !onlyNetwork || wn.networkId === onlyNetwork)
        .map((wn) => ({
          network: { id: wn.network.id, ecosystem: wn.network.ecosystem, chainId: wn.network.chainId === null ? null : Number(wn.network.chainId) },
          address: wallet.address,
        }));
      const result = await retrieval.retrieve(targets, capability, providerParams);
      if (providerParams.window) {
        for (const n of result.networks) {
          if (n.data?.nextCursor) {
            n.data = { ...n.data, nextCursor: encodeHistoryCursor({ walletId, capability, networkId: n.networkId, window: providerParams.window, providerCursor: n.data.nextCursor }) };
          }
        }
      }
      return { walletId, ...result };
    },
  };
}
