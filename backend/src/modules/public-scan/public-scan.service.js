// Quick scan for visitors without an account (landing page and the Telegram bot). One address on one
// network, run through the same deterministic rules the full assessment uses. Nothing is stored and no
// score is given, so each result says what it rests on. Signed-in users get the full assessment.
// - Solana (CUPA's main chain): token accounts and their mints, read on-chain through Alchemy. Delegates
//   are Solana's approvals; mint authorities show who can freeze or move a held token.
// - EVM: GoPlus address reputation and GoPlus's approval index. The chain is not read.
import { AddressError, normaliseEvmAddress, normaliseSolanaAddress } from '../wallets/address.js';
import { CHECKS, approvalSpenderRisk, solanaDelegateScan, solanaMintAuthority, solanaTokenDelegate, unavailableListCheck, walletAddressReputation } from '../security/rules.js';
import { ValidationError } from '../../utils/errors.js';

// Solana first, then the EVM networks where GoPlus serves both address reputation and approvals.
export const SCAN_NETWORKS = ['solana-mainnet', 'ethereum', 'base', 'arbitrum', 'bnb-smart-chain', 'polygon'];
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
  async function scanSolana(rawAddress) {
    let address;
    try {
      address = normaliseSolanaAddress(rawAddress);
    } catch (err) {
      if (err instanceof AddressError) throw new ValidationError(err.message, [{ field: 'address', code: err.code }]);
      throw err;
    }
    const network = await prisma.network.findUnique({ where: { id: 'solana-mainnet' } });
    if (!network || network.ecosystem !== 'solana') throw new ValidationError('The network is not available.', [{ field: 'networkId', code: 'UNSUPPORTED_NETWORK' }]);
    const target = [{ network: { id: network.id, ecosystem: 'solana', chainId: null }, address: address.address }];
    const ta = (await retrieval.retrieve(target, 'token_accounts')).networks[0];
    const base = { ecosystem: 'solana', address: address.display, network: { id: network.id, name: network.name }, scannedAt: now().toISOString(), limits: ['no_score', 'read_on_chain', 'no_address_reputation', 'nothing_stored'] };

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

  return {
    async scan(networkId, rawAddress) {
      if (!SCAN_NETWORKS.includes(networkId)) {
        throw new ValidationError('The quick scan covers Solana, Ethereum, Base, Arbitrum One, BNB Smart Chain and Polygon PoS.', [{ field: 'networkId', code: 'UNSUPPORTED_NETWORK' }]);
      }
      if (networkId === 'solana-mainnet') return scanSolana(rawAddress);
      let address;
      try {
        address = normaliseEvmAddress(rawAddress);
      } catch (err) {
        if (err instanceof AddressError) throw new ValidationError(err.message, [{ field: 'address', code: err.code }]);
        throw err;
      }
      const network = await prisma.network.findUnique({ where: { id: networkId } });
      if (!network || network.ecosystem !== 'evm') throw new ValidationError('The network is not available.', [{ field: 'networkId', code: 'UNSUPPORTED_NETWORK' }]);

      const target = [{ network: { id: network.id, ecosystem: 'evm', chainId: network.chainId === null ? null : Number(network.chainId) }, address: address.address }];
      const [rep, appr] = await Promise.all([retrieval.retrieve(target, 'address_security'), retrieval.retrieve(target, 'approvals')]);
      const repResult = rep.networks[0];
      const apprResult = appr.networks[0];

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
        ecosystem: 'evm',
        address: address.display,
        network: { id: network.id, name: network.name },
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
    },
  };
}
