// Regression tests for the fixes from the December 12 live review.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createJobRegistry } from '../src/infrastructure/queue/job-registry.js';
import { registerInvestigationJobs } from '../src/modules/investigator/jobs.js';
import { buildReport } from '../src/modules/investigator/report.js';
import { runMissingChecks, createToolRegistry } from '../src/modules/investigator/tools.js';
import { clientIpOf } from '../src/utils/client-ip.js';

const ID = '11111111-1111-4111-8111-111111111111';

test('a web question whose afterRun returns null does not fail the investigation job', async () => {
  const registry = createJobRegistry();
  registerInvestigationJobs(registry, { prisma: {}, orchestrator: { run: async () => ({ completed: true }) }, afterRun: () => null });
  await registry.get('investigation.run').handler({ investigationId: ID });
});

test('afterRun that throws synchronously or rejects never fails the job', async () => {
  for (const afterRun of [() => { throw new Error('x'); }, async () => { throw new Error('y'); }]) {
    const registry = createJobRegistry();
    registerInvestigationJobs(registry, { prisma: {}, orchestrator: { run: async () => ({}) }, afterRun });
    await registry.get('investigation.run').handler({ investigationId: ID });
  }
});

test('the report shows one gap per wallet and network, and only the latest account read', () => {
  const wallet = { walletId: 'w1', label: 'main', address: '0xabc', networks: [{ networkId: 'base', name: 'Base', monitoring: 'paused', assessment: null }] };
  const assessed = { ...wallet, networks: [{ networkId: 'base', name: 'Base', monitoring: 'paused', assessment: { score: 10, category: 'low_risk', scoringVersion: 'v1', calculatedAt: '2026-12-12T20:00:00Z' } }] };
  const calls = [
    { seq: 1, tool: 'account_overview', status: 'completed', result: { wallets: [wallet] } },
    { seq: 2, tool: 'run_security_checks', status: 'completed', result: { ran: [{ networkId: 'base', outcome: 'assessed' }] } },
    { seq: 3, tool: 'account_overview', status: 'completed', result: { wallets: [assessed] } },
  ];
  const r = buildReport({ entities: {}, calls });
  assert.equal(r.unavailable.length, 0);
  assert.equal(r.scores.length, 1);

  const dup = buildReport({
    entities: {},
    calls: [
      { seq: 1, tool: 'account_overview', status: 'completed', result: { wallets: [wallet] } },
      { seq: 2, tool: 'wallet_security', input: { walletId: 'w1' }, status: 'completed', result: { walletId: 'w1', networks: [{ networkId: 'base', name: 'Base', assessment: null, findings: [], unavailableChecks: [] }] } },
    ],
  });
  assert.equal(dup.unavailable.length, 1);
});

function fakePrisma({ wns, assessedIds = [], owned = true }) {
  return {
    walletNetwork: { findMany: async () => wns },
    riskAssessment: { findMany: async () => assessedIds.map((walletNetworkId) => ({ walletNetworkId })) },
    wallet: { findFirst: async () => (owned ? { id: 'w1' } : null) },
  };
}
const wn = (id, networkId) => ({ id, networkId, wallet: { id: 'w1', label: 'main', address: '0xabc' } });

test('missing checks run only for networks never assessed, and report each outcome', async () => {
  const ran = [];
  const assessor = { assess: async ({ walletNetworkId }) => { ran.push(walletNetworkId); return walletNetworkId === 'a' ? { assessed: true, checks: 7 } : { assessed: false, checks: 3 }; } };
  const r = await runMissingChecks({ prisma: fakePrisma({ wns: [wn('a', 'base'), wn('b', 'polygon'), wn('c', 'ethereum')], assessedIds: ['c'] }), assessor, userId: 'u' });
  assert.deepEqual(ran.sort(), ['a', 'b']);
  assert.equal(r.alreadyAssessed, 1);
  assert.deepEqual(r.ran.map((x) => x.outcome).sort(), ['assessed', 'checks_unavailable']);
});

test('a slow check is reported as still running, and a failing one as failed, never as clean', async () => {
  const assessor = { assess: async ({ walletNetworkId }) => (walletNetworkId === 'a' ? new Promise(() => {}) : Promise.reject(new Error('provider down'))) };
  const r = await runMissingChecks({ prisma: fakePrisma({ wns: [wn('a', 'base'), wn('b', 'polygon')] }), assessor, userId: 'u', timeoutMs: 20 });
  assert.deepEqual(r.ran.map((x) => x.outcome).sort(), ['failed', 'still_running']);
});

test('run_security_checks is offered only when an assessor is wired, and rejects a wallet the user does not own', async () => {
  const base = { prisma: fakePrisma({ wns: [], owned: false }), portfolio: {}, security: {}, tokenIntel: {}, safeTrade: {} };
  assert.equal(createToolRegistry(base).has('run_security_checks'), false);
  const tools = createToolRegistry({ ...base, assessor: { assess: async () => ({}) } });
  assert.equal(tools.has('run_security_checks'), true);
  const out = await tools.execute('run_security_checks', { walletId: ID }, { userId: 'u', auth: { userId: 'u' } });
  assert.equal(out.status, 'rejected');
});

test('on Vercel the rate limit keys on the visitor address, not the platform address', () => {
  const req = { headers: { 'x-vercel-forwarded-for': '203.0.113.7', 'x-real-ip': '10.0.0.1' }, ip: '10.0.0.2' };
  assert.equal(clientIpOf(req, { header: 'x-real-ip', onVercel: true }), '203.0.113.7');
  assert.equal(clientIpOf(req, { header: 'x-real-ip', onVercel: false }), '10.0.0.1');
  assert.equal(clientIpOf({ headers: {}, ip: '10.0.0.2' }, { onVercel: true }), '10.0.0.2');
});
