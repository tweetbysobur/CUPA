// Solana transaction decoder for Safe Trade. Input is a serialized transaction
// (base64 or base58) as a dapp hands it to a wallet. Legacy and version 0
// messages are read. Signatures are ignored: CUPA reads, it never signs.
//
// Programs decoded: System, SPL Token, Token-2022, Associated Token Account,
// ComputeBudget and Memo. Every other program is reported as not decoded.
// Layouts follow the program sources (solana-program system_instruction.rs,
// spl-token instruction.rs). Nothing here calls a provider.
import { base58Decode } from '../wallets/address.js';
import { base58Encode, COMPUTE_BUDGET_PROGRAM } from '../protection/solana.js';
import { TOKEN_2022_PROGRAM, TOKEN_PROGRAM } from '../wallets/providers/solana-token.js';

export const SYSTEM_PROGRAM = '11111111111111111111111111111111';
export const ATA_PROGRAM = 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL';
export const MEMO_PROGRAMS = ['MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr', 'Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo'];
const U64_MAX = 2n ** 64n - 1n;
const MAX_TX_BYTES = 1232;

export class SolanaDecodeError extends Error {
  constructor(message) {
    super(message);
    this.field = 'transaction';
  }
}

function reader(bytes) {
  let i = 0;
  const need = (n) => {
    if (i + n > bytes.length) throw new SolanaDecodeError('The transaction ends early. It is not a complete Solana transaction.');
  };
  return {
    get pos() {
      return i;
    },
    done: () => i === bytes.length,
    u8() {
      need(1);
      return bytes[i++];
    },
    shortvec() {
      let v = 0;
      for (let s = 0; s < 3; s += 1) {
        const b = this.u8();
        v |= (b & 0x7f) << (7 * s);
        if (!(b & 0x80)) return v;
      }
      throw new SolanaDecodeError('A length field in the transaction is invalid.');
    },
    take(n) {
      need(n);
      const out = bytes.subarray(i, i + n);
      i += n;
      return out;
    },
    key() {
      return base58Encode(this.take(32));
    },
  };
}

/** Bytes from base64 or base58 text. */
export function transactionBytes(text) {
  if (typeof text !== 'string' || !text.trim()) throw new SolanaDecodeError('Paste the serialized transaction (base64 or base58).');
  const t = text.trim();
  let bytes = null;
  if (/^[A-Za-z0-9+/]+={0,2}$/.test(t) && t.length % 4 === 0) bytes = Buffer.from(t, 'base64');
  else if (/^[1-9A-HJ-NP-Za-km-z]+$/.test(t)) bytes = base58Decode(t);
  if (!bytes || bytes.length < 68) throw new SolanaDecodeError('This is not a serialized Solana transaction in base64 or base58.');
  if (bytes.length > MAX_TX_BYTES) throw new SolanaDecodeError(`A Solana transaction is at most ${MAX_TX_BYTES} bytes. This is ${bytes.length}.`);
  return bytes;
}

/** Wire format: signatures, then a legacy or v0 message. Must use every byte. */
export function parseTransaction(bytes) {
  const r = reader(bytes);
  const sigCount = r.shortvec();
  r.take(64 * sigCount);
  const first = r.u8();
  let version = 'legacy';
  let header0 = first;
  if (first & 0x80) {
    const v = first & 0x7f;
    if (v !== 0) throw new SolanaDecodeError(`Message version ${v} is not supported by this decoder yet.`);
    version = 0;
    header0 = r.u8();
  }
  const header = { numRequiredSignatures: header0, numReadonlySigned: r.u8(), numReadonlyUnsigned: r.u8() };
  const staticKeys = Array.from({ length: r.shortvec() }, () => r.key());
  const recentBlockhash = r.key();
  const instructions = Array.from({ length: r.shortvec() }, () => ({
    programIdIndex: r.u8(),
    accounts: Array.from({ length: r.shortvec() }, () => r.u8()),
    data: Uint8Array.from(r.take(r.shortvec())),
  }));
  const lookups = version === 0
    ? Array.from({ length: r.shortvec() }, () => ({ table: r.key(), writable: Array.from({ length: r.shortvec() }, () => r.u8()), readonly: Array.from({ length: r.shortvec() }, () => r.u8()) }))
    : [];
  if (!r.done()) throw new SolanaDecodeError('The transaction has extra bytes after the message. It may be corrupted.');
  if (sigCount !== header.numRequiredSignatures) throw new SolanaDecodeError('The signature count does not match the message header.');
  if (header.numRequiredSignatures === 0 || header.numRequiredSignatures > staticKeys.length) throw new SolanaDecodeError('The message header is invalid.');
  return { version, header, staticKeys, recentBlockhash, instructions, lookups };
}

/** Full account list: static keys, then lookup-table writable, then readonly. null where a table could not be read. */
export function resolveAccounts(parsed, tables = {}) {
  const writable = [];
  const readonly = [];
  for (const l of parsed.lookups) {
    const t = tables[l.table];
    for (const i of l.writable) writable.push(t?.[i] ?? null);
    for (const i of l.readonly) readonly.push(t?.[i] ?? null);
  }
  const keys = [...parsed.staticKeys, ...writable, ...readonly];
  const { numRequiredSignatures: s, numReadonlySigned: rs, numReadonlyUnsigned: ru } = parsed.header;
  const n = parsed.staticKeys.length;
  const meta = keys.map((k, i) => ({
    key: k,
    signer: i < s,
    writable: i < n ? (i < s ? i < s - rs : i < n - ru) : i < n + writable.length,
    fromLookup: i >= n,
  }));
  return meta;
}

const u32 = (d, o) => (o + 4 <= d.length ? d[o] | (d[o + 1] << 8) | (d[o + 2] << 16) | (d[o + 3] * 2 ** 24) : null);
const u64 = (d, o) => (o + 8 <= d.length ? Buffer.from(d.subarray(o, o + 8)).readBigUInt64LE(0).toString() : null);
const AUTHORITY_TYPES = ['MintTokens', 'FreezeAccount', 'AccountOwner', 'CloseAccount'];

function systemIx(d, acc) {
  const tag = u32(d, 0);
  switch (tag) {
    case 0: return { name: 'CreateAccount', args: { from: acc(0), newAccount: acc(1), lamports: u64(d, 4), space: u64(d, 12), owner: d.length >= 52 ? base58Encode(d.subarray(20, 52)) : null } };
    case 1: return { name: 'Assign', args: { account: acc(0), owner: d.length >= 36 ? base58Encode(d.subarray(4, 36)) : null } };
    case 2: return { name: 'Transfer', args: { from: acc(0), to: acc(1), lamports: u64(d, 4) } };
    case 8: return { name: 'Allocate', args: { account: acc(0), space: u64(d, 4) } };
    default: return { name: `System instruction ${tag}`, args: {}, undecoded: true };
  }
}

function tokenIx(d, acc) {
  const tag = d[0];
  const amount = u64(d, 1);
  switch (tag) {
    case 3: return { name: 'Transfer', args: { source: acc(0), destination: acc(1), owner: acc(2), amount } };
    case 4: return { name: 'Approve', args: { source: acc(0), delegate: acc(1), owner: acc(2), amount } };
    case 5: return { name: 'Revoke', args: { source: acc(0), owner: acc(1) } };
    case 6: {
      const type = AUTHORITY_TYPES[d[1]] ?? `type ${d[1]}`;
      const newAuthority = d[2] === 1 && d.length >= 35 ? base58Encode(d.subarray(3, 35)) : null;
      return { name: 'SetAuthority', args: { account: acc(0), currentAuthority: acc(1), authorityType: type, newAuthority } };
    }
    case 7: return { name: 'MintTo', args: { mint: acc(0), destination: acc(1), authority: acc(2), amount } };
    case 8: return { name: 'Burn', args: { account: acc(0), mint: acc(1), owner: acc(2), amount } };
    case 9: return { name: 'CloseAccount', args: { account: acc(0), destination: acc(1), owner: acc(2) } };
    case 10: return { name: 'FreezeAccount', args: { account: acc(0), mint: acc(1), authority: acc(2) } };
    case 11: return { name: 'ThawAccount', args: { account: acc(0), mint: acc(1), authority: acc(2) } };
    case 12: return { name: 'TransferChecked', args: { source: acc(0), mint: acc(1), destination: acc(2), owner: acc(3), amount, decimals: d[9] ?? null } };
    case 13: return { name: 'ApproveChecked', args: { source: acc(0), mint: acc(1), delegate: acc(2), owner: acc(3), amount, decimals: d[9] ?? null } };
    case 14: return { name: 'MintToChecked', args: { mint: acc(0), destination: acc(1), authority: acc(2), amount } };
    case 15: return { name: 'BurnChecked', args: { account: acc(0), mint: acc(1), owner: acc(2), amount } };
    case 17: return { name: 'SyncNative', args: { account: acc(0) } };
    default: return { name: `Token instruction ${tag}`, args: {}, undecoded: true };
  }
}

function computeIx(d) {
  if (d[0] === 2) return { name: 'SetComputeUnitLimit', args: { units: u32(d, 1) } };
  if (d[0] === 3) return { name: 'SetComputeUnitPrice', args: { microLamports: u64(d, 1) } };
  return { name: `ComputeBudget instruction ${d[0]}`, args: {} };
}

const PROGRAM_NAMES = {
  [SYSTEM_PROGRAM]: 'System program',
  [TOKEN_PROGRAM]: 'SPL Token program',
  [TOKEN_2022_PROGRAM]: 'Token-2022 program',
  [ATA_PROGRAM]: 'Associated Token Account program',
  [COMPUTE_BUDGET_PROGRAM]: 'ComputeBudget program',
  [MEMO_PROGRAMS[0]]: 'Memo program',
  [MEMO_PROGRAMS[1]]: 'Memo program (v1)',
};

/** Decoded instructions with program names and account roles. */
export function decodeInstructions(parsed, accounts) {
  return parsed.instructions.map((ix, n) => {
    const program = accounts[ix.programIdIndex]?.key ?? null;
    const acc = (i) => (ix.accounts[i] === undefined ? null : accounts[ix.accounts[i]]?.key ?? null);
    let decoded;
    if (program === SYSTEM_PROGRAM) decoded = systemIx(ix.data, acc);
    else if (program === TOKEN_PROGRAM || program === TOKEN_2022_PROGRAM) decoded = tokenIx(ix.data, acc);
    else if (program === COMPUTE_BUDGET_PROGRAM) decoded = computeIx(ix.data);
    else if (program === ATA_PROGRAM) decoded = { name: ix.data.length === 0 || ix.data[0] === 0 ? 'Create' : ix.data[0] === 1 ? 'CreateIdempotent' : `ATA instruction ${ix.data[0]}`, args: { payer: acc(0), associatedAccount: acc(1), owner: acc(2), mint: acc(3) } };
    else if (MEMO_PROGRAMS.includes(program)) decoded = { name: 'Memo', args: { text: Buffer.from(ix.data).toString('utf8').slice(0, 280) } };
    else decoded = { name: null, args: {}, undecoded: true };
    return {
      index: n,
      programId: program,
      programName: PROGRAM_NAMES[program] ?? null,
      known: Boolean(PROGRAM_NAMES[program]) && !decoded.undecoded,
      instruction: decoded.name,
      args: decoded.args,
      accounts: ix.accounts.map((i) => ({ key: accounts[i]?.key ?? null, signer: accounts[i]?.signer ?? false, writable: accounts[i]?.writable ?? false })),
      dataBytes: ix.data.length,
    };
  });
}

const short = (k) => (k ? `${k.slice(0, 4)}…${k.slice(-4)}` : 'an address CUPA could not resolve');

/**
 * Facts read from the transaction bytes. `wallet` is the user's address when given;
 * without it, a signer is treated as the user's wallet.
 */
export function solanaConfirmedFacts(ixs, accounts, wallet = null) {
  const mine = (k) => (wallet ? k === wallet : accounts.some((a) => a.signer && a.key === k));
  const out = [];
  for (const ix of ixs) {
    const a = ix.args;
    if (ix.instruction === 'SetAuthority' && ['AccountOwner', 'CloseAccount'].includes(a.authorityType) && mine(a.currentAuthority)) {
      out.push({ classification: 'confirmed', severity: 'high', instruction: ix.index, title: a.authorityType === 'AccountOwner' ? `Hands ownership of your token account ${short(a.account)} to ${short(a.newAuthority)}` : `Lets ${short(a.newAuthority)} close your token account ${short(a.account)}`, note: 'Read from the transaction data. This is a common drain pattern: after it, you no longer control the account or its tokens.' });
    }
    if (ix.instruction === 'Assign' && mine(a.account)) {
      out.push({ classification: 'confirmed', severity: 'high', instruction: ix.index, title: `Reassigns your account ${short(a.account)} to program ${short(a.owner)}`, note: 'Read from the transaction data. The program would control the account and its SOL from then on.' });
    }
    if ((ix.instruction === 'Approve' || ix.instruction === 'ApproveChecked') && mine(a.owner)) {
      const unlimited = a.amount !== null && BigInt(a.amount) === U64_MAX;
      out.push({ classification: 'confirmed', severity: unlimited ? 'medium' : 'low', instruction: ix.index, title: unlimited ? `Makes ${short(a.delegate)} a delegate over the maximum amount of a token account` : `Makes ${short(a.delegate)} a delegate over ${a.amount} base units of a token account`, note: 'Read from the transaction data. The delegate can move up to that amount from the account without asking you again, until you revoke it.' });
    }
    if (ix.instruction === 'CloseAccount' && mine(a.owner) && a.destination && !mine(a.destination)) {
      out.push({ classification: 'confirmed', severity: 'medium', instruction: ix.index, title: `Closes your token account ${short(a.account)} and sends its SOL rent to ${short(a.destination)}`, note: 'Read from the transaction data.' });
    }
    if (!ix.known && ix.programId !== null && ix.programName === null) {
      out.push({ classification: 'confirmed', severity: 'low', instruction: ix.index, title: `Calls program ${short(ix.programId)}, which CUPA cannot decode`, note: 'CUPA does not know what this instruction does. Check it in your wallet or with the project before you sign.' });
    }
  }
  return out;
}

/** What the transaction moves out of the wallet, read from its bytes (not simulated). */
export function solanaOutflows(ixs, wallet = null, accounts = []) {
  const mine = (k) => (wallet ? k === wallet : accounts.some((a) => a.signer && a.key === k));
  const out = [];
  for (const ix of ixs) {
    const a = ix.args;
    if (ix.programId === SYSTEM_PROGRAM && ix.instruction === 'Transfer' && mine(a.from)) out.push({ instruction: ix.index, kind: 'SOL', lamports: a.lamports, to: a.to });
    if (['Transfer', 'TransferChecked'].includes(ix.instruction) && ix.programId !== SYSTEM_PROGRAM && mine(a.owner)) out.push({ instruction: ix.index, kind: 'token', amount: a.amount, decimals: a.decimals ?? null, mint: a.mint ?? null, from: a.source, to: a.destination });
  }
  return out;
}
