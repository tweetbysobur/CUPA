// Solana protective actions: ownership proof and SPL Token / Token-2022 Revoke.
//
// CUPA builds an unsigned transaction with one instruction, Revoke, on one token
// account the owner holds. The owner signs and sends it in their own wallet
// (Wallet Standard solana:signAndSendTransaction). CUPA never signs, never holds
// a key and never sends the transaction. Ownership is proved with an ed25519
// signature over a plain-text message (solana:signMessage), which authorises nothing.
import { ed25519 } from '@noble/curves/ed25519.js';
import { base58Decode } from '../wallets/address.js';
import { IntentError } from './intent.js';
import { TOKEN_2022_PROGRAM, TOKEN_PROGRAM } from '../wallets/providers/solana-token.js';

export const SOLANA_CLUSTER = 'mainnet-beta';
export const COMPUTE_BUDGET_PROGRAM = 'ComputeBudget111111111111111111111111111111';
export const REVOKE_DATA_HEX = '05'; // SPL Token instruction 5: Revoke (same index in Token-2022)
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const KEY_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export const SOL_SIG_RE = /^[1-9A-HJ-NP-Za-km-z]{64,88}$/;

export function base58Encode(bytes) {
  let n = 0n;
  for (const b of bytes) n = n * 256n + BigInt(b);
  let out = '';
  while (n > 0n) {
    out = B58[Number(n % 58n)] + out;
    n /= 58n;
  }
  for (const b of bytes) {
    if (b !== 0) break;
    out = `1${out}`;
  }
  return out;
}

function pubkey(field, v) {
  if (typeof v !== 'string' || !KEY_RE.test(v) || base58Decode(v).length !== 32) throw new IntentError(field, `${field} is missing or not a Solana public key.`);
  return v;
}

/**
 * Canonical Solana intent: one instruction, its program, its accounts in order,
 * its data as lowercase hex, and the fee payer. Fixed key order, no whitespace.
 * The blockhash is not part of the intent: it only bounds when the transaction can land.
 */
export function solanaCanonicalIntent({ programId, accounts, data, feePayer }) {
  if (!Array.isArray(accounts) || accounts.length > 256) throw new IntentError('accounts', 'accounts must be at most 256 keys.');
  if (typeof data !== 'string' || !/^([0-9a-f]{2}){0,1232}$/.test(data)) throw new IntentError('data', 'data must be lowercase hex.');
  return JSON.stringify({
    accounts: accounts.map((a, i) => pubkey(`accounts[${i}]`, a)),
    cluster: SOLANA_CLUSTER,
    data,
    feePayer: pubkey('feePayer', feePayer),
    programId: pubkey('programId', programId),
  });
}

export function revokeIntent({ tokenAccount, owner, programId }) {
  if (![TOKEN_PROGRAM, TOKEN_2022_PROGRAM].includes(programId)) throw new IntentError('programId', 'Not a token program.');
  return { programId, accounts: [tokenAccount, owner], data: REVOKE_DATA_HEX, feePayer: owner };
}

// Solana compact-u16 (shortvec) length prefix.
function shortvec(n) {
  const out = [];
  let v = n;
  for (;;) {
    let b = v & 0x7f;
    v >>= 7;
    if (v === 0) {
      out.push(b);
      return out;
    }
    b |= 0x80;
    out.push(b);
  }
}

/**
 * Unsigned legacy transaction for Revoke, with one empty signature slot for the owner.
 * Accounts: [owner (signer, writable, fee payer), token account (writable), token program (read-only)].
 */
export function buildRevokeTransaction({ owner, tokenAccount, programId, blockhash }) {
  const keys = [owner, tokenAccount, programId].map((k, i) => base58Decode(pubkey(['owner', 'tokenAccount', 'programId'][i], k)));
  const hash = base58Decode(pubkey('blockhash', blockhash));
  const message = Uint8Array.from([
    1, 0, 1, // header: 1 signature, 0 read-only signed, 1 read-only unsigned
    ...shortvec(3), ...keys.flatMap((k) => [...k]),
    ...hash,
    ...shortvec(1), // one instruction
    2, // program id index
    ...shortvec(2), 1, 0, // accounts: token account, owner
    ...shortvec(1), 5, // data: Revoke
  ]);
  return { message, transaction: Uint8Array.from([...shortvec(1), ...new Uint8Array(64), ...message]) };
}

/** ed25519 check of a signMessage signature (base64 or base58, 64 bytes) by the wallet's key. */
export function verifySolanaSignature(message, signature, address) {
  if (typeof signature !== 'string' || signature.length > 200) return false;
  let sig;
  if (/^[A-Za-z0-9+/]{86}==$/.test(signature)) sig = Buffer.from(signature, 'base64');
  else if (SOL_SIG_RE.test(signature)) sig = base58Decode(signature);
  else return false;
  if (sig.length !== 64) return false;
  try {
    return ed25519.verify(sig, new TextEncoder().encode(message), base58Decode(address));
  } catch {
    return false;
  }
}

/**
 * The intent the chain actually executed, from a finalized getTransaction (json encoding).
 * ComputeBudget instructions (priority fee, compute limit) are allowed beside the one
 * instruction and are reported, not compared. Any other extra instruction makes the
 * first unexpected instruction the submitted intent, so the comparison fails.
 */
export function intentFromTransaction(tx) {
  const msg = tx?.transaction?.message;
  const meta = tx?.meta;
  if (!msg || !meta || !Array.isArray(msg.accountKeys) || !Array.isArray(msg.instructions)) throw new IntentError('transaction', 'The transaction is unreadable.');
  const keys = [...msg.accountKeys, ...(meta.loadedAddresses?.writable ?? []), ...(meta.loadedAddresses?.readonly ?? [])];
  const at = (i) => {
    if (!Number.isInteger(i) || i < 0 || i >= keys.length) throw new IntentError('accounts', 'An account index is out of range.');
    return keys[i];
  };
  const ixs = msg.instructions.map((ix) => ({
    programId: at(ix.programIdIndex),
    accounts: (ix.accounts ?? []).map(at),
    data: Buffer.from(base58Decode(ix.data ?? '')).toString('hex'),
  }));
  const main = ixs.filter((ix) => ix.programId !== COMPUTE_BUDGET_PROGRAM);
  if (main.length === 0) throw new IntentError('instructions', 'The transaction has no instruction to compare.');
  const feePayer = at(0);
  // With more than one non-ComputeBudget instruction, compare an extra one, so the result is a mismatch.
  return {
    intent: solanaCanonicalIntent({ ...main[main.length > 1 ? 1 : 0], feePayer }),
    extraInstructions: main.length - 1,
    computeBudgetInstructions: ixs.length - main.length,
    failed: meta.err !== null,
  };
}
