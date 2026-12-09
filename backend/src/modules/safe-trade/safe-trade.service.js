// Safe Trade (Phase 8, pasted transaction, simulation since 9 December 2026). The user pastes
// a transaction request. CUPA decodes it and checks the addresses and token with
// GoPlus. It never builds, signs or sends a trade, and stores nothing.
//
// Output keeps three classes apart (PRD 8.3):
//   confirmed   facts read from the calldata itself (for example an unlimited approval)
//   potential   provider-reported risks, with an uncertainty note
//   unavailable checks that could not run, with the reason; simulation is here when it did not run
import { AuthenticationRequiredError, ValidationError } from '../../utils/errors.js';
import { heldTokenSecurity, walletAddressReputation } from '../security/rules.js';
import { decodeTransaction, DecodeError } from './decode.js';
import { simulationSection } from './simulation.js';
import {
  decodeInstructions, parseTransaction, resolveAccounts, SolanaDecodeError, solanaConfirmedFacts, solanaOutflows, transactionBytes,
} from './solana-decode.js';

const SOL_KEY_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

// Solana: decode the serialized transaction the dapp gave the wallet. CUPA resolves
// address lookup tables on-chain, checks each mint with GoPlus and reports facts read
// from the instructions. It does not simulate. GoPlus has no Solana address check,
// so address reputation is listed as unavailable, never as clean.
async function checkSolana({ network, body, retrieval }) {
  const { transaction, wallet } = body;
  if (wallet !== undefined && (typeof wallet !== 'string' || !SOL_KEY_RE.test(wallet))) throw new ValidationError('wallet is not a Solana address.', [{ field: 'wallet', code: 'INVALID_ADDRESS' }]);
  let parsed;
  try {
    parsed = parseTransaction(transactionBytes(transaction));
  } catch (err) {
    if (err instanceof SolanaDecodeError) throw new ValidationError(err.message, [{ field: 'transaction', code: 'INVALID_TRANSACTION' }]);
    throw err;
  }
  const net = { id: network.id, ecosystem: 'solana', chainId: null };
  const unavailable = [];
  let tables = {};
  const tableKeys = [...new Set(parsed.lookups.map((l) => l.table))];
  if (tableKeys.length) {
    const r = (await retrieval.retrieve([{ network: net, address: tableKeys[0] }], 'lookup_tables', { addresses: tableKeys })).networks[0];
    tables = r?.status === 'unavailable' ? {} : r?.data?.tables ?? {};
    for (const k of tableKeys) if (!tables[k]) unavailable.push({ role: 'lookup_table', roleLabel: 'Address lookup table', address: k, check: 'lookup_tables', reason: r?.status === 'unavailable' ? r.reason ?? 'provider_unavailable' : 'not_found' });
  }
  const accounts = resolveAccounts(parsed, tables);
  const instructions = decodeInstructions(parsed, accounts);
  const confirmed = solanaConfirmedFacts(instructions, accounts, wallet ?? null);
  if (accounts.some((a) => a.key === null)) confirmed.push({ classification: 'confirmed', severity: 'low', instruction: null, title: 'Some accounts could not be resolved', note: 'Their lookup table could not be read, so CUPA cannot say which accounts these instructions touch.' });

  const mints = [...new Set(instructions.map((i) => i.args?.mint).filter((m) => typeof m === 'string'))].slice(0, 10);
  const tokenResults = await Promise.all(mints.map((m) => retrieval.retrieve([{ network: net, address: m }], 'token_security').then((r) => r.networks[0])));
  const checks = mints.map((m, i) => ({ role: 'token', roleLabel: 'Token mint', ...heldTokenSecurity(m, tokenResults[i], { ecosystem: 'solana' }) }));
  const potential = checks.filter((c) => c.status === 'completed' && c.outcome === 'potential_risk').map((c) => ({
    classification: 'potential_risk', role: c.role, roleLabel: c.roleLabel, address: c.targetRef, severity: c.finding.severity, title: c.finding.title, note: c.finding.uncertaintyNote, providerId: c.providerId, retrievedAt: c.retrievedAt,
  }));
  for (const c of checks.filter((x) => x.status === 'unavailable')) unavailable.push({ role: c.role, roleLabel: c.roleLabel, address: c.targetRef, check: c.checkId, reason: c.unavailableReason });
  unavailable.push({ role: 'addresses', roleLabel: 'Address reputation', address: null, check: 'address_security', reason: 'unsupported_capability' });
  const simRaw = (await retrieval.retrieve([{ network: net, address: accounts[0]?.key ?? wallet ?? 'unknown' }], 'simulation', { transaction: Buffer.from(transactionBytes(transaction)).toString('base64') })).networks[0];
  const sim = simulationSection(simRaw);
  if (sim.unavailable) unavailable.push(sim.unavailable);
  potential.push(...sim.potential);
  const clean = checks.filter((c) => c.status === 'completed' && c.outcome === 'no_issue_detected').map((c) => ({ role: c.role, roleLabel: c.roleLabel, address: c.targetRef, providerId: c.providerId }));
  return {
    network: { id: network.id, name: network.name },
    simulation: sim.simulation,
    decoded: {
      kind: 'solana_transaction',
      version: parsed.version,
      feePayer: accounts[0]?.key ?? null,
      signers: accounts.filter((a) => a.signer).map((a) => a.key),
      recentBlockhash: parsed.recentBlockhash,
      lookupTables: tableKeys,
      instructions,
      outflows: solanaOutflows(instructions, wallet ?? null, accounts),
    },
    confirmed,
    potentialRisks: potential,
    noIssueDetected: clean,
    unavailableChecks: unavailable,
    note: 'No issue detected means only that the completed checks found nothing. It is not a guarantee. CUPA reads the instructions as written, not their effects inside other programs. See the simulation section for what the provider computed.',
  };
}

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
      if (network.ecosystem === 'solana') {
        const wrong = ['to', 'value', 'data'].filter((k) => body[k] !== undefined);
        if (wrong.length) throw new ValidationError('For Solana, paste the serialized transaction.', wrong.map((field) => ({ field, code: 'NOT_FOR_SOLANA' })));
        return checkSolana({ network, body, retrieval });
      }
      if (network.ecosystem !== 'evm') throw new ValidationError('Safe Trade checks EVM and Solana transactions only.', [{ field: 'networkId', code: 'UNSUPPORTED_ECOSYSTEM' }]);
      if (body.transaction !== undefined || body.wallet !== undefined) throw new ValidationError('For EVM, give to, value and data.', [{ field: 'transaction', code: 'NOT_FOR_EVM' }]);
      if (body.from !== undefined && (typeof body.from !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(body.from))) throw new ValidationError('from must be an EVM address.', [{ field: 'from', code: 'INVALID_ADDRESS' }]);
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
      // Simulating needs the sending wallet. Without it the check is unavailable with that reason.
      const simRaw = body.from
        ? (await retrieval.retrieve([{ network: net, address: decoded.to }], 'simulation', { from: body.from, to: decoded.to, value: decoded.valueWei, data: typeof data === 'string' && data ? (data.startsWith('0x') ? data : `0x${data}`) : undefined })).networks[0]
        : { status: 'unavailable', reason: 'missing_data' };
      const sim = simulationSection(simRaw);
      if (sim.unavailable) unavailable.push(sim.unavailable);
      potential.push(...sim.potential);
      const clean = checks.filter((c) => c.status === 'completed' && c.outcome === 'no_issue_detected').map((c) => ({ role: c.role, roleLabel: c.roleLabel, address: c.targetRef, providerId: c.providerId }));

      return {
        network: { id: network.id, name: network.name },
        simulation: sim.simulation,
        decoded,
        confirmed: confirmedFacts(decoded),
        potentialRisks: potential,
        noIssueDetected: clean,
        unavailableChecks: unavailable,
        note: 'No issue detected means only that the completed checks found nothing. It is not a guarantee. See the simulation section for what the provider computed.',
      };
    },
  };
}
