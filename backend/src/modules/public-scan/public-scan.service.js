// Quick scan for visitors without an account (landing page and the Telegram bot). One input on one
// network, run through the same deterministic rules the full assessment uses. Nothing is stored and no
// score is given, so each result says what it rests on. Signed-in users get the full assessment.
// The input can be a wallet, a token or contract address, or a transaction. The scan works out which
// and says so in `kind`:
// - transaction: an EVM hash or a Solana signature, read on-chain through Alchemy on the chosen network.
// - token (Solana): the address is a mint. Its authorities are read on-chain, GoPlus adds its report.
// - contract (EVM): code is deployed at the address. GoPlus token report and address reputation.
// - wallet: everything else. Solana reads token accounts and their mints on-chain; EVM uses GoPlus
//   address reputation and GoPlus's approval index, without reading the chain.
// When the read that tells the kinds apart fails, the address is scanned as a wallet and
// `kindChecked` is false, so the page can say it could not tell.
import { AddressError, normaliseEvmAddress, normaliseSolanaAddress } from '../wallets/address.js';
import { CHECKS, approvalSpenderRisk, heldTokenSecurity, solanaDelegateScan, solanaMintAuthority, solanaTokenDelegate, unavailableListCheck, walletAddressReputation } from '../security/rules.js';
import { summariseEvm, summariseSolana } from '../investigator/tx-lookup.js';
import { ValidationError } from '../../utils/errors.js';

const EVM_ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const EVM_TX = /^0x[0-9a-fA-F]{64}$/;
const SOL_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const SOL_SIG = /^[1-9A-HJ-NP-Za-km-z]{64,88}$/;

// What the pasted text looks like, before any read. null when it is none of the four.
export function inputShape(input) {
  if (typeof input !== 'string') return null;
  if (EVM_ADDRESS.test(input)) return { ecosystem: 'evm', type: 'address' };
  if (EVM_TX.test(input)) return { ecosystem: 'evm', type: 'transaction' };
  if (SOL_ADDRESS.test(input)) return { ecosystem: 'solana', type: 'address' };
  if (SOL_SIG.test(input)) return { ecosystem: 'solana', type: 'transaction' };
  return null;
}

// Solana first, then the EVM networks where GoPlus serves both address reputation and approvals.
export const SCAN_NETWORKS = ['solana-mainnet', 'ethereum', 'base', 'arbitrum', 'bnb-smart-chain', 'polygon', 'monad'];
export const SCAN_MAX_MINTS = 200;
export const SCAN_MAX_ITEMS = 50;

const RANK = { critical: 4, high: 3, medium: 2, low: 1, informational: 0 };
const order = (c) => (c.outcome === 'potential_risk' ? 10 + (RANK[c.severity] ?? 0) : c.status === 'unavailable' ? 1 : 0);

function checkDto(c) {
  return {
    status: c.status,
    outcome: c.outcome,
    severity: c.finding?.severity ?? null,
    title: c.finding?.title ?? null,
    uncertaintyNote: c.finding?.uncertaintyNote ?? null,
    unavailableReason: c.unavailableReason,
  };
}

export function createPublicScanService({ prisma, retrieval, now = () => new Date() }) {
  async function scanSolanaWallet(network, address, kindChecked) {
    const target = [{ network: { id: network.id, ecosystem: 'solana', chainId: null }, address: address.address }];
    const ta = (await retrieval.retrieve(target, 'token_accounts')).networks[0];
    const base = { kind: 'wallet', kindChecked, ecosystem: 'solana', address: address.display, network: { id: network.id, name: network.name }, scannedAt: now().toISOString(), limits: ['no_score', 'read_on_chain', 'no_address_reputation', 'nothing_stored'] };

    const scanCheck = solanaDelegateScan(address.address, ta);
    if (scanCheck.status === 'unavailable') {
      return { ...base, accountList: checkDto(scanCheck), summary: { accounts: 0, delegated: 0, fullBalance: 0, riskyTokens: 0, tokenNotes: 0 }, delegates: [], tokens: [] };
    }
    const items = ta.data.items ?? [];
    const delegates = items
      .filter((a) => (a.delegate && BigInt(a.delegatedAmount ?? '0') > 0n) || (a.closeAuthority && a.closeAuthority !== a.owner))
      .map((a) => {
        const c = solanaTokenDelegate(a.tokenAccount, a, ta);
        return {
          tokenAccount: a.tokenAccount,
          token: { address: a.mint },
          delegate: a.delegate && BigInt(a.delegatedAmount ?? '0') > 0n ? a.delegate : null,
          fullBalance: c.detail?.risks?.includes('delegate_covers_full_balance') === true,
          ...checkDto(c),
        };
      });
    const held = [...new Set(items.filter((a) => a.rawAmount !== '0').map((a) => a.mint))].slice(0, SCAN_MAX_MINTS);
    const mintChecks = held.map((m) => ({ mint: m, c: solanaMintAuthority(m, ta.data.mints?.[m] ?? null, ta, { owner: address.address }) }));
    // Freeze authorities and the like are common on well-known tokens (USDC has one), so only
    // medium and above are listed; the rest are counted.
    const risky = mintChecks.filter(({ c }) => c.outcome === 'confirmed_finding' && RANK[c.finding?.severity] >= RANK.medium);
    const notes = mintChecks.filter(({ c }) => c.outcome === 'confirmed_finding' && RANK[c.finding?.severity] < RANK.medium).length;
    const sev = (d) => RANK[d.severity] ?? -1;
    delegates.sort((a, b) => sev(b) - sev(a));
    return {
      ...base,
      accountList: null,
      summary: { accounts: items.length, delegated: delegates.filter((d) => d.delegate).length, fullBalance: delegates.filter((d) => d.fullBalance).length, riskyTokens: risky.length, tokenNotes: notes },
      delegates: delegates.slice(0, SCAN_MAX_ITEMS),
      tokens: risky.map(({ mint, c }) => ({ token: { address: mint }, ...checkDto(c) })).sort((a, b) => sev(b) - sev(a)).slice(0, SCAN_MAX_ITEMS),
    };
  }

  const netRef = (n) => ({ id: n.id, ecosystem: n.ecosystem, chainId: n.chainId === null ? null : Number(n.chainId) });
  const netDto = (n) => ({ id: n.id, name: n.name });
  const one = async (network, address, capability, params) => (await retrieval.retrieve([{ network: netRef(network), address }], capability, params)).networks[0];

  // A token check from GoPlus on an address someone pasted rather than holds.
  function tokenReport(address, result, ecosystem) {
    const c = heldTokenSecurity(address, result, { ecosystem });
    return {
      ...checkDto(c),
      title: c.finding?.title ? c.finding.title.replace(/^A held token/, 'This token') : null,
      symbol: c.detail?.symbol ?? null,
      name: c.detail?.name ?? null,
      risks: c.detail?.risks ?? [],
    };
  }

  async function scanTransaction(network, hash) {
    const solana = network.ecosystem === 'solana';
    const r = await one(network, hash, solana ? 'solana_tx' : 'tx_receipt', solana ? { signature: hash } : { hash });
    const base = {
      kind: 'transaction',
      kindChecked: true,
      ecosystem: network.ecosystem,
      hash: solana ? hash : hash.toLowerCase(),
      network: netDto(network),
      scannedAt: now().toISOString(),
      limits: ['no_score', 'read_on_chain', 'nothing_stored'],
    };
    if (!r || r.status !== 'available') return { ...base, lookup: { status: 'unavailable', reason: r?.reason ?? 'provider_unavailable' }, facts: [], findings: [] };
    const sum = solana ? summariseSolana(r.data) : summariseEvm(r.data);
    if (!sum.found) return { ...base, lookup: { status: 'not_found', reason: 'transaction_not_found' }, facts: [], findings: [] };
    const { found, confirmed, facts, ...rest } = sum;
    return { ...base, lookup: { status: 'available', reason: null }, ...rest, facts, findings: confirmed };
  }

  async function scanSolanaAddress(network, address) {
    const mintRead = await one(network, address.address, 'mint_info');
    const mint = mintRead?.status === 'available' ? mintRead.data?.mint : null;
    if (mint?.status !== 'ok') return scanSolanaWallet(network, address, mintRead?.status === 'available');
    const sec = await one(network, address.address, 'token_security');
    const authority = solanaMintAuthority(address.address, mint, mintRead, { held: true });
    return {
      kind: 'token',
      kindChecked: true,
      ecosystem: 'solana',
      address: address.display,
      network: netDto(network),
      scannedAt: now().toISOString(),
      mint: {
        program: mint.program,
        decimals: mint.decimals,
        supply: mint.supply,
        mintAuthority: mint.mintAuthority,
        freezeAuthority: mint.freezeAuthority,
        permanentDelegate: mint.permanentDelegate,
        extensions: mint.extensions,
      },
      authority: { ...checkDto(authority), risks: authority.detail?.risks ?? [] },
      report: tokenReport(address.address, sec, 'solana'),
      limits: ['no_score', 'authorities_read_on_chain', 'provider_report_not_verified', 'nothing_stored'],
    };
  }

  async function scanEvmContract(network, address, contract) {
    const [rep, sec] = await Promise.all([one(network, address.address, 'address_security'), one(network, address.address, 'token_security')]);
    return {
      kind: 'contract',
      kindChecked: true,
      ecosystem: 'evm',
      address: address.display,
      network: netDto(network),
      scannedAt: now().toISOString(),
      contract: {
        isToken: contract.decimals !== null && contract.totalSupply !== null,
        decimals: contract.decimals,
        totalSupply: contract.totalSupply,
        proxy: contract.proxy,
        codeBytes: contract.codeBytes,
      },
      reputation: checkDto(walletAddressReputation(address.address, rep)),
      report: tokenReport(address.address, sec, 'evm'),
      limits: ['no_score', 'code_read_on_chain', 'provider_report_not_verified', 'nothing_stored'],
    };
  }

  async function scanEvmWallet(network, address, kindChecked) {
    const [repResult, apprResult] = await Promise.all([one(network, address.address, 'address_security'), one(network, address.address, 'approvals')]);
    const reputation = walletAddressReputation(address.address, repResult);
    let approvals = [];
    let approvalList = null;
    if (!apprResult || apprResult.status === 'unavailable' || !apprResult.data) {
      approvalList = checkDto(unavailableListCheck(CHECKS.approvalSpenderRisk, address.address, apprResult, 'approval_list'));
    } else {
      approvals = (apprResult.data.items ?? []).map((item) => {
        const c = approvalSpenderRisk({ token: item.token.address, spender: item.spender.address }, item, null, apprResult);
        return {
          token: { address: item.token.address, symbol: item.token.symbol },
          spender: { address: item.spender.address, name: item.spender.name },
          unlimited: c.detail?.unlimited === true,
          amountAsReported: item.amountAsReported,
          approvedAt: item.approvedAt,
          ...checkDto(c),
        };
      });
      approvals.sort((a, b) => order(b) - order(a));
    }
    return {
      kind: 'wallet',
      kindChecked,
      ecosystem: 'evm',
      address: address.display,
      network: netDto(network),
      scannedAt: now().toISOString(),
      reputation: checkDto(reputation),
      approvalList,
      summary: {
        approvals: approvals.length,
        flagged: approvals.filter((a) => a.outcome === 'potential_risk').length,
        unlimited: approvals.filter((a) => a.unlimited).length,
      },
      approvals: approvals.slice(0, SCAN_MAX_ITEMS),
      // What this scan does not do, so the page can say it plainly.
      limits: ['no_score', 'allowance_not_read_on_chain', 'provider_index_not_verified', 'nothing_stored'],
    };
  }

  return {
    async scan(networkId, input) {
      if (!SCAN_NETWORKS.includes(networkId)) {
        throw new ValidationError('The quick scan covers Solana, Ethereum, Base, Arbitrum One, BNB Smart Chain, Polygon PoS and Monad.', [{ field: 'networkId', code: 'UNSUPPORTED_NETWORK' }]);
      }
      const solana = networkId === 'solana-mainnet';
      const shape = inputShape(input);
      if (shape?.ecosystem === 'evm' && solana) {
        throw new ValidationError(`That is an EVM ${shape.type === 'transaction' ? 'transaction hash' : 'address'}. Pick an EVM network to scan it.`, [{ field: 'address', code: 'NETWORK_MISMATCH' }]);
      }
      if (shape?.ecosystem === 'solana' && !solana) {
        throw new ValidationError(`That is a Solana ${shape.type === 'transaction' ? 'transaction signature' : 'address'}. Pick Solana to scan it.`, [{ field: 'address', code: 'NETWORK_MISMATCH' }]);
      }
      if (shape?.type === 'transaction') {
        const network = await prisma.network.findUnique({ where: { id: networkId } });
        if (!network || network.ecosystem !== (solana ? 'solana' : 'evm')) throw new ValidationError('The network is not available.', [{ field: 'networkId', code: 'UNSUPPORTED_NETWORK' }]);
        return scanTransaction(network, input);
      }
      let address;
      try {
        address = solana ? normaliseSolanaAddress(input) : normaliseEvmAddress(input);
      } catch (err) {
        if (err instanceof AddressError) throw new ValidationError(err.message, [{ field: 'address', code: err.code }]);
        throw err;
      }
      const network = await prisma.network.findUnique({ where: { id: networkId } });
      if (!network || network.ecosystem !== (solana ? 'solana' : 'evm')) throw new ValidationError('The network is not available.', [{ field: 'networkId', code: 'UNSUPPORTED_NETWORK' }]);
      if (solana) return scanSolanaAddress(network, address);
      const code = await one(network, address.address, 'evm_contract');
      if (code?.status === 'available' && code.data?.isContract === true) return scanEvmContract(network, address, code.data);
      return scanEvmWallet(network, address, code?.status === 'available');
    },
  };
}
