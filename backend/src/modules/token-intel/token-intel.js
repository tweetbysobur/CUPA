// Token and Contract Intelligence (PRD 7.3), pure builders. Nothing here calls a provider or a database.
//
// Sources, named on every row:
//   * "on_chain": read from the chain by CUPA through Alchemy RPC. A fact CUPA verified.
//   * "goplus": reported by GoPlus. Evidence from a provider, a potential risk at most (PRD 8.3).
// A missing, failed or unreadable read is `unavailable` with a reason. It is never "no issue".
import { heldTokenSecurity, solanaMintAuthority } from '../security/rules.js';

export const HOLDER_THRESHOLDS = {
  // Provisional (D-23 style). Chooses only whether a holder concentration is raised as a potential risk.
  singleHolderShare: 0.5,
};

const PROVIDER = { goplus: 'GoPlus', alchemy: 'Alchemy', coingecko: 'CoinGecko' };

// Technical capabilities PRD 7.3 asks for, as GoPlus names them. `risky` is the value that is a concern.
const EVM_CAPABILITIES = [
  { id: 'source_verified', label: 'Source code verified', signal: 'is_open_source', risky: false },
  { id: 'mintable', label: 'Owner can mint new supply', signal: 'is_mintable', risky: true },
  { id: 'pausable', label: 'Transfers can be paused', signal: 'transfer_pausable', risky: true },
  { id: 'blacklist', label: 'Addresses can be blocked', signal: 'is_blacklisted', risky: true },
  { id: 'proxy', label: 'Upgradeable proxy', signal: 'is_proxy', risky: true },
  { id: 'hidden_owner', label: 'Hidden owner', signal: 'hidden_owner', risky: true },
  { id: 'reclaim_ownership', label: 'Ownership can be taken back', signal: 'can_take_back_ownership', risky: true },
  { id: 'balance_change', label: 'Owner can change balances', signal: 'owner_change_balance', risky: true },
  { id: 'honeypot', label: 'Honeypot', signal: 'is_honeypot', risky: true },
  { id: 'cannot_sell', label: 'Holders cannot sell all', signal: 'cannot_sell_all', risky: true },
];
const SOLANA_CAPABILITIES = [
  { id: 'mintable', label: 'New supply can be minted', signal: 'mintable', risky: true },
  { id: 'freezable', label: 'Token accounts can be frozen', signal: 'freezable', risky: true },
  { id: 'closable', label: 'Mint can be closed', signal: 'closable', risky: true },
  { id: 'balance_mutable', label: 'An authority can change balances', signal: 'balance_mutable_authority', risky: true },
  { id: 'metadata_mutable', label: 'Metadata can change', signal: 'metadata_mutable', risky: true },
  { id: 'transfer_hook', label: 'Transfer hook upgradable', signal: 'transfer_hook_upgradable', risky: true },
  { id: 'transfer_fee', label: 'Transfer fee upgradable', signal: 'transfer_fee_upgradable', risky: true },
];

const num = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const isOk = (r) => r && (r.status === 'available' || r.status === 'partial') && r.data;
const unavailableInfo = (r) => ({ status: 'unavailable', reason: r?.reason ?? 'unsupported_capability', providerId: r?.providerId ?? null });

export function capabilityRows(ecosystem, security) {
  const defs = ecosystem === 'solana' ? SOLANA_CAPABILITIES : EVM_CAPABILITIES;
  const byName = new Map((security?.signals ?? []).map((s) => [s.name, s.value]));
  return defs.map((d) => {
    const value = byName.has(d.signal) ? byName.get(d.signal) : null; // unknown stays unknown
    return {
      id: d.id,
      label: d.label,
      value,
      concern: value === null ? null : value === d.risky,
      source: 'goplus',
    };
  });
}

// Holder concentration, from the holder list GoPlus returns. The list is a provider view, so it is evidence.
export function holderConcentration(ecosystem, attrs) {
  const list = Array.isArray(attrs?.holders) ? attrs.holders : null;
  if (!list) return { status: 'unavailable', reason: 'missing_data' };
  const rows = list
    .map((h) => ({
      address: typeof (h.address ?? h.token_account) === 'string' ? (h.address ?? h.token_account) : null,
      percent: num(h.percent),
      isContract: h.is_contract === 1 || h.is_contract === '1' ? true : h.is_contract === 0 || h.is_contract === '0' ? false : null,
      isLocked: h.is_locked === 1 || h.is_locked === '1' ? true : h.is_locked === 0 || h.is_locked === '0' ? false : null,
    }))
    .filter((h) => h.address && h.percent !== null && h.percent >= 0 && h.percent <= 1);
  if (rows.length === 0) return { status: 'unavailable', reason: 'missing_data' };
  const top = rows.slice(0, 10);
  return {
    status: 'available',
    source: 'goplus',
    holderCount: num(attrs.holder_count),
    listed: rows.length,
    topTenShare: Math.round(top.reduce((s, h) => s + h.percent, 0) * 10000) / 10000,
    top,
  };
}

// Liquidity reported by GoPlus for the pools it knows. Sum of the numbers it gives. Not a price.
export function liquidity(ecosystem, attrs) {
  const dex = Array.isArray(attrs?.dex) ? attrs.dex : null;
  if (!dex) return { status: 'unavailable', reason: 'missing_data' };
  const pools = dex.map((d) => ({
    name: typeof (d.name ?? d.dex_name) === 'string' ? (d.name ?? d.dex_name) : null,
    pair: typeof d.pair === 'string' ? d.pair : null,
    liquidityUsd: num(d.liquidity ?? d.tvl),
  }));
  const priced = pools.filter((p) => p.liquidityUsd !== null);
  return {
    status: pools.length ? 'available' : 'unavailable',
    reason: pools.length ? null : 'missing_data',
    source: 'goplus',
    pools,
    totalLiquidityUsd: priced.length ? Math.round(priced.reduce((s, p) => s + p.liquidityUsd, 0) * 100) / 100 : null,
    poolsWithoutLiquidity: pools.length - priced.length,
  };
}

const check = (id, label, outcome, extra = {}) => ({ id, label, outcome, severity: null, confidence: null, title: null, source: null, reason: null, uncertaintyNote: null, retrievedAt: null, ...extra });

const lookupTitle = (title, symbol) => (typeof title === 'string' ? title.replace(/^A held token:/, `${symbol ?? 'This token'}:`) : title);

function fromRule(rule, id, label, source, retrievedAt, symbol = null) {
  if (rule.status === 'unavailable') return check(id, label, 'unavailable', { source, reason: rule.unavailableReason, retrievedAt: rule.retrievedAt ?? retrievedAt });
  return check(id, label, rule.outcome, {
    severity: rule.finding?.severity ?? null,
    confidence: rule.confidence ?? null,
    title: lookupTitle(rule.finding?.title ?? null, symbol),
    uncertaintyNote: rule.finding?.uncertaintyNote ?? null,
    source,
    retrievedAt: rule.retrievedAt ?? retrievedAt,
  });
}

// EVM on-chain facts. `result` is one retrieval entry for the evm_contract capability.
export function evmContractChecks(result) {
  const label = 'Contract deployed and proxy status';
  if (!isOk(result)) return [check('evm_contract', label, 'unavailable', { source: 'on_chain', reason: result?.reason ?? 'unsupported_capability' })];
  const d = result.data;
  const at = result.retrievedAt;
  if (!d.isContract) {
    return [check('evm_contract', label, 'confirmed_finding', {
      severity: 'high',
      confidence: 'high',
      source: 'on_chain',
      retrievedAt: at,
      title: d.delegatedTo
        ? `This is an ordinary account that delegates its code to ${d.delegatedTo} (EIP-7702). It is not a deployed token contract.`
        : 'No contract code is deployed at this address on this network, so it is not a token contract here.',
    })];
  }
  if (d.proxy) {
    const kind = d.proxy.kind === 'eip1167' ? 'a fixed minimal proxy (EIP-1167)' : d.proxy.kind === 'legacy_slot' ? 'an upgradeable proxy (OpenZeppelin implementation slot)' : 'an upgradeable proxy (EIP-1967)';
    return [check('evm_contract', label, 'confirmed_finding', {
      severity: d.proxy.kind === 'eip1167' ? 'low' : 'medium',
      confidence: 'high',
      source: 'on_chain',
      retrievedAt: at,
      title: d.proxy.kind === 'eip1167'
        ? `The contract is ${kind} that forwards to ${d.proxy.implementation}.`
        : `The contract is ${kind}. Whoever controls the upgrade can change its code, now pointing to ${d.proxy.implementation}.`,
    })];
  }
  return [check('evm_contract', label, 'no_issue_detected', { confidence: 'medium', source: 'on_chain', retrievedAt: at, title: 'Code is deployed. No EIP-1167 bytecode, EIP-1967 slot or OpenZeppelin slot proxy was found. Other proxy designs would not be detected.' })];
}

export function holderCheck(h, retrievedAt) {
  const label = 'Holder concentration';
  if (h.status !== 'available') return check('holders', label, 'unavailable', { source: 'goplus', reason: h.reason });
  const big = h.top.find((x) => x.percent >= HOLDER_THRESHOLDS.singleHolderShare && x.isContract !== true && x.isLocked !== true);
  if (big) {
    return check('holders', label, 'potential_risk', {
      severity: 'medium',
      confidence: 'low',
      source: 'goplus',
      retrievedAt,
      title: `One holder is listed with ${(big.percent * 100).toFixed(1)}% of the supply.`,
      uncertaintyNote: 'From the holder list GoPlus returns. CUPA has not verified it, and the holder may be an exchange or a custodian.',
    });
  }
  return check('holders', label, 'no_issue_detected', { confidence: 'low', source: 'goplus', retrievedAt, title: `No single listed holder, outside contracts and locked tokens, has ${HOLDER_THRESHOLDS.singleHolderShare * 100}% or more.` });
}

/**
 * Builds the lookup answer from three retrieval entries (each: { status, reason, providerId, retrievedAt, data }).
 *   security: token_security (GoPlus)
 *   chain: evm_contract (EVM) or mint_info (Solana), both Alchemy
 */
// Market price and market cap from CoinGecko. Informational. Never security evidence and never a score input.
// A missing figure is null, never zero. No result is unavailable with the provider's reason.
export function marketSection(market) {
  if (!market || market.status === 'unavailable' || !market.data) {
    const reason = market?.reason ?? 'unsupported_capability';
    return { status: 'unavailable', reason, source: market?.providerId ? 'coingecko' : null, note: reason === 'missing_data' ? 'CoinGecko has no market data for this token.' : null };
  }
  const d = market.data;
  return {
    status: 'available',
    source: 'coingecko',
    priceSource: d.source,
    priceUsd: d.priceUsd,
    marketCapUsd: d.marketCapUsd,
    marketCapBasis: d.marketCapUsd === null ? null : d.marketCapBasis,
    fullyDilutedValueUsd: d.fullyDilutedValueUsd,
    marketCapRank: d.marketCapRank,
    coinId: d.coinId,
    // The provider's own time when it gives one. Otherwise only the time CUPA read it.
    providerUpdatedAt: d.lastUpdatedAt,
    retrievedAt: market.retrievedAt,
  };
}

export function buildTokenLookup({ network, address, security, chain, market, now = () => new Date() }) {
  const eco = network.ecosystem;
  const sec = isOk(security) ? security.data : null;
  const attrs = sec?.attributes ?? {};
  const checks = [];

  // Provider flags: one overall check, classified by the same rule the wallet scan uses.
  const flagRule = heldTokenSecurity(address, security, { ecosystem: eco });
  const symbolOf = typeof attrs.token_symbol === 'string' ? attrs.token_symbol : (typeof attrs.metadata?.symbol === 'string' ? attrs.metadata.symbol : null);
  checks.push(fromRule(flagRule, 'provider_flags', 'Provider risk flags', 'goplus', security?.retrievedAt ?? null, symbolOf));

  if (eco === 'evm') {
    const evmChecks = evmContractChecks(chain);
    // GoPlus says proxy, the on-chain patterns found none: keep the provider's claim as a potential risk.
    const claimsProxy = (sec?.signals ?? []).some((x) => x.name === 'is_proxy' && x.value === true);
    if (claimsProxy && evmChecks[0].outcome === 'no_issue_detected') {
      evmChecks[0] = { ...evmChecks[0], outcome: 'potential_risk', severity: 'low', confidence: 'low', title: 'GoPlus reports this contract is a proxy, but CUPA did not find a known proxy pattern on-chain.', uncertaintyNote: 'The proxy may use a design CUPA does not check. Treat its code as changeable until you know otherwise.' };
    }
    checks.push(...evmChecks);
  } else {
    const info = isOk(chain) ? chain.data : null;
    const rule = solanaMintAuthority(address, info?.mint ?? null, chain && info ? { ...chain, data: { slot: info.slot } } : chain, { held: true });
    checks.push(fromRule(rule, 'solana_mint', 'Mint authorities and extensions', 'on_chain', chain?.retrievedAt ?? null));
  }

  const holders = holderConcentration(eco, attrs);
  const liq = liquidity(eco, attrs);
  checks.push(holderCheck(holders, security?.retrievedAt ?? null));

  const mint = isOk(chain) && eco === 'solana' && chain.data.mint?.status === 'ok' ? chain.data.mint : null;
  const evm = isOk(chain) && eco === 'evm' ? chain.data : null;
  const capabilities = capabilityRows(eco, sec).map((c) => {
    // On Solana the chain is the authority for who can mint and freeze.
    if (mint && c.id === 'mintable') return { ...c, value: mint.mintAuthority !== null, concern: mint.mintAuthority !== null, source: 'on_chain' };
    if (mint && c.id === 'freezable') return { ...c, value: mint.freezeAuthority !== null, concern: mint.freezeAuthority !== null, source: 'on_chain' };
    return c;
  });
  // On Solana the chain read is the authority for mint, freeze and the Token-2022 extensions.
  const onChain = eco === 'solana'
    ? (mint
      ? { status: 'available', source: 'on_chain', slot: chain.data.slot, program: mint.program, decimals: mint.decimals, supply: mint.supply, mintAuthority: mint.mintAuthority, freezeAuthority: mint.freezeAuthority, extensions: mint.extensions, permanentDelegate: mint.permanentDelegate, transferFeeBasisPoints: mint.transferFeeBasisPoints, paused: mint.paused }
      : isOk(chain) ? { status: 'unavailable', reason: chain.data.mint?.status === 'not_found' ? 'missing_data' : 'invalid_response', note: chain.data.mint?.status === 'not_found' ? 'No account exists at this address on Solana mainnet.' : 'The account is not a readable SPL Token or Token-2022 mint.' } : unavailableInfo(chain))
    : (evm ? { status: 'available', source: 'on_chain', blockRef: evm.blockRef, isContract: evm.isContract, delegatedTo: evm.delegatedTo ?? null, codeBytes: evm.codeBytes, proxy: evm.proxy, decimals: evm.decimals, totalSupply: evm.totalSupply } : unavailableInfo(chain));

  const identity = {
    name: typeof attrs.token_name === 'string' ? attrs.token_name : (typeof attrs.metadata?.name === 'string' ? attrs.metadata.name : null),
    symbol: typeof attrs.token_symbol === 'string' ? attrs.token_symbol : (typeof attrs.metadata?.symbol === 'string' ? attrs.metadata.symbol : null),
    decimals: onChain.status === 'available' ? onChain.decimals ?? null : null,
    totalSupply: onChain.status === 'available' ? (eco === 'solana' ? onChain.supply : onChain.totalSupply) ?? null : (typeof attrs.total_supply === 'string' ? attrs.total_supply : null),
    nameSource: sec ? 'goplus' : null,
    supplySource: onChain.status === 'available' ? 'on_chain' : (sec ? 'goplus' : null),
    ownerAddress: eco === 'evm' && typeof attrs.owner_address === 'string' && attrs.owner_address ? attrs.owner_address : null,
    creatorAddress: eco === 'evm' && typeof attrs.creator_address === 'string' && attrs.creator_address ? attrs.creator_address : null,
  };

  // What the lookup does not cover, so absence is never read as safety.
  const notCovered = [
    { id: 'contract_analysis', reason: 'unsupported_capability', text: 'CUPA does not run its own code analysis of the contract. Verified source is a GoPlus signal only.' },
  ];

  const sourcesAvailable = [isOk(security) ? 'goplus' : null, isOk(chain) ? 'on_chain' : null].filter(Boolean);
  const outcomes = { confirmed_finding: 0, potential_risk: 0, no_issue_detected: 0, unavailable: 0 };
  for (const c of checks) outcomes[c.outcome] += 1;

  return {
    networkId: network.id,
    ecosystem: eco,
    address,
    asOf: now().toISOString(),
    status: sourcesAvailable.length === 2 ? 'complete' : sourcesAvailable.length === 1 ? 'partial' : 'unavailable',
    identity,
    onChain,
    security: isOk(security) ? { status: security.status, source: 'goplus', retrievedAt: security.retrievedAt, unrecognisedSignals: Object.keys(sec.unrecognised ?? {}).length } : unavailableInfo(security),
    capabilities,
    holders,
    liquidity: liq,
    market: marketSection(market),
    checks,
    outcomes,
    notCovered,
    providers: { market: PROVIDER[market?.providerId] ?? market?.providerId ?? null, security: PROVIDER[security?.providerId] ?? security?.providerId ?? null, chain: PROVIDER[chain?.providerId] ?? chain?.providerId ?? null },
  };
}
