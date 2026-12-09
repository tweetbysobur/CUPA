// Contract analysis against real PostgreSQL with the real cupa_api and cupa_worker roles.
// Sourcify and Slither are fakes here (MOCK). Skipped unless the database URLs are set.
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { PrismaClient } from '@prisma/client';
import { createContractAnalysisService } from '../../src/modules/contract-analysis/contract-analysis.service.js';
import { registerContractAnalysisJobs } from '../../src/modules/contract-analysis/jobs.js';
import { SourceError } from '../../src/modules/contract-analysis/sourcify.js';
import { createJobRegistry } from '../../src/infrastructure/queue/job-registry.js';
import { apiQueue } from '../../src/modules/security/security.routes.js';

const url = process.env.TEST_DATABASE_URL;
const apiUrl = process.env.TEST_API_DATABASE_URL;
const workerUrl = process.env.TEST_WORKER_DATABASE_URL;
const skip = url && apiUrl && workerUrl ? false : 'database URLs not set';
const ADDR = '0xdAC17F958D2ee523a2206206994597C13D831ec7';
let owner; let api; let worker; let alice; let svc; let clock;

before(async () => {
  if (skip) return;
  owner = new PrismaClient({ datasources: { db: { url } } });
  api = new PrismaClient({ datasources: { db: { url: apiUrl } } });
  worker = new PrismaClient({ datasources: { db: { url: workerUrl } } });
});
beforeEach(async () => {
  if (skip) return;
  clock = new Date();
  await owner.$executeRaw`DELETE FROM contract_analysis`;
  await owner.$executeRaw`DELETE FROM job`;
  await owner.$executeRaw`DELETE FROM app_user WHERE email = 'ca@example.com'`;
  alice = { userId: (await api.user.create({ data: { email: 'ca@example.com', name: 'ca', emailVerifiedAt: new Date() } })).id };
  svc = createContractAnalysisService({ prisma: api, queue: apiQueue(api), now: () => clock });
});
after(async () => {
  if (!skip) await owner.$executeRaw`DELETE FROM app_user WHERE email = 'ca@example.com'`;
  await Promise.all([owner?.$disconnect(), api?.$disconnect(), worker?.$disconnect()]);
});

function handler(sourcify, slither) {
  const reg = createJobRegistry();
  registerContractAnalysisJobs(reg, { prisma: worker, sourcify, slither, now: () => clock });
  return (id) => reg.get('contract.analyze').handler({ analysisId: id });
}
const src = { sources: { 'A.sol': 'x' }, compilerVersion: '0.8.20', name: 'T', match: 'match' };

test('request queues one job, reuses a live run, and refuses bad input', { skip }, async () => {
  const a = await svc.request(alice, 'ethereum', ADDR);
  assert.equal(a.status, 'queued');
  assert.equal(a.address, ADDR.toLowerCase());
  assert.equal((await svc.request(alice, 'ethereum', ADDR)).id, a.id);
  assert.equal(await owner.job.count({ where: { jobType: 'contract.analyze' } }), 1);
  await assert.rejects(svc.request(alice, 'ethereum', 'nope'), /invalid/);
  await assert.rejects(svc.request(alice, 'solana-mainnet', ADDR), /EVM contracts only/);
  await assert.rejects(svc.request(alice, 'nowhere', ADDR), /not found/i);
  await assert.rejects(svc.request({}, 'ethereum', ADDR), (e) => e.status === 401 || /authentic/i.test(e.message));
});

test('a completed analysis stores findings as potential risks and is reused for 24 hours', { skip }, async () => {
  const a = await svc.request(alice, 'ethereum', ADDR);
  const findings = [{ check: 'suicidal', severity: 'high', confidence: 'high', description: 'kill', class: 'potential_risk' }];
  await handler({ fetch: async () => src }, { analyse: async () => ({ slitherVersion: '0.11.6', findings }) })(a.id);
  const got = await svc.get(alice, 'ethereum', ADDR);
  assert.equal(got.status, 'completed');
  assert.deepEqual(got.findings, findings);
  assert.equal(got.slitherVersion, '0.11.6');
  assert.match(got.note, /does not mean the contract is safe/);
  assert.equal((await svc.request(alice, 'ethereum', ADDR)).id, a.id);
  clock = new Date(clock.getTime() + 25 * 3600 * 1000);
  assert.notEqual((await svc.request(alice, 'ethereum', ADDR)).id, a.id);
});

test('unverified source and a missing runtime are unavailable with a reason and no findings', { skip }, async () => {
  const a = await svc.request(alice, 'ethereum', ADDR);
  await handler({ fetch: async () => { throw new SourceError('source_not_verified'); } }, {})(a.id);
  let got = await svc.get(alice, 'ethereum', ADDR);
  assert.deepEqual([got.status, got.reason, got.findings], ['unavailable', 'source_not_verified', []]);
  clock = new Date(clock.getTime() + 25 * 3600 * 1000);
  const b = await svc.request(alice, 'ethereum', ADDR);
  await handler({ fetch: async () => src }, { analyse: async () => { throw new SourceError('slither_not_installed'); } })(b.id);
  got = await svc.get(alice, 'ethereum', ADDR);
  assert.deepEqual([got.status, got.reason, got.findings], ['unavailable', 'slither_not_installed', []]);
});

test('an unexpected error is recorded as failed, and a stale queued row reads as failed', { skip }, async () => {
  const a = await svc.request(alice, 'ethereum', ADDR);
  await handler({ fetch: async () => { throw new Error('boom'); } }, {})(a.id);
  assert.equal((await svc.get(alice, 'ethereum', ADDR)).status, 'failed');
  await owner.$executeRaw`DELETE FROM contract_analysis`;
  const b = await svc.request(alice, 'ethereum', ADDR);
  clock = new Date(clock.getTime() + 30 * 60 * 1000);
  const got = await svc.get(alice, 'ethereum', ADDR);
  assert.deepEqual([got.id, got.status, got.reason], [b.id, 'failed', 'analysis_timed_out']);
});

test('grants: the API cannot update results and the worker cannot insert rows', { skip }, async () => {
  const a = await svc.request(alice, 'ethereum', ADDR);
  await assert.rejects(api.contractAnalysis.update({ where: { id: a.id }, data: { status: 'completed' } }), /denied/i);
  await assert.rejects(worker.contractAnalysis.create({ data: { networkId: 'ethereum', address: ADDR.toLowerCase() } }), /denied/i);
  await assert.rejects(worker.contractAnalysis.update({ where: { id: a.id }, data: { requestedBy: null, networkId: 'base' } }), /denied/i);
});
