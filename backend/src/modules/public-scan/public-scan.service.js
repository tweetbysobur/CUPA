// Quick scan for visitors without an account (landing page). One EVM address on one network:
// GoPlus address reputation and GoPlus's approval index, run through the same deterministic rules
// the full assessment uses. Nothing is stored, no score is given and the chain is not read, so
// each result says what it rests on. Signed-in users get the full assessment.
import { AddressError, normaliseEvmAddress } from '../wallets/address.js';
import { CHECKS, approvalSpenderRisk, unavailableListCheck, walletAddressReputation } from '../security/rules.js';
import { ValidationError } from '../../utils/errors.js';

// The networks where GoPlus serves both address reputation and approvals.
export const SCAN_NETWORKS = ['ethereum', 'base', 'arbitrum', 'bnb-smart-chain', 'polygon'];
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
  return {
    async scan(networkId, rawAddress) {
      if (!SCAN_NETWORKS.includes(networkId)) {
        throw new ValidationError('The quick scan covers Ethereum, Base, Arbitrum One, BNB Smart Chain and Polygon PoS.', [{ field: 'networkId', code: 'UNSUPPORTED_NETWORK' }]);
      }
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
