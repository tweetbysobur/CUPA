// Contract analysis requests and reads. EVM only. Results are shared by network and address
// because the source and the analysis are public. A recent result is reused for 24 hours.
import { AuthenticationRequiredError, NotFoundError, ValidationError } from '../../utils/errors.js';
import { enqueueAnalysis } from './jobs.js';

const REUSE_MS = 24 * 60 * 60 * 1000;
const STALE_MS = 20 * 60 * 1000;
const iso = (d) => d?.toISOString() ?? null;

export const NOTE = 'Slither findings are Potential risks from static analysis of verified source. They are leads, not confirmed findings. A result with no findings means no Slither detector fired. It does not mean the contract is safe. An unavailable result means the contract was not analysed.';

export function toDto(r, now = new Date()) {
  // A queued or running row that never finished must not look like it is still working.
  const stale = (r.status === 'queued' || r.status === 'running') && now.getTime() - r.createdAt.getTime() > STALE_MS;
  return {
    id: r.id, networkId: r.networkId, address: r.address,
    status: stale ? 'failed' : r.status, reason: stale ? 'analysis_timed_out' : r.reason,
    compiler: r.compiler, contractName: r.contractName, slitherVersion: r.slitherVersion, sourceMatch: r.sourceMatch,
    findings: r.status === 'completed' ? r.findings ?? [] : [],
    requestedAt: iso(r.createdAt), completedAt: iso(r.completedAt), note: NOTE,
  };
}

export function createContractAnalysisService({ prisma, queue, now = () => new Date() }) {
  const user = (auth) => {
    if (!auth?.userId) throw new AuthenticationRequiredError();
    return auth.userId;
  };
  const checkAddress = (a) => {
    if (!/^0x[0-9a-fA-F]{40}$/.test(a)) throw new ValidationError('The contract address is invalid.', [{ field: 'address', code: 'INVALID_ADDRESS' }]);
  };
  async function evmNetwork(networkId) {
    const n = await prisma.network.findUnique({ where: { id: networkId } });
    if (!n) throw new NotFoundError('Network not found.');
    if (n.ecosystem !== 'evm' || n.chainId === null) throw new ValidationError('Slither analysis supports EVM contracts only.', [{ field: 'networkId', code: 'UNSUPPORTED_ECOSYSTEM' }]);
    return n;
  }
  const latest = (networkId, address) => prisma.contractAnalysis.findFirst({ where: { networkId, address }, orderBy: { createdAt: 'desc' } });

  return {
    async request(auth, networkId, address) {
      const userId = user(auth);
      checkAddress(address);
      await evmNetwork(networkId);
      const addr = address.toLowerCase();
      const prev = await latest(networkId, addr);
      const fresh = prev && now().getTime() - prev.createdAt.getTime() < REUSE_MS;
      const live = prev && ['queued', 'running'].includes(prev.status) && now().getTime() - prev.createdAt.getTime() < STALE_MS;
      // Reuse a live run, or a finished one that did not fail. Failed and stale runs may be retried.
      if (live || (fresh && ['completed', 'unavailable'].includes(prev.status))) return toDto(prev, now());
      const row = await prisma.contractAnalysis.create({ data: { networkId, address: addr, requestedBy: userId } });
      await enqueueAnalysis(queue, row.id);
      return toDto(row, now());
    },

    async get(auth, networkId, address) {
      user(auth);
      checkAddress(address);
      await evmNetwork(networkId);
      const row = await latest(networkId, address.toLowerCase());
      if (!row) throw new NotFoundError('No analysis has been requested for this contract.');
      return toDto(row, now());
    },
  };
}
