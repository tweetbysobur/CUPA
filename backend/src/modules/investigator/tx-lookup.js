// Transaction hash lookup for the Investigator. Read-only. It reports what the chain says about
// one mined transaction and decodes calldata with the same decoder Safe Trade uses.
// A transaction that is not found, or a provider that fails, is reported as such, never as clean.
import { NotFoundError, ValidationError } from '../../utils/errors.js';
import { decodeTransaction, DecodeError } from '../safe-trade/decode.js';

const EVM_HASH = /^0x[0-9a-fA-F]{64}$/;
const SOL_SIG = /^[1-9A-HJ-NP-Za-km-z]{64,88}$/;

export function summariseEvm(data) {
  if (!data.found) return { found: false, facts: [], confirmed: [] };
  const { tx, receipt } = data;
  const facts = [];
  const confirmed = [];
  // A transaction with a block number is mined, even when its receipt has no status field (blocks before
  // Byzantium carry a state root instead). Only a transaction with no block and no receipt is pending.
  const mined = Boolean(receipt) || (tx.blockNumber !== null && tx.blockNumber !== undefined);
  const readable = receipt?.status === 'success' || receipt?.status === 'reverted';
  const executionStatus = readable ? receipt.status : mined ? 'unknown' : 'pending';
  const out = { found: true, from: tx.from, to: tx.to, valueWei: tx.value, blockNumber: tx.blockNumber, executionStatus };
  if (!mined) facts.push('The transaction is known to the network but has no receipt yet. It may still be pending.');
  else if (!receipt) facts.push('The transaction was mined, but its receipt could not be read, so whether it succeeded is unknown.');
  else if (receipt.status === 'reverted') facts.push('The transaction was mined and reverted. Its effects did not apply.');
  else if (receipt.status === 'success') facts.push('The transaction was mined and succeeded.');
  else facts.push('The transaction was mined. Its receipt is from before status codes existed, so whether it succeeded is unknown.');
  if (tx.to === null) {
    facts.push('Creates a contract. It has no target address.');
    return { ...out, decoded: null, facts, confirmed };
  }
  let decoded = null;
  try {
    decoded = decodeTransaction({ to: tx.to, value: tx.value ?? '0', data: tx.data ?? '0x' });
  } catch (err) {
    if (!(err instanceof DecodeError)) throw err;
    facts.push('The calldata could not be decoded.');
  }
  if (decoded) {
    facts.push(...decoded.facts);
    const applied = receipt?.status === 'success';
    if (applied && decoded.function?.name === 'approve' && decoded.args.unlimited) confirmed.push({ severity: 'medium', title: 'Granted an unlimited token allowance', note: `Spender ${decoded.args.spender}. Check whether it is still active.` });
    if (applied && decoded.function?.name === 'setApprovalForAll' && decoded.args.approved) confirmed.push({ severity: 'medium', title: 'Granted an operator control of a whole collection', note: `Operator ${decoded.args.operator}.` });
  }
  return { ...out, decoded: decoded && { kind: decoded.kind, function: decoded.function, args: decoded.args, selector: decoded.selector ?? null }, facts, confirmed };
}

export function summariseSolana(data) {
  if (!data.found) return { found: false, facts: [], confirmed: [] };
  const { tx } = data;
  const keys = tx.transaction?.message?.accountKeys ?? [];
  const ixs = tx.transaction?.message?.instructions ?? [];
  const programs = [...new Set(ixs.map((i) => keys[i.programIdIndex]).filter((k) => typeof k === 'string'))];
  const signers = keys.slice(0, tx.transaction?.message?.header?.numRequiredSignatures ?? 0);
  const failed = tx.meta?.err !== null && tx.meta?.err !== undefined;
  return {
    found: true,
    slot: tx.slot ?? null,
    blockTime: Number.isInteger(tx.blockTime) ? new Date(tx.blockTime * 1000).toISOString() : null,
    feeLamports: tx.meta?.fee ?? null,
    executionStatus: failed ? 'failed' : 'success',
    signers,
    programs,
    instructionCount: ixs.length,
    facts: [failed ? 'The transaction was finalized with an error. Its effects did not apply.' : 'The transaction was finalized and succeeded.'],
    confirmed: [],
  };
}

export function createTxLookupService({ prisma, retrieval }) {
  return {
    async lookup(_auth, { networkId, hash }) {
      if (typeof networkId !== 'string' || typeof hash !== 'string') throw new ValidationError('networkId and hash are required.');
      const network = await prisma.network.findUnique({ where: { id: networkId } });
      if (!network) throw new NotFoundError('Network not found.');
      const solana = network.ecosystem === 'solana';
      if (solana ? !SOL_SIG.test(hash) : !EVM_HASH.test(hash)) throw new ValidationError(solana ? 'Not a Solana transaction signature.' : 'Not a transaction hash.');
      const net = { id: network.id, ecosystem: network.ecosystem, chainId: network.chainId === null ? null : Number(network.chainId) };
      const r = (await retrieval.retrieve([{ network: net, address: hash }], solana ? 'solana_tx' : 'tx_receipt', solana ? { signature: hash } : { hash })).networks[0];
      const base = { networkId, hash: solana ? hash : hash.toLowerCase(), providerId: r.providerId, retrievedAt: r.retrievedAt };
      if (r.status !== 'available') return { ...base, status: 'unavailable', reason: r.reason ?? 'provider_unavailable', found: null, facts: [], confirmed: [] };
      const s = solana ? summariseSolana(r.data) : summariseEvm(r.data);
      return { ...base, status: s.found ? 'available' : 'not_found', reason: s.found ? null : 'transaction_not_found', ...s };
    },
  };
}
