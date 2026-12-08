// Solana token accounts and mints, read with jsonParsed RPC (getTokenAccountsByOwner,
// getMultipleAccounts). Shapes verified live against Alchemy Solana mainnet on
// 8 December 2026 (tests/fixtures/solana).
//
// On Solana the equivalent of an ERC-20 approval is a token account delegate:
// the SPL Token and Token-2022 Approve instruction lets the delegate move up to
// delegatedAmount from that one token account. Token-2022 adds a mint-level
// permanent delegate that can move any holder's balance, with no approval at all.
// These normalisers only report what the chain returned. They never score.

export const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
export const TOKEN_2022_PROGRAM = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
export const TOKEN_PROGRAMS = [TOKEN_PROGRAM, TOKEN_2022_PROGRAM];

export const PUBKEY_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const UINT_RE = /^\d{1,30}$/;

const key = (v) => (typeof v === 'string' && PUBKEY_RE.test(v) ? v : null);
const optKey = (v) => (v === null || v === undefined ? null : key(v) ?? undefined);

/**
 * One entry of getTokenAccountsByOwner (jsonParsed).
 * @returns { item } or { skip: 'malformed' | 'unrelated' }
 */
export function normaliseTokenAccount(entry, owner, programId) {
  const pubkey = key(entry?.pubkey);
  const acc = entry?.account;
  const info = acc?.data?.parsed?.info;
  if (!pubkey || acc?.owner !== programId || acc?.data?.parsed?.type !== 'account' || !info) return { skip: 'malformed' };
  if (info.owner !== owner) return { skip: 'unrelated' };
  const mint = key(info.mint);
  const amount = info.tokenAmount?.amount;
  const decimals = info.tokenAmount?.decimals;
  if (!mint || !UINT_RE.test(amount ?? '') || !Number.isInteger(decimals)) return { skip: 'malformed' };
  const delegate = optKey(info.delegate);
  const closeAuthority = optKey(info.closeAuthority);
  if (delegate === undefined || closeAuthority === undefined) return { skip: 'malformed' };
  const delegatedAmount = delegate ? info.delegatedAmount?.amount : null;
  if (delegate && !UINT_RE.test(delegatedAmount ?? '')) return { skip: 'malformed' };
  if (!['initialized', 'frozen'].includes(info.state)) return { skip: 'malformed' };
  return {
    item: {
      tokenAccount: pubkey,
      program: programId === TOKEN_2022_PROGRAM ? 'token-2022' : 'spl-token',
      programId,
      mint,
      owner,
      rawAmount: amount,
      decimals,
      state: info.state,
      isNative: info.isNative === true,
      delegate,
      delegatedAmount,
      closeAuthority,
      extensions: Array.isArray(info.extensions) ? info.extensions.map((e) => e?.extension).filter((e) => typeof e === 'string') : [],
    },
  };
}

// Token-2022 mint extensions that give someone other than the holder power over balances or transfers.
const EXT = {
  permanentDelegate: (s) => ({ permanentDelegate: optKey(s?.delegate) }),
  transferHook: (s) => ({ transferHookProgram: optKey(s?.programId), transferHookAuthority: optKey(s?.authority) }),
  transferFeeConfig: (s) => ({
    transferFeeAuthority: optKey(s?.transferFeeConfigAuthority),
    transferFeeBasisPoints: Number.isInteger(s?.newerTransferFee?.transferFeeBasisPoints) ? s.newerTransferFee.transferFeeBasisPoints : null,
  }),
  mintCloseAuthority: (s) => ({ mintCloseAuthority: optKey(s?.closeAuthority) }),
  defaultAccountState: (s) => ({ defaultAccountState: typeof s?.accountState === 'string' ? s.accountState : null }),
  pausableConfig: (s) => ({ pauseAuthority: optKey(s?.authority), paused: typeof s?.paused === 'boolean' ? s.paused : null }),
};

/** One value of getMultipleAccounts (jsonParsed) for a mint address. */
export function normaliseMint(value, mint) {
  if (value === null) return { mint, status: 'not_found' };
  const info = value?.data?.parsed?.info;
  if (!TOKEN_PROGRAMS.includes(value?.owner) || value?.data?.parsed?.type !== 'mint' || !info || info.isInitialized !== true) return { mint, status: 'malformed' };
  const mintAuthority = optKey(info.mintAuthority);
  const freezeAuthority = optKey(info.freezeAuthority);
  if (mintAuthority === undefined || freezeAuthority === undefined || !Number.isInteger(info.decimals)) return { mint, status: 'malformed' };
  const out = {
    mint,
    status: 'ok',
    program: value.owner === TOKEN_2022_PROGRAM ? 'token-2022' : 'spl-token',
    decimals: info.decimals,
    supply: UINT_RE.test(info.supply ?? '') ? info.supply : null,
    mintAuthority,
    freezeAuthority,
    extensions: [],
    permanentDelegate: null,
    transferHookProgram: null,
    transferHookAuthority: null,
    transferFeeAuthority: null,
    transferFeeBasisPoints: null,
    mintCloseAuthority: null,
    defaultAccountState: null,
    pauseAuthority: null,
    paused: null,
  };
  for (const e of Array.isArray(info.extensions) ? info.extensions : []) {
    if (typeof e?.extension !== 'string') continue;
    out.extensions.push(e.extension);
    if (EXT[e.extension]) {
      const fields = EXT[e.extension](e.state);
      if (Object.values(fields).includes(undefined)) return { mint, status: 'malformed' };
      Object.assign(out, fields);
    }
  }
  return out;
}
