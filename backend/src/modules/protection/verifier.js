// Verification worker (step 9). Only this code, as cupa_worker, records the comparison.
// The database computes both hashes and the mismatch flag from the stored canonical
// strings, and its checks allow exactly one outcome for each comparison and result.
import { noopAudit } from '../audit/audit.js';
import { canonicalIntent, IntentError } from './intent.js';
import { intentFromTransaction } from './solana.js';
import { withActor } from './protection.service.js';

export class RetryLater extends Error {
  constructor(message) {
    super(message);
    this.retryable = true;
  }
}

export function createVerifier({ prisma, retrieval, onVerified = null, audit = noopAudit, now = () => new Date(), log = null }) {
  async function finish(action, { status, submittedPayload = null, onchainStatus = null, details }) {
    const at = now();
    const updated = await withActor(prisma, 'system', { outcome: status, reason: details.reason ?? null }, (tx) =>
      tx.protectiveAction.update({
        where: { id: action.id },
        data: {
          status,
          verifiedAt: at,
          submittedPayload,
          payloadComparedAt: submittedPayload ? at : null,
          onchainStatus,
          submittedTxDetails: details,
          updatedAt: at,
        },
      }),
    );
    const wn = await prisma.walletNetwork.findUnique({ where: { id: action.walletNetworkId }, select: { wallet: { select: { userId: true } } } });
    if (wn) {
      const ok = status === 'verified_successful';
      await audit.record({
        action: ok ? 'protective_action.verified' : 'protective_action.failed',
        subjectUserId: wn.wallet.userId,
        actorType: 'worker',
        target: { type: 'protective_action', id: action.id },
        outcome: ok ? 'success' : 'failure',
        detail: { ...(ok ? {} : { reason: status }), txHash: action.txHash },
      });
    }
    if (onVerified) await onVerified(updated);
    return updated;
  }

  // Solana: the finalized transaction by its signature. Its one non-ComputeBudget
  // instruction, accounts and fee payer are rebuilt as the canonical intent and compared.
  async function verifySolana(action, target, finalAttempt) {
    const r = (await retrieval.retrieve([target], 'solana_tx', { signature: action.txHash })).networks[0];
    const base = { txHash: action.txHash, provider: r.providerId, retrievedAt: r.retrievedAt };
    if (r.status === 'unavailable') {
      if (!finalAttempt) throw new RetryLater(`transaction lookup unavailable: ${r.reason}`);
      return finish(action, { status: 'unverified', details: { ...base, reason: `The transaction could not be looked up (${r.reason}).` } });
    }
    const { found, tx, blockHeight } = r.data;
    if (!found) {
      // Past the blockhash's last valid height the transaction can never land.
      const presented = await prisma.protectiveActionEvent.findFirst({ where: { protectiveActionId: action.id, toStatus: 'presented' }, orderBy: { occurredAt: 'desc' } });
      const lastValid = Number(presented?.detail?.lastValidBlockHeight);
      if (Number.isInteger(lastValid) && blockHeight > lastValid) {
        return finish(action, { status: 'unverified', details: { ...base, blockHeight, lastValidBlockHeight: lastValid, reason: 'The transaction expired without landing on-chain. Nothing changed. You can prepare the revocation again.' } });
      }
      if (!finalAttempt) throw new RetryLater('transaction not finalized yet');
      return finish(action, { status: 'unverified', details: { ...base, reason: 'The transaction was not found on Solana mainnet.' } });
    }
    const evidence = { ...base, slot: tx.slot ?? null, blockTime: tx.blockTime ?? null, fee: tx.meta?.fee ?? null, commitment: 'finalized' };
    let read;
    try {
      read = intentFromTransaction(tx);
    } catch (err) {
      if (!(err instanceof IntentError)) throw err;
      return finish(action, { status: 'unverified', details: { ...evidence, reason: `The transaction could not be compared: ${err.message}`, canonicalisationError: err.field } });
    }
    const detail = { ...evidence, computeBudgetInstructions: read.computeBudgetInstructions, extraInstructions: read.extraInstructions };
    if (read.intent !== action.preparedIntent) {
      return finish(action, { status: 'verified_failed', submittedPayload: read.intent, details: { ...detail, reason: 'The transaction sent does not match the prepared revocation.' } });
    }
    if (read.failed) {
      return finish(action, { status: 'verified_failed', submittedPayload: read.intent, onchainStatus: 'reverted', details: { ...detail, reason: 'The transaction matches but failed on-chain.' } });
    }
    // Read the token account after the revoke, as evidence of the resulting state. A delegate
    // set again by a later transaction is reported, not hidden; an unreadable state is said so.
    const tokenAccount = JSON.parse(action.preparedIntent).accounts[0];
    const after = (await retrieval.retrieve([target], 'token_accounts')).networks[0];
    let stateAfter;
    if (after.status === 'unavailable' || after.data?.complete !== true) stateAfter = { read: 'unavailable', reason: after.reason ?? 'missing_data' };
    else {
      const acc = after.data.items.find((i) => i.tokenAccount === tokenAccount);
      stateAfter = { read: 'completed', slot: after.data.slot ?? null, retrievedAt: after.retrievedAt, tokenAccountFound: Boolean(acc), delegate: acc?.delegate ?? null, delegatedAmount: acc?.delegatedAmount ?? null };
    }
    log?.info({ actionId: action.id }, 'solana protective action verified');
    return finish(action, { status: 'verified_successful', submittedPayload: read.intent, onchainStatus: 'succeeded', details: { ...detail, stateAfter, reason: null } });
  }

  return {
    async verify({ actionId, finalAttempt = false }) {
      const action = await prisma.protectiveAction.findUnique({ where: { id: actionId } });
      if (!action || action.status !== 'verification_pending') return { skipped: action?.status ?? 'missing' };
      const wn = await prisma.walletNetwork.findUnique({ where: { id: action.walletNetworkId }, include: { wallet: true, network: true } });
      const target = { network: { id: wn.network.id, ecosystem: wn.network.ecosystem, chainId: wn.network.chainId === null ? null : Number(wn.network.chainId) }, address: wn.wallet.address };
      if (action.actionType === 'solana_delegate_revocation') return verifySolana(action, target, finalAttempt);
      const r = (await retrieval.retrieve([target], 'tx_receipt', { hash: action.txHash })).networks[0];
      const base = { txHash: action.txHash, provider: r.providerId, retrievedAt: r.retrievedAt };

      if (r.status === 'unavailable') {
        if (!finalAttempt) throw new RetryLater(`transaction lookup unavailable: ${r.reason}`);
        return finish(action, { status: 'unverified', details: { ...base, reason: `The transaction could not be looked up (${r.reason}).` } });
      }
      const { found, tx, receipt } = r.data;
      if (!found) {
        if (!finalAttempt) throw new RetryLater('transaction not found yet');
        return finish(action, { status: 'unverified', details: { ...base, reason: 'The transaction was not found on this network.' } });
      }
      const evidence = { ...base, blockNumber: tx.blockNumber, receiptStatus: receipt?.status ?? null, receiptBlockNumber: receipt?.blockNumber ?? null };
      let submitted;
      try {
        submitted = canonicalIntent({ chainId: tx.chainId, data: tx.data, from: tx.from, to: tx.to, value: tx.value });
      } catch (err) {
        if (!(err instanceof IntentError)) throw err;
        return finish(action, { status: 'unverified', details: { ...evidence, reason: `The transaction could not be compared: ${err.message}`, canonicalisationError: err.field } });
      }
      if (submitted !== action.preparedIntent) {
        return finish(action, { status: 'verified_failed', submittedPayload: submitted, details: { ...evidence, reason: 'The transaction sent does not match the prepared revocation.' } });
      }
      if (!receipt || receipt.status === null) {
        if (!finalAttempt) throw new RetryLater('transaction not mined yet');
        return finish(action, { status: 'unverified', submittedPayload: submitted, details: { ...evidence, reason: 'The transaction matches but its result is not known yet.' } });
      }
      if (receipt.status === 'reverted') {
        return finish(action, { status: 'verified_failed', submittedPayload: submitted, onchainStatus: 'reverted', details: { ...evidence, reason: 'The transaction matches but reverted on-chain.' } });
      }
      log?.info({ actionId }, 'protective action verified');
      return finish(action, { status: 'verified_successful', submittedPayload: submitted, onchainStatus: 'succeeded', details: { ...evidence, reason: null } });
    },
  };
}
