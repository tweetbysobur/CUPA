// contract.analyze: fetch verified source, run Slither, record the outcome.
// Every outcome is recorded. A contract that could not be analysed is "unavailable" with a reason.
import { PermanentJobError, exponentialBackoff } from '../../infrastructure/queue/job-registry.js';
import { SourceError } from './sourcify.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const validatePayload = (p) => { if (!UUID_RE.test(p?.analysisId ?? '')) throw new PermanentJobError('analysisId is required'); };
const BACKOFF = exponentialBackoff({ baseMs: 30000, maxMs: 300000 });

export const analysisKey = (id) => `contract.analyze:${id}`;
export const enqueueAnalysis = (queue, analysisId) => queue.enqueue('contract.analyze', { analysisId }, { dedupKey: analysisKey(analysisId) });

export function registerContractAnalysisJobs(registry, { prisma, sourcify, slither, now = () => new Date() }) {
  registry.register('contract.analyze', {
    maxAttempts: 1,
    backoff: BACKOFF,
    validatePayload,
    async handler(payload) {
      validatePayload(payload);
      const row = await prisma.contractAnalysis.findUnique({ where: { id: payload.analysisId }, include: undefined });
      if (!row || row.status !== 'queued') return;
      const net = await prisma.network.findUnique({ where: { id: row.networkId } });
      const done = (data) => prisma.contractAnalysis.update({ where: { id: row.id }, data: { ...data, completedAt: now() } });
      await prisma.contractAnalysis.update({ where: { id: row.id }, data: { status: 'running' } });
      try {
        const source = await sourcify.fetch(Number(net.chainId), row.address);
        const r = await slither.analyse(source);
        await done({ status: 'completed', reason: null, sourceMatch: source.match, compiler: source.compilerVersion, contractName: source.name, slitherVersion: r.slitherVersion, findings: r.findings });
      } catch (err) {
        if (err instanceof SourceError) await done({ status: 'unavailable', reason: err.reason });
        else await done({ status: 'failed', reason: 'analysis_error' });
      }
    },
  });
}

export function registerContractAnalysisJobTypesForApi(registry) {
  registry.register('contract.analyze', {
    maxAttempts: 1,
    backoff: BACKOFF,
    validatePayload,
    handler() { throw new PermanentJobError('contract.analyze runs in the worker only'); },
  });
}
