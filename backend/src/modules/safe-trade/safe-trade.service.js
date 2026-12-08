// Safe Trade (Phase 8, decision: pasted transaction, no simulation). The user pastes
// a transaction request. CUPA decodes it and checks the addresses and token with
// GoPlus. It never builds, signs or sends a trade, and stores nothing.
//
// Output keeps three classes apart (PRD 8.3):
//   confirmed   facts read from the calldata itself (for example an unlimited approval)
//   potential   provider-reported risks, with an uncertainty note
//   unavailable checks that could not run, with the reason; simulation is always here
import { AuthenticationRequiredError, ValidationError } from '../../utils/errors.js';
import { heldTokenSecurity, walletAddressReputation } from '../security/rules.js';
import { decodeTransaction, DecodeError } from './decode.js';

function requireUser(auth) {
  if (!auth?.userId) throw new AuthenticationRequiredError();
  return auth.userId;
}

const ROLE_LABEL = { target: 'Target contract or recipient', spender: 'Spender', operator: 'Operator', recipient: 'Token recipient' };

export function confirmedFacts(decoded) {
  const out = [];
  const fn = decoded.function?.name;
  if ((fn === 'approve' || fn === 'increaseAllowance') && decoded.args.unlimited) {
    out.push({ classification: 'confirmed', severity: 'medium', title: 'Grants an unlimited token allowance', note: 'Read from the transaction data. If the spender is compromised, it can take every unit of this token the wallet holds.' });
  }
  if (fn === 'setApprovalForAll' && decoded.args.approved) {
    out.push({ classification: 'confirmed', severity: 'medium', title: 'Grants control of a whole NFT collection', note: 'Read from the transaction data. The operator can move every token of this collection the wallet holds.' });
  }
  if (decoded.kind === 'unknown_call') {
    out.push({ classification: 'confirmed', severity: 'low', title: 'Calls a function CUPA cannot decode', note: 'CUPA does not know what this call does. Check it in your wallet or with the project before you sign.' });
  }
  return out;
}

export function createSafeTradeService({ prisma, retrieval }) {
  return {
    async check(auth, body) {
      requireUser(auth);
      const { networkId, to, value, data } = body ?? {};
      const network = typeof networkId === 'string' ? await prisma.network.findUnique({ where: { id: networkId } }) : null;
      if (!network) throw new ValidationError('Choose a supported network.', [{ field: 'networkId', code: 'UNKNOWN_NETWORK' }]);
      if (network.ecosystem !== 'evm') throw new ValidationError('Safe Trade checks EVM transactions only.', [{ field: 'networkId', code: 'UNSUPPORTED_ECOSYSTEM' }]);
      let decoded;
      try {
        decoded = decodeTransaction({ to, value, data });
      } catch (err) {
        if (err instanceof DecodeError) throw new ValidationError(err.message, [{ field: err.field, code: 'INVALID_TRANSACTION' }]);
        throw err;
      }
      const net = { id: network.id, ecosystem: 'evm', chainId: network.chainId === null ? null : Number(network.chainId) };

      const addresses = [['target', decoded.to]];
      for (const role of ['spender', 'operator', 'recipient']) if (decoded.args[role]) addresses.push([role, decoded.args[role]]);
      const isTokenCall = ['approve', 'increaseAllowance', 'transfer', 'transferFrom'].includes(decoded.function?.name);

      const addressResults = await Promise.all(addresses.map(([, a]) => retrieval.retrieve([{ network: net, address: a }], 'address_security').then((r) => r.networks[0])));
      const tokenResult = isTokenCall ? (await retrieval.retrieve([{ network: net, address: decoded.to }], 'token_security')).networks[0] : null;

      const checks = addresses.map(([role, address], i) => ({ role, roleLabel: ROLE_LABEL[role], ...walletAddressReputation(address, addressResults[i]) }));
      if (tokenResult) checks.push({ role: 'token', roleLabel: 'Token contract', ...heldTokenSecurity(decoded.to, tokenResult, { ecosystem: 'evm' }) });

      const potential = checks.filter((c) => c.status === 'completed' && c.outcome === 'potential_risk').map((c) => ({
        classification: 'potential_risk', role: c.role, roleLabel: c.roleLabel, address: c.targetRef, severity: c.finding.severity, title: c.finding.title, note: c.finding.uncertaintyNote, providerId: c.providerId, retrievedAt: c.retrievedAt,
      }));
      const unavailable = checks.filter((c) => c.status === 'unavailable').map((c) => ({ role: c.role, roleLabel: c.roleLabel, address: c.targetRef, check: c.checkId, reason: c.unavailableReason }));
      unavailable.push({ role: 'simulation', roleLabel: 'Transaction simulation', address: null, check: 'simulation', reason: 'not_available' });
      const clean = checks.filter((c) => c.status === 'completed' && c.outcome === 'no_issue_detected').map((c) => ({ role: c.role, roleLabel: c.roleLabel, address: c.targetRef, providerId: c.providerId }));

      return {
        network: { id: network.id, name: network.name },
        decoded,
        confirmed: confirmedFacts(decoded),
        potentialRisks: potential,
        noIssueDetected: clean,
        unavailableChecks: unavailable,
        note: 'No issue detected means only that the completed checks found nothing. It is not a guarantee. CUPA did not simulate this transaction.',
      };
    },
  };
}
