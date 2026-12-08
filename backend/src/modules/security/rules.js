// Deterministic check rules, version 1 (Phase 5, DATABASE_SCHEMA.md 8.2 and 8.3).
//
// Each rule turns one provider result into one check record. Rules are pure:
// the same input always gives the same output, and nothing here calls a
// provider, a database or a model.
//
// Classes (PRD 8.3):
//   * Provider-reported flags are external evidence. They give a potential
//     risk with an uncertainty note, never a confirmed finding.
//   * A confirmed finding needs a fact CUPA verified itself. The Solana token
//     account and mint rules read delegates and authorities directly from the
//     chain, so they give confirmed findings. Provider-flag rules never do.
//   * A failed, missing or unreadable result is an unavailable check with a
//     reason. It never produces `no_issue_detected`.
//   * `no_issue_detected` needs a completed result with at least one known
//     signal and no risk signal.

export const CHECKS = {
  walletAddressReputation: { id: 'wallet_address_reputation', version: 1 },
  approvalSpenderRisk: { id: 'approval_spender_risk', version: 1 },
  heldTokenSecurity: { id: 'held_token_security', version: 1 },
  solanaTokenDelegate: { id: 'solana_token_delegate', version: 1 },
  solanaMintAuthority: { id: 'solana_mint_authority', version: 1 },
};

const PROVIDER_NAMES = { goplus: 'GoPlus', coingecko: 'CoinGecko', alchemy: 'Alchemy' };
const providerName = (id) => PROVIDER_NAMES[id] ?? id ?? 'the provider';
// 2^255: any allowance at or above this is treated as unlimited.
const UNLIMITED = 2n ** 255n;

// Retrieval reasons map one to one onto the check's unavailable_reason enum.
const REASONS = new Set([
  'unsupported_network', 'unsupported_asset', 'unsupported_capability', 'provider_timeout', 'provider_error',
  'rate_limited', 'invalid_response', 'missing_data', 'stale_data', 'incomplete_indexing',
]);
const reasonOf = (r) => (REASONS.has(r?.reason) ? r.reason : 'provider_error');

function unavailable(check, target, result, detail = {}) {
  return {
    checkId: check.id,
    checkVersion: check.version,
    targetType: target.type,
    targetRef: target.ref,
    status: 'unavailable',
    outcome: null,
    unavailableReason: reasonOf(result),
    confidence: null,
    retrievedAt: result?.retrievedAt ?? null,
    providerId: result?.providerId ?? null,
    detail,
  };
}

function completed(check, target, result, { outcome, confidence, severity = null, title = null, uncertaintyNote = null, detail = {} }) {
  return {
    checkId: check.id,
    checkVersion: check.version,
    targetType: target.type,
    targetRef: target.ref,
    status: 'completed',
    outcome,
    unavailableReason: null,
    confidence,
    retrievedAt: result?.retrievedAt ?? null,
    providerId: result?.providerId ?? null,
    finding: outcome === 'no_issue_detected' ? null : { severity, title, uncertaintyNote },
    detail,
  };
}

const SEVERITY_ORDER = ['informational', 'low', 'medium', 'high', 'critical'];
const worst = (list) => list.reduce((a, b) => (SEVERITY_ORDER.indexOf(b) > SEVERITY_ORDER.indexOf(a) ? b : a), 'informational');

// --- wallet_address_reputation ------------------------------------------------

// GoPlus address flags and the severity CUPA gives each when it is reported.
// `contract_address` describes the address type, not a risk, so it is not scored.
export const ADDRESS_FLAG_SEVERITY = {
  sanctioned: 'critical',
  stealing_attack: 'high',
  phishing_activities: 'high',
  cybercrime: 'high',
  money_laundering: 'high',
  financial_crime: 'high',
  blackmail_activities: 'high',
  darkweb_transactions: 'high',
  honeypot_related_address: 'medium',
  malicious_mining_activities: 'medium',
  fake_kyc: 'medium',
  blacklist_doubt: 'medium',
  mixer: 'medium',
  fake_token: 'medium',
  fake_standard_interface: 'medium',
  reinit: 'low',
  gas_abuse: 'low',
};

export function walletAddressReputation(address, result) {
  const check = CHECKS.walletAddressReputation;
  const target = { type: 'wallet', ref: address };
  if (!result || result.status === 'unavailable' || !result.data) return unavailable(check, target, result);
  const signals = (result.data.signals ?? []).filter((s) => s.name in ADDRESS_FLAG_SEVERITY);
  const flagged = signals.filter((s) => s.value === true).map((s) => s.name);
  const known = signals.filter((s) => s.value !== null);
  const unknown = signals.filter((s) => s.value === null).map((s) => s.name);
  const sources = result.data.dataSources ?? [];
  if (known.length === 0) return unavailable(check, target, { ...result, reason: 'missing_data' }, { unknownSignals: unknown });
  const detail = { flagged, unknownSignals: unknown, dataSources: sources };
  if (flagged.length === 0) return completed(check, target, result, { outcome: 'no_issue_detected', confidence: 'medium', detail });
  const who = providerName(result.providerId);
  return completed(check, target, result, {
    outcome: 'potential_risk',
    confidence: sources.length ? 'medium' : 'low',
    severity: worst(flagged.map((f) => ADDRESS_FLAG_SEVERITY[f])),
    title: `${who} reports this address for ${flagged.map((f) => f.replaceAll('_', ' ')).join(', ')}`,
    uncertaintyNote: `Reported by ${who}${sources.length ? ` from ${sources.join(', ')}` : ''}. CUPA has not independently confirmed it.`,
    detail,
  });
}

// --- approval_spender_risk ----------------------------------------------------

export const approvalRef = (token, spender) => `${token.toLowerCase()}|${spender.toLowerCase()}`;
const sig = (list, name) => list?.find((s) => s.name === name)?.value ?? null;

/**
 * One approval as GoPlus listed it, plus the on-chain allowance read when available.
 * @param item       normalised GoPlus approval item, or null when GoPlus no longer lists it
 * @param allowance  { status, rawAllowance, blockRef, providerId, retrievedAt } or null
 */
export function approvalSpenderRisk({ token, spender }, item, allowance, approvalsResult) {
  const check = CHECKS.approvalSpenderRisk;
  const target = { type: 'approval', ref: approvalRef(token, spender) };
  const onChain = allowance?.status === 'available' && allowance.rawAllowance !== null && allowance.rawAllowance !== undefined ? BigInt(allowance.rawAllowance) : null;
  const chainDetail = onChain === null ? { allowanceVerified: false } : { allowanceVerified: true, allowance: onChain.toString(), blockRef: allowance.blockRef };

  // A zero allowance read on-chain is a fact: the approval is no longer active.
  if (onChain === 0n) {
    return completed(check, target, allowance, { outcome: 'no_issue_detected', confidence: 'high', detail: { ...chainDetail, reason: 'allowance_zero' } });
  }
  if (!item) {
    // The provider failed, or no longer lists it, and the chain was not read as zero: not known.
    if (!approvalsResult || approvalsResult.status === 'unavailable') return unavailable(check, target, approvalsResult, chainDetail);
    return unavailable(check, target, { ...approvalsResult, reason: 'missing_data' }, { ...chainDetail, note: 'No longer listed by the provider.' });
  }

  const risks = [];
  if (sig(item.spender.signals, 'doubt_list') === true) risks.push(['spender_on_doubt_list', 'high']);
  if (item.spender.maliciousBehavior.length > 0) risks.push(['spender_malicious_behavior', 'high']);
  if (sig(item.token.signals, 'malicious_address') === true) risks.push(['token_flagged_malicious', 'high']);
  if (sig(item.spender.signals, 'is_contract') === false) risks.push(['spender_not_a_contract', 'medium']);
  const unlimited = item.amountAsReported === 'Unlimited' || (onChain !== null && onChain >= UNLIMITED);
  if (unlimited && sig(item.spender.signals, 'is_open_source') === false) risks.push(['unlimited_to_unverified_contract', 'low']);

  const known = ['doubt_list', 'is_contract', 'is_open_source'].some((n) => sig(item.spender.signals, n) !== null);
  const detail = {
    ...chainDetail,
    risks: risks.map(([r]) => r),
    unlimited,
    amountAsReported: item.amountAsReported,
    spenderName: item.spender.name,
    tokenSymbol: item.token.symbol,
    maliciousBehavior: [...item.spender.maliciousBehavior],
  };
  if (risks.length === 0) {
    if (!known) return unavailable(check, target, { ...approvalsResult, reason: 'missing_data' }, detail);
    return completed(check, target, approvalsResult, { outcome: 'no_issue_detected', confidence: onChain === null ? 'low' : 'medium', detail });
  }
  const who = providerName(approvalsResult?.providerId);
  const spenderLabel = item.spender.name ?? spender;
  const reasons = {
    spender_on_doubt_list: `${who} lists the spender as doubtful`,
    spender_malicious_behavior: `${who} reports malicious behaviour by the spender`,
    token_flagged_malicious: `${who} flags the token as malicious`,
    spender_not_a_contract: 'the spender is not a contract',
    unlimited_to_unverified_contract: 'the approval is unlimited and the spender contract is not verified',
  };
  return completed(check, target, approvalsResult, {
    outcome: 'potential_risk',
    confidence: onChain === null ? 'low' : 'medium',
    severity: worst(risks.map(([, s]) => s)),
    title: `Approval of ${item.token.symbol ?? token} to ${spenderLabel}: ${risks.map(([r]) => reasons[r]).join('; ')}`,
    uncertaintyNote:
      onChain === null
        ? `Based on ${who}'s approval index. The allowance was not read on-chain, so CUPA has not confirmed the approval is still active.`
        : `The allowance is active on-chain. The risk signals come from ${who} and are not independently confirmed.`,
    detail,
  });
}

// --- held_token_security ------------------------------------------------------

export const EVM_TOKEN_FLAG_SEVERITY = {
  is_honeypot: 'high',
  cannot_sell_all: 'high',
  is_airdrop_scam: 'high',
  owner_change_balance: 'high',
  hidden_owner: 'medium',
  can_take_back_ownership: 'medium',
  selfdestruct: 'medium',
  transfer_pausable: 'medium',
  slippage_modifiable: 'medium',
  is_blacklisted: 'low',
  trading_cooldown: 'low',
};
export const SOLANA_TOKEN_FLAG_SEVERITY = {
  balance_mutable_authority: 'high',
  freezable: 'medium',
  closable: 'medium',
  transfer_hook_upgradable: 'medium',
  transfer_fee_upgradable: 'low',
};
const HIGH_TAX = 0.5;

export function heldTokenSecurity(token, result, { ecosystem }) {
  const check = CHECKS.heldTokenSecurity;
  const target = { type: 'token', ref: ecosystem === 'evm' ? token.toLowerCase() : token };
  if (!result || result.status === 'unavailable' || !result.data) return unavailable(check, target, result);
  const table = ecosystem === 'solana' ? SOLANA_TOKEN_FLAG_SEVERITY : EVM_TOKEN_FLAG_SEVERITY;
  const signals = (result.data.signals ?? []).filter((s) => s.name in table);
  const risks = signals.filter((s) => s.value === true).map((s) => [s.name, table[s.name]]);
  const attrs = result.data.attributes ?? {};
  for (const tax of ['buy_tax', 'sell_tax']) {
    const v = Number(attrs[tax]);
    if (attrs[tax] !== null && attrs[tax] !== undefined && attrs[tax] !== '' && Number.isFinite(v) && v >= HIGH_TAX) risks.push([`high_${tax}`, 'medium']);
  }
  const known = signals.filter((s) => s.value !== null);
  const unknown = signals.filter((s) => s.value === null).map((s) => s.name);
  const detail = {
    risks: risks.map(([r]) => r),
    unknownSignals: unknown,
    symbol: typeof attrs.token_symbol === 'string' ? attrs.token_symbol : null,
    name: typeof attrs.token_name === 'string' ? attrs.token_name : null,
  };
  if (known.length === 0 && risks.length === 0) return unavailable(check, target, { ...result, reason: 'missing_data' }, detail);
  if (risks.length === 0) return completed(check, target, result, { outcome: 'no_issue_detected', confidence: 'medium', detail });
  const who = providerName(result.providerId);
  return completed(check, target, result, {
    outcome: 'potential_risk',
    confidence: 'medium',
    severity: worst(risks.map(([, s]) => s)),
    title: `${detail.symbol ?? 'A held token'}: ${who} reports ${risks.map(([r]) => r.replaceAll('_', ' ')).join(', ')}`,
    uncertaintyNote: `Reported by ${who} from its contract analysis. CUPA has not independently confirmed it.`,
    detail,
  });
}

// A whole provider list (approvals, token inventory) was unavailable: one unavailable check for the wallet.
export function unavailableListCheck(check, address, result, scope) {
  return unavailable(check, { type: 'wallet', ref: address }, result, { scope });
}

// --- solana_token_delegate ----------------------------------------------------
//
// One check per token account. Input is the normalised account from
// solana-token.js, read at finalized commitment, or null when the account no
// longer exists in a complete read (closed accounts carry no delegate).

const short = (k) => `${k.slice(0, 4)}…${k.slice(-4)}`;

export function solanaTokenDelegate(tokenAccount, account, result, { mintSymbol = null } = {}) {
  const check = CHECKS.solanaTokenDelegate;
  const target = { type: 'token_account', ref: tokenAccount };
  if (!result || result.status === 'unavailable' || !result.data) return unavailable(check, target, result);
  const slot = result.data.slot ?? null;
  if (!account) {
    if (result.data.complete !== true) return unavailable(check, target, { ...result, reason: 'missing_data' }, { slot });
    return completed(check, target, result, { outcome: 'no_issue_detected', confidence: 'high', detail: { reason: 'account_closed', slot } });
  }
  const detail = {
    slot,
    mint: account.mint,
    program: account.program,
    owner: account.owner,
    rawAmount: account.rawAmount,
    decimals: account.decimals,
    state: account.state,
    delegate: account.delegate,
    delegatedAmount: account.delegatedAmount,
    closeAuthority: account.closeAuthority,
    symbol: mintSymbol,
    risks: [],
  };
  const risks = [];
  const delegated = account.delegate ? BigInt(account.delegatedAmount ?? '0') : 0n;
  if (account.delegate && delegated > 0n) {
    const full = delegated >= BigInt(account.rawAmount);
    risks.push([full ? 'delegate_covers_full_balance' : 'delegate_covers_part_of_balance', full ? 'medium' : 'low']);
  }
  if (account.closeAuthority && account.closeAuthority !== account.owner) risks.push(['close_authority_not_owner', 'low']);
  detail.risks = risks.map(([r]) => r);
  if (!risks.length) return completed(check, target, result, { outcome: 'no_issue_detected', confidence: 'high', detail });
  const label = mintSymbol ?? short(account.mint);
  const parts = [];
  if (account.delegate && delegated > 0n) parts.push(`${short(account.delegate)} can transfer ${detail.risks[0] === 'delegate_covers_full_balance' ? 'your whole balance' : 'part of your balance'} without asking you again`);
  if (detail.risks.includes('close_authority_not_owner')) parts.push(`${short(account.closeAuthority)} can close the account`);
  return completed(check, target, result, {
    outcome: 'confirmed_finding',
    confidence: 'high',
    severity: worst(risks.map(([, sev]) => sev)),
    title: `${label} token account ${short(tokenAccount)}: ${parts.join(', and ')}`,
    uncertaintyNote: null,
    detail,
  });
}

// --- solana_mint_authority ----------------------------------------------------
//
// One check per held mint. Facts read from the mint account: who can freeze
// holders, move their balance (Token-2022 permanent delegate), change transfer
// rules or pause transfers. Mint authority (supply inflation) is recorded in
// detail but not scored: it does not let anyone touch the holder's balance.

export function solanaMintAuthority(mint, mintInfo, result, { held = true, owner = null } = {}) {
  const check = CHECKS.solanaMintAuthority;
  const target = { type: 'token', ref: mint };
  if (!result || result.status === 'unavailable' || !result.data) return unavailable(check, target, result);
  if (!held) return completed(check, target, result, { outcome: 'no_issue_detected', confidence: 'high', detail: { reason: 'not_held', slot: result.data.slot ?? null } });
  if (!mintInfo || mintInfo.status !== 'ok') return unavailable(check, target, { ...result, reason: mintInfo?.status === 'not_found' ? 'missing_data' : 'invalid_response' }, { mintStatus: mintInfo?.status ?? 'missing' });
  const risks = [];
  if (mintInfo.permanentDelegate && mintInfo.permanentDelegate !== owner) risks.push(['permanent_delegate', 'high']);
  if (mintInfo.freezeAuthority) risks.push(['freeze_authority', 'low']);
  if (mintInfo.transferHookProgram && mintInfo.transferHookAuthority) risks.push(['transfer_hook_upgradable', 'low']);
  if (mintInfo.transferFeeAuthority) risks.push(['transfer_fee_changeable', 'low']);
  if (mintInfo.pauseAuthority) risks.push([mintInfo.paused ? 'transfers_paused' : 'transfers_pausable', mintInfo.paused ? 'medium' : 'low']);
  if (mintInfo.defaultAccountState === 'frozen') risks.push(['new_accounts_frozen', 'low']);
  const detail = { ...mintInfo, slot: result.data.slot ?? null, risks: risks.map(([r]) => r) };
  delete detail.status;
  if (!risks.length) return completed(check, target, result, { outcome: 'no_issue_detected', confidence: 'high', detail });
  const reasons = {
    permanent_delegate: `${mintInfo.permanentDelegate && short(mintInfo.permanentDelegate)} is a permanent delegate and can move any holder's balance`,
    freeze_authority: 'the freeze authority can freeze your token account',
    transfer_hook_upgradable: 'transfers run a hook program whose authority can change it',
    transfer_fee_changeable: 'the transfer fee can be changed',
    transfers_pausable: 'transfers can be paused',
    transfers_paused: 'transfers are paused',
    new_accounts_frozen: 'new token accounts start frozen',
  };
  return completed(check, target, result, {
    outcome: 'confirmed_finding',
    confidence: 'high',
    severity: worst(risks.map(([, sev]) => sev)),
    title: `Mint ${short(mint)}: ${risks.map(([r]) => reasons[r]).join('; ')}`,
    uncertaintyNote: null,
    detail,
  });
}

// The whole token account read completed: a wallet-level record of how many
// accounts were read and how many carry a delegate, so a Solana wallet with no
// delegate shows a completed check rather than nothing.
export function solanaDelegateScan(address, result) {
  const check = CHECKS.solanaTokenDelegate;
  const target = { type: 'wallet', ref: address };
  if (!result || result.status === 'unavailable' || !result.data) return unavailable(check, target, result, { scope: 'token_accounts' });
  if (result.data.complete !== true) return unavailable(check, target, { ...result, reason: 'missing_data' }, { scope: 'token_accounts', malformedRows: result.data.malformedRows });
  const items = result.data.items ?? [];
  const detail = { scope: 'token_accounts', slot: result.data.slot ?? null, accounts: items.length, delegated: items.filter((a) => a.delegate && BigInt(a.delegatedAmount ?? '0') > 0n).length };
  return completed(check, target, result, { outcome: 'no_issue_detected', confidence: 'high', detail });
}

export const findingKey = (c, networkId) => `${c.checkId}:${networkId}:${c.targetRef}`;
