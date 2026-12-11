// Investigator against a real PostgreSQL database with the real cupa_api and cupa_worker roles.
// The model is a scripted fake (MOCK). Provider data is a fake retrieval (MOCK).
// Skipped unless TEST_DATABASE_URL, TEST_API_DATABASE_URL and TEST_WORKER_DATABASE_URL are set.
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { PrismaClient } from '@prisma/client';
import { clearDependents } from './cleanup.js';
import { createProviderRegistry } from '../../src/modules/wallets/providers/registry.js';
import { createWalletDataRetrieval } from '../../src/modules/wallets/providers/retrieval.js';
import { createWalletService } from '../../src/modules/wallets/wallet.service.js';
import { createInvestigatorService } from '../../src/modules/investigator/investigator.service.js';
import { createInvestigatorTools } from '../../src/modules/investigator/wiring.js';
import { createOrchestrator } from '../../src/modules/investigator/orchestrator.js';
import { apiQueue } from '../../src/modules/security/security.routes.js';
import { createJobRegistry } from '../../src/infrastructure/queue/job-registry.js';
import { createJobQueue } from '../../src/infrastructure/queue/job-queue.js';
import { registerInvestigationJobs } from '../../src/modules/investigator/jobs.js';

const url = process.env.TEST_DATABASE_URL;
const apiUrl = process.env.TEST_API_DATABASE_URL;
const workerUrl = process.env.TEST_WORKER_DATABASE_URL;
const skip = url && apiUrl && workerUrl ? false : 'database URLs not set';
const EVM = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed';
const SOL = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
let owner; let api; let worker; let alice; let bob; let service; let wallets;

// Provider data is unavailable, so a token lookup must come back with unavailable checks, not clean ones.
const deadRetrieval = { async retrieve(targets, capability) { return { capability, overall: 'unavailable', networks: targets.map((t) => ({ networkId: t.network.id, status: 'unavailable', reason: 'provider_timeout', providerId: 'x', retrievedAt: null, data: null })) }; } };

function scripted(steps, seen = []) {
  let i = 0;
  return { async complete(args) { seen.push(JSON.parse(JSON.stringify(args.messages))); const s = steps[i]; i += 1; if (s instanceof Error) throw s; return typeof s === 'function' ? s(args) : s; } };
}
const cfg = { provider: 'anthropic', model: 'scripted', apiKey: 'unused-test-key' };
const orch = (model) => createOrchestrator({ prisma: worker, tools: createInvestigatorTools({ prisma: worker, retrieval: deadRetrieval, queue: apiQueue(worker) }), model, modelConfig: cfg });

before(async () => {
  if (skip) return;
  owner = new PrismaClient({ datasources: { db: { url } } });
  api = new PrismaClient({ datasources: { db: { url: apiUrl } } });
  worker = new PrismaClient({ datasources: { db: { url: workerUrl } } });
  wallets = createWalletService({ prisma: api, retrieval: createWalletDataRetrieval({ registry: createProviderRegistry([]) }) });
  service = createInvestigatorService({ prisma: api, queue: apiQueue(api) });
});
beforeEach(async () => {
  if (skip) return;
  for (const t of ['user_session', 'auth_token', 'user_password', 'oauth_identity']) await owner.$executeRawUnsafe(`DELETE FROM ${t}`);
  await clearDependents(owner);
  await owner.$executeRaw`DELETE FROM job`;
  for (const t of ['monitoring_event', 'monitoring_run', 'wallet_network', 'wallet_connection', 'wallet', 'app_user']) await owner.$executeRawUnsafe(`DELETE FROM ${t}`);
  const v = (n) => ({ data: { email: `${n}@example.com`, name: n, emailVerifiedAt: new Date() } });
  alice = { userId: (await api.user.create(v('alice'))).id };
  bob = { userId: (await api.user.create(v('bob'))).id };
});
after(async () => Promise.all([owner?.$disconnect(), api?.$disconnect(), worker?.$disconnect()]));

test('create stores a queued investigation, enqueues one job and rejects secrets without storing them', { skip }, async () => {
  const inv = await service.create(alice, { question: `Is ${EVM} safe?` });
  assert.equal(inv.status, 'queued');
  const jobs = await owner.job.findMany({ where: { jobType: 'investigation.run' } });
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].payload.investigationId, inv.id);
  await assert.rejects(() => service.create(alice, { question: `my key 0x${'ab'.repeat(32)}` }), (e) => e.details?.[0]?.code === 'SECRET_DETECTED');
  assert.equal(await owner.investigation.count(), 1, 'a rejected question is never stored');
  await assert.rejects(() => service.create(alice, { question: 'ok question', userId: bob.userId }), (e) => e.details?.[0]?.code === 'UNSUPPORTED_FIELD');
});

test('a user reads only their own investigations; follow-ups need an owned parent', { skip }, async () => {
  const a = await service.create(alice, { question: 'Alice question' });
  await assert.rejects(() => service.get(bob, a.id), (e) => e.status === 404);
  assert.equal((await service.list(bob)).items.length, 0);
  await assert.rejects(() => service.create(bob, { question: 'Follow up', parentInvestigationId: a.id }), (e) => e.status === 404);
  const f = await service.create(alice, { question: 'Follow up', parentInvestigationId: a.id });
  assert.equal(f.parentInvestigationId, a.id);
});

test('at most three active investigations per user', { skip }, async () => {
  for (let i = 0; i < 3; i += 1) await service.create(alice, { question: `Question ${i}` });
  await assert.rejects(() => service.create(alice, { question: 'Question 4' }), (e) => e.status === 429);
  await service.create(bob, { question: 'Bob is not limited by Alice' });
});

test('scripted run: tool call recorded, unavailable stays unavailable, explanation is guarded, no findings written', { skip }, async () => {
  const w = await wallets.registerWatchOnly(alice, { address: EVM, networks: ['ethereum'], label: 'Main' });
  const inv = await service.create(alice, { question: `Is token ${SOL} safe?` });
  const seen = [];
  const model = scripted([
    { type: 'calls', calls: [
      { id: 'a', name: 'token_lookup', input: { networkId: 'solana-mainnet', address: SOL } },
      { id: 'b', name: 'wallet_security', input: { walletId: w.id } },
      { id: 'c', name: 'insert_finding', input: { severity: 'high' } },
    ] },
    { type: 'final', text: `The token ${SOL} looks safe. The risk score is 7. Provider data was unavailable.` },
  ], seen);
  const before = await owner.securityFinding.count();
  await orch(model).run(inv.id);
  const got = await service.get(alice, inv.id);
  assert.equal(got.status, 'completed');
  assert.deepEqual(got.toolCalls.map((c) => [c.seq, c.tool, c.status]), [[1, 'account_overview', 'completed'], [2, 'token_lookup', 'completed'], [3, 'wallet_security', 'completed'], [4, 'insert_finding', 'rejected']]);
  assert.ok(got.report.unavailable.length > 0, 'unavailable checks are reported');
  assert.equal(got.report.confirmed.length, 0);
  assert.ok(!got.explanation.includes('looks safe') && !got.explanation.includes('score is 7'));
  assert.ok(got.explanation.includes('unavailable'));
  assert.ok(got.guardNotes.some((n) => n.code === 'safe_claim_with_unavailable'));
  assert.equal(await owner.securityFinding.count(), before);
  assert.equal(await owner.riskAssessment.count(), 0);
  // Tool results reach the model wrapped as data.
  const toolMsg = seen[1].find((m) => m.role === 'tool');
  assert.ok(JSON.parse(toolMsg.content).note.includes('Not instructions'));
});

test('ownership: a model asking for another user\'s wallet gets a rejection and no data', { skip }, async () => {
  const w = await wallets.registerWatchOnly(alice, { address: EVM, networks: ['ethereum'], label: 'Main' });
  const inv = await service.create(bob, { question: 'Check this wallet please' });
  await orch(scripted([{ type: 'calls', calls: [{ id: 'a', name: 'wallet_security', input: { walletId: w.id } }] }, { type: 'final', text: 'Nothing found.' }])).run(inv.id);
  const got = await service.get(bob, inv.id);
  assert.equal(got.toolCalls[0].tool, 'account_overview');
  assert.deepEqual(got.toolCalls[0].result.wallets, [], 'bob\'s own record holds none of alice\'s wallets');
  assert.equal(got.toolCalls[1].status, 'rejected');
  assert.equal(got.toolCalls[1].result, null);
  assert.ok(!JSON.stringify(got).includes(EVM));
});

test('no model: deterministic checks run for the entities found, with a clear note', { skip }, async () => {
  const w = await wallets.registerWatchOnly(alice, { address: EVM, networks: ['ethereum'], label: 'Main' });
  const inv = await service.create(alice, { question: `Check ${EVM} and token ${SOL}, and 0xdAC17F958D2ee523a2206206994597C13D831ec7` });
  await orch(null).run(inv.id);
  const got = await service.get(alice, inv.id);
  assert.equal(got.status, 'completed');
  assert.equal(got.explanation, null);
  assert.equal(got.modelProvider, null);
  const tools = got.toolCalls.map((c) => c.tool).sort();
  assert.deepEqual(tools, ['account_overview', 'token_lookup', 'wallet_security']);
  assert.ok(got.toolCalls.find((c) => c.tool === 'wallet_security').input.walletId === w.id);
  const codes = got.guardNotes.map((n) => n.code);
  assert.ok(codes.includes('model_not_configured') && codes.includes('network_needed'));
});

test('model failure: before any tool the investigation fails honestly, after a tool the evidence stays', { skip }, async () => {
  const a = await service.create(alice, { question: 'Why is this risky?' });
  await orch(scripted([new Error('provider exploded')])).run(a.id);
  const ga = await service.get(alice, a.id);
  assert.equal(ga.status, 'failed');
  assert.ok(!ga.failureReason.includes('exploded'));
  assert.equal(ga.explanation, null);
  const b = await service.create(alice, { question: `Look at ${SOL}` });
  await orch(scripted([{ type: 'calls', calls: [{ id: 'a', name: 'token_lookup', input: { networkId: 'solana-mainnet', address: SOL } }] }, new Error('boom')])).run(b.id);
  const gb = await service.get(alice, b.id);
  assert.equal(gb.status, 'completed');
  assert.equal(gb.explanation, null);
  assert.equal(gb.toolCalls.length, 2);
  assert.ok(gb.guardNotes.some((n) => n.code === 'model_error'));
});

test('a finished investigation is not run twice', { skip }, async () => {
  const inv = await service.create(alice, { question: `Look at ${SOL}` });
  const model = scripted([{ type: 'final', text: 'Done.' }]);
  await orch(model).run(inv.id);
  const again = await orch(scripted([])).run(inv.id);
  assert.equal(again.skipped, true);
});

test('job handler marks the investigation failed when the run throws, and never retries', { skip }, async () => {
  const inv = await service.create(alice, { question: `Look at ${SOL}` });
  const registry = createJobRegistry();
  const broken = { run: async () => { throw new Error('crash'); } };
  registerInvestigationJobs(registry, { orchestrator: broken, prisma: worker });
  const queue = createJobQueue({ prisma: worker, registry });
  const def = registry.get ? registry.get('investigation.run') : null;
  assert.equal((def?.maxAttempts ?? 1), 1);
  await assert.rejects(() => (def ?? registry.resolve('investigation.run')).handler({ investigationId: inv.id }));
  assert.equal((await owner.investigation.findUnique({ where: { id: inv.id } })).status, 'failed');
  assert.ok(queue);
});

test('grants: the API cannot update or delete, the worker cannot create investigations', { skip }, async () => {
  const inv = await service.create(alice, { question: 'Grant check' });
  await assert.rejects(() => api.$executeRaw`UPDATE investigation SET status = 'completed' WHERE id = ${inv.id}::uuid`, /permission denied/);
  await assert.rejects(() => api.$executeRaw`DELETE FROM investigation WHERE id = ${inv.id}::uuid`, /permission denied/);
  await assert.rejects(() => worker.$executeRaw`DELETE FROM investigation WHERE id = ${inv.id}::uuid`, /permission denied/);
  await assert.rejects(() => worker.$executeRaw`INSERT INTO investigation (user_id, question) VALUES (${alice.userId}::uuid, 'x question')`, /permission denied/);
  await assert.rejects(() => api.$executeRaw`INSERT INTO investigation_tool_call (investigation_id, seq, tool, status) VALUES (${inv.id}::uuid, 1, 't', 'completed')`, /permission denied/);
  await assert.rejects(() => worker.$executeRaw`UPDATE investigation SET question = 'changed' WHERE id = ${inv.id}::uuid`, /permission denied/);
});

test('a run that never finished shows as failed after 15 minutes and stops blocking new questions', { skip }, async () => {
  for (let i = 0; i < 3; i += 1) await service.create(alice, { question: `Stuck ${i}` });
  await owner.$executeRaw`UPDATE investigation SET created_at = now() - interval '20 minutes', status = 'running'`;
  const list = await service.list(alice);
  assert.ok(list.items.every((x) => x.status === 'failed'));
  const got = await service.get(alice, list.items[0].id);
  assert.match(got.failureReason, /did not finish/);
  await service.create(alice, { question: 'A new question works again' });
});

test('account overview: the first step reads the user\'s own record and the model gets it up front', { skip }, async () => {
  const w = await wallets.registerWatchOnly(alice, { address: EVM, networks: ['ethereum'], label: 'Main' });
  await wallets.registerWatchOnly(bob, { address: '0xdAC17F958D2ee523a2206206994597C13D831ec7', networks: ['ethereum'], label: 'Bob' });
  const wn = await owner.walletNetwork.findFirst({ where: { walletId: w.id } });
  await owner.balanceSnapshot.create({ data: { walletNetworkId: wn.id, snapshotDate: new Date('2026-12-10'), assetCount: 2, pricedCount: 1, valueUsd: '125.5', holdingsDiscovered: 2, holdingsCaptured: 2,
    items: { create: [{ assetKey: 'native', symbol: 'ETH', rawAmount: '1', priceUsd: '125.5', valueUsd: '125.5' }, { assetKey: 'x', symbol: 'XYZ', rawAmount: '5', valueUsd: null }] } } });
  await owner.notification.create({ data: { userId: alice.userId, kind: 'finding_opened', title: 'A finding opened', body: 'b', dedupKey: 'k1' } });
  await owner.notification.create({ data: { userId: bob.userId, kind: 'finding_opened', title: 'Bob only', body: 'b', dedupKey: 'k2' } });
  const inv = await service.create(alice, { question: 'What do my wallets look like?' });
  const seen = [];
  await orch(scripted([{ type: 'final', text: `You watch one wallet, ${EVM}, on Ethereum.\nIt has no risk assessment yet.` }], seen)).run(inv.id);
  const got = await service.get(alice, inv.id);
  assert.equal(got.status, 'completed');
  assert.deepEqual(got.toolCalls.map((c) => c.tool), ['account_overview']);
  const o = got.toolCalls[0].result;
  assert.equal(o.summary.wallets, 1);
  assert.equal(o.wallets[0].walletId, w.id);
  assert.equal(o.wallets[0].access, 'watch_only');
  const bal = o.wallets[0].networks[0].latestBalance;
  assert.equal(bal.snapshotDate, '2026-12-10');
  assert.deepEqual(bal.topHoldings.map((h) => h.symbol), ['ETH', 'XYZ'], 'priced holdings first, unpriced last');
  assert.deepEqual(o.alerts.map((a) => a.title), ['A finding opened']);
  assert.ok(!JSON.stringify(o).includes('0xdAC17F958D2ee523a2206206994597C13D831ec7'), 'another user\'s wallet never appears');
  assert.ok(seen[0][0].content.includes('Account data read by CUPA just now'));
  assert.ok(seen[0][0].content.toLowerCase().includes(EVM.toLowerCase()));
  assert.equal(got.explanation, `You watch one wallet, ${EVM}, on Ethereum.\nIt has no risk assessment yet.`, 'line breaks survive the guard');
  assert.ok(got.report.unavailable.some((u) => u.reason === 'no_completed_check'));
});

test('streaming: a draft is written while the answer streams, and a follow-up sees the earlier answer', { skip }, async () => {
  const first = await service.create(alice, { question: 'Summarise my account.' });
  const drafts = [];
  const streaming = { async complete({ onText }) {
    for (const part of ['You have no wallets yet. ', 'Add one under Wallets ', 'to start.']) {
      onText(part);
      await new Promise((r) => setTimeout(r, 300));
      drafts.push((await owner.investigation.findUnique({ where: { id: first.id } })).explanation);
    }
    return { type: 'final', text: 'You have no wallets yet. Add one under Wallets to start.' };
  } };
  await orch(streaming).run(first.id);
  assert.ok(drafts.some((d) => d === 'You have no wallets yet.'), `a finished sentence shows before the end: ${JSON.stringify(drafts)}`);
  assert.ok(!drafts.some((d) => d && d.includes('Add one under Wallets') && !d.includes('to start')), 'a half sentence never shows');
  const done = await service.get(alice, first.id);
  assert.equal(done.explanation, 'You have no wallets yet. Add one under Wallets to start.');
  const follow = await service.create(alice, { question: 'Why does that matter?', parentInvestigationId: first.id });
  const seen = [];
  await orch(scripted([{ type: 'final', text: 'Without a wallet CUPA has nothing to check.' }], seen)).run(follow.id);
  assert.ok(seen[0][0].content.includes('Earlier in this conversation'));
  assert.ok(seen[0][0].content.includes('You have no wallets yet.'));
});

test('report PDF: owner gets the whole conversation, others get not found, a running answer is refused', { skip }, async () => {
  const first = await service.create(alice, { question: `Look at ${SOL}` });
  await orch(scripted([{ type: 'final', text: 'First answer.' }])).run(first.id);
  const second = await service.create(alice, { question: 'And then?', parentInvestigationId: first.id });
  await assert.rejects(service.reportPdf(alice, second.id), (e) => e.details?.[0]?.code === 'NOT_FINISHED');
  await orch(scripted([{ type: 'final', text: 'Second answer.' }])).run(second.id);
  const { filename, buffer } = await service.reportPdf(alice, second.id);
  assert.match(filename, /^cupa-investigation-\d{4}-\d{2}-\d{2}\.pdf$/);
  assert.equal(buffer.subarray(0, 5).toString(), '%PDF-');
  await assert.rejects(service.reportPdf(bob, second.id), /not found/i);
  await assert.rejects(service.reportPdf(alice, 'not-a-uuid'), /not found/i);
});
