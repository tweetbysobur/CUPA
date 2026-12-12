// Unit tests for the AI Security Investigator. Everything here uses scripted fakes.
// MOCK: no real model or provider is called. Live evidence is recorded separately in RELEASE_READINESS.md.
import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';
import { secretReason, extractEntities } from '../src/modules/investigator/safety.js';
import { guardExplanation } from '../src/modules/investigator/guard.js';
import { buildReport } from '../src/modules/investigator/report.js';
import { createModel, modelConfigured } from '../src/modules/investigator/model.js';
import { createToolRegistry } from '../src/modules/investigator/tools.js';
import { loadConfig } from '../src/config/env.js';
import { renderInvestigationPdf, reportFilename } from '../src/modules/investigator/report-pdf.js';

const EVM = '0xdAC17F958D2ee523a2206206994597C13D831ec7';
const SOL = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const ID = '3f1f8c3e-8a7b-4c55-9a51-6d1f5d2b9c01';

test('secret detection rejects private keys and seed phrases, accepts normal questions', () => {
  assert.ok(secretReason(`my key is 0x${'ab'.repeat(32)}`));
  assert.ok(secretReason(`here: ${'ab'.repeat(32)}`));
  assert.equal(secretReason(`is transaction 0x${'ab'.repeat(32)} safe`), null);
  assert.ok(secretReason('my seed phrase is witch collapse practice feed shame open despair creek road again ice least'));
  assert.equal(secretReason('what is a seed phrase'), null);
  assert.equal(secretReason(`is ${EVM} safe to buy`), null);
  assert.equal(secretReason(`check ${SOL}`), null);
  assert.ok(secretReason(`secret ${'5'.repeat(88)}`));
});

test('entity extraction is deterministic and finds addresses and networks', () => {
  const e = extractEntities(`Is ${EVM} on Base safe? Also ${SOL} on solana`);
  assert.deepEqual(e.evmAddresses, [EVM]);
  assert.deepEqual(e.solanaAddresses, [SOL]);
  assert.ok(e.networks.includes('base') && e.networks.includes('solana-mainnet'));
  assert.deepEqual(extractEntities('what is a hash').txHashes, []);
  assert.deepEqual(extractEntities('my wallet on Solana mainnet').networks, ['solana-mainnet']);
  assert.deepEqual(extractEntities('my wallet on mainnet').networks, ['ethereum']);
});

test('guard removes unverified addresses, scores and safe claims', () => {
  const evidenceText = JSON.stringify([{ networks: [{ assessment: { score: 42 }, a: EVM }] }]).replace('"score":42', '"score":42');
  const text = `The token ${EVM} has mint authority. The contract 0x${'1'.repeat(40)} is the owner. The risk score is 99. The risk score is 42. This token is safe.`;
  const g = guardExplanation(text, { evidenceText, anyUnavailable: true });
  assert.ok(g.text.includes(EVM));
  assert.ok(!g.text.includes('1'.repeat(40)));
  assert.ok(!g.text.includes('score is 99'));
  assert.ok(g.text.includes('42'));
  assert.ok(!/is safe/.test(g.text));
  assert.deepEqual(g.notes.map((n) => n.code).sort(), ['safe_claim_with_unavailable', 'unverified_identifier', 'unverified_score']);
  // "No risk assessment" names a missing check. It is not a safe claim.
  assert.equal(guardExplanation('It has no risk assessment yet.', { evidenceText: '[]', anyUnavailable: true }).text, 'It has no risk assessment yet.');
  assert.equal(guardExplanation('There are no risks.', { evidenceText: '[]', anyUnavailable: true }).text, '');
  // Paragraphs and list lines survive; a removed sentence takes only itself with it.
  const lines = guardExplanation(`First line.\n\n- Item one is fine.\n- The risk score is 99.\nLast.`, { evidenceText: '[]', anyUnavailable: false });
  assert.equal(lines.text, 'First line.\n\n- Item one is fine.\nLast.');
  const ok = guardExplanation('This token is safe.', { evidenceText: '[]', anyUnavailable: false });
  assert.equal(ok.text, 'This token is safe.');
});

test('report keeps confirmed, potential and unavailable apart and never reads a failure as clean', () => {
  const calls = [
    { seq: 1, tool: 'token_lookup', input: {}, status: 'completed', error: null, result: { networkId: 'ethereum', checks: [
      { id: 'a', title: 'Mint authority', outcome: 'confirmed_finding', severity: 'high' },
      { id: 'b', title: 'Flag', outcome: 'potential_risk', severity: 'low' },
      { id: 'c', title: 'Holders', outcome: 'unavailable', unavailableReason: 'provider_timeout' },
      { id: 'd', title: 'Fine', outcome: 'no_issue_detected' },
    ], notCovered: [{ id: 'market_price', reason: 'unsupported_capability' }] } },
    { seq: 2, tool: 'wallet_security', input: {}, status: 'unavailable', error: 'Provider down', result: null },
  ];
  const r = buildReport({ entities: {}, calls });
  assert.equal(r.confirmed.length, 1);
  assert.equal(r.potential.length, 1);
  assert.equal(r.unavailable.length, 3);
  assert.equal(r.confirmed[0].title, 'Mint authority');
});

test('tools: unknown tool, bad input and extra fields are rejected before any service runs', async () => {
  let ran = 0;
  const svc = { walletSecurity: async () => { ran += 1; return { networks: [] }; } };
  const tools = createToolRegistry({ prisma: {}, portfolio: {}, security: svc, tokenIntel: {}, safeTrade: {} });
  const ctx = { userId: ID, auth: { userId: ID } };
  assert.equal((await tools.execute('delete_everything', {}, ctx)).status, 'rejected');
  assert.equal((await tools.execute('wallet_security', { walletId: 'nope' }, ctx)).status, 'rejected');
  assert.equal((await tools.execute('wallet_security', { walletId: ID, userId: 'other' }, ctx)).status, 'rejected');
  assert.equal((await tools.execute('wallet_security', {}, ctx)).status, 'rejected');
  assert.equal(ran, 0);
  assert.equal((await tools.execute('wallet_security', { walletId: ID }, ctx)).status, 'completed');
  assert.equal(ran, 1);
  // The tool list has no tool that can write a finding, a score or a protective action.
  assert.deepEqual(tools.describe().map((t) => t.name), ['account_overview', 'list_my_wallets', 'wallet_security', 'wallet_portfolio', 'token_lookup', 'finding_detail', 'check_transaction']);
});

test('tools: provider failures become unavailable or failed, never a clean result', async () => {
  const { ServiceUnavailableError } = await import('../src/utils/errors.js');
  const tools = createToolRegistry({ prisma: {}, portfolio: {}, security: {}, tsafeTrade: {},
    tokenIntel: { lookup: async () => { throw new ServiceUnavailableError('Provider down'); } } });
  const out = await tools.execute('token_lookup', { networkId: 'ethereum', address: EVM }, { auth: { userId: ID } });
  assert.equal(out.status, 'unavailable');
  assert.equal(out.result, null);
  const boom = createToolRegistry({ prisma: {}, portfolio: {}, security: {}, safeTrade: {}, tokenIntel: { lookup: async () => { throw new Error('secret internal detail'); } } });
  const o2 = await boom.execute('token_lookup', { networkId: 'ethereum', address: EVM }, { auth: { userId: ID } });
  assert.equal(o2.status, 'failed');
  assert.ok(!o2.error.includes('secret internal detail'));
});

test('config: the model is disabled until provider, model and key are all set', () => {
  const base = { NODE_ENV: 'test', DATABASE_URL: 'postgresql://x:y@localhost/z' };
  assert.equal(modelConfigured(loadConfig(base).investigator), false);
  assert.equal(createModel(loadConfig(base).investigator), null);
  const partial = loadConfig({ ...base, INVESTIGATOR_MODEL_PROVIDER: 'anthropic', INVESTIGATOR_MODEL: 'm' });
  assert.equal(modelConfigured(partial.investigator), false);
  const full = loadConfig({ ...base, INVESTIGATOR_MODEL_PROVIDER: 'anthropic', INVESTIGATOR_MODEL: 'm', INVESTIGATOR_API_KEY: 'k' });
  assert.equal(modelConfigured(full.investigator), true);
  const compat = loadConfig({ ...base, INVESTIGATOR_MODEL_PROVIDER: 'openai-compatible', INVESTIGATOR_MODEL: 'm', INVESTIGATOR_API_KEY: 'k' });
  assert.equal(modelConfigured(compat.investigator), false, 'openai-compatible needs an https base url');
  const http1 = loadConfig({ ...base, INVESTIGATOR_MODEL_PROVIDER: 'openai-compatible', INVESTIGATOR_MODEL: 'm', INVESTIGATOR_API_KEY: 'k', INVESTIGATOR_BASE_URL: 'http://insecure.example' });
  assert.equal(modelConfigured(http1.investigator), false);
});

// A local HTTP server stands in for a provider. MOCK.
function serve(handler) {
  return new Promise((resolve) => {
    const seen = [];
    const server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        seen.push({ url: req.url, headers: req.headers, body: JSON.parse(body || '{}') });
        const [code, json] = handler(seen.length, seen[seen.length - 1]);
        res.writeHead(code, { 'content-type': 'application/json' });
        res.end(JSON.stringify(json));
      });
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, seen, base: `http://127.0.0.1:${server.address().port}` }));
  });
}
// The adapters call fetch. A test fetch maps the https base to the local server.
const localFetch = (base) => (url, init) => fetch(String(url).replace(/^https:\/\/[^/]+/, base), init);

test('anthropic adapter: sends tools, maps tool_use to calls and text to final, hides the key from the body', async () => {
  const { server, seen, base } = await serve((n) => (n === 1
    ? [200, { content: [{ type: 'tool_use', id: 't1', name: 'token_lookup', input: { networkId: 'ethereum', address: EVM } }] }]
    : [200, { content: [{ type: 'text', text: 'Done.' }] }]));
  try {
    const m = createModel({ provider: 'anthropic', model: 'm', apiKey: 'KEY123' }, { fetchImpl: localFetch(base) });
    const tools = [{ name: 'token_lookup', description: 'd', input_schema: { type: 'object', properties: {}, required: [] } }];
    const r1 = await m.complete({ system: 's', messages: [{ role: 'user', content: 'q' }], tools });
    assert.equal(r1.type, 'calls');
    assert.equal(r1.calls[0].input.address, EVM);
    const r2 = await m.complete({ system: 's', messages: [{ role: 'user', content: 'q' }, { role: 'assistant', calls: r1.calls }, { role: 'tool', callId: 't1', name: 'token_lookup', content: '{}' }], tools });
    assert.deepEqual(r2, { type: 'final', text: 'Done.', truncated: false });
    assert.equal(seen[0].headers['x-api-key'], 'KEY123');
    assert.ok(!JSON.stringify(seen[0].body).includes('KEY123'));
    assert.equal(seen[1].body.messages[2].content[0].type, 'tool_result');
  } finally { server.close(); }
});

test('openai-compatible adapter: maps tool_calls and bearer auth', async () => {
  const { server, seen, base } = await serve((n) => (n === 1
    ? [200, { choices: [{ message: { content: null, tool_calls: [{ id: 'c1', function: { name: 'wallet_security', arguments: JSON.stringify({ walletId: ID }) } }] } }] }]
    : [200, { choices: [{ message: { content: 'Answer.' } }] }]));
  try {
    const m = createModel({ provider: 'openai-compatible', model: 'm', apiKey: 'K2', baseUrl: 'https://provider.example/v1' }, { fetchImpl: localFetch(base) });
    const r1 = await m.complete({ system: 's', messages: [{ role: 'user', content: 'q' }], tools: [{ name: 'wallet_security', description: 'd', input_schema: { type: 'object', properties: {} } }] });
    assert.deepEqual(r1.calls[0], { id: 'c1', name: 'wallet_security', input: { walletId: ID } });
    const r2 = await m.complete({ system: 's', messages: [{ role: 'user', content: 'q' }], tools: [] });
    assert.equal(r2.text, 'Answer.');
    assert.equal(seen[0].headers.authorization, 'Bearer K2');
    assert.equal(seen[0].url, '/v1/chat/completions'.replace('/v1', '/v1'));
  } finally { server.close(); }
});

test('adapters turn provider errors into a ModelError without leaking details', async () => {
  const { server, base } = await serve(() => [500, { error: 'internal secret' }]);
  try {
    const m = createModel({ provider: 'anthropic', model: 'm', apiKey: 'K' }, { fetchImpl: localFetch(base) });
    await assert.rejects(() => m.complete({ system: 's', messages: [{ role: 'user', content: 'q' }], tools: [] }), (e) => e.message === 'The model provider returned HTTP 500.');
    const dead = createModel({ provider: 'anthropic', model: 'm', apiKey: 'K' }, { fetchImpl: async () => { throw new Error('ECONNREFUSED secret-host'); } });
    await assert.rejects(() => dead.complete({ system: 's', messages: [{ role: 'user', content: 'q' }], tools: [] }), (e) => e.message === 'The model provider could not be reached.');
  } finally { server.close(); }
});

test('report copies a transaction check into the right classes, including an unavailable simulation', () => {
  const r = buildReport({ entities: {}, calls: [{ seq: 1, tool: 'check_transaction', input: {}, status: 'completed', error: null, result: {
    confirmed: [{ title: 'Grants an unlimited token allowance', severity: 'medium', note: 'n' }],
    potentialRisks: [{ title: 'The simulation of this transaction failed', severity: 'medium', note: 'm' }],
    unavailableChecks: [{ roleLabel: 'Transaction simulation', check: 'simulation', reason: 'missing_data' }],
  } }] });
  assert.equal(r.confirmed.length, 1);
  assert.equal(r.potential.length, 1);
  assert.deepEqual(r.unavailable.map((u) => [u.title, u.reason]), [['Transaction simulation', 'missing_data']]);
});

// ---- model transport: bounded retry, no retry on client errors, token limit and truncation ----
const okChat = (extra = {}) => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({ choices: [{ finish_reason: 'stop', message: { content: 'done' } }], ...extra }) });
const failChat = (status, retryAfter = null) => ({ ok: false, status, headers: { get: (h) => (h === 'retry-after' ? retryAfter : null) }, json: async () => ({}) });
const mk = (fetchImpl, extra = {}) => createModel({ provider: 'openai-compatible', model: 'm', apiKey: 'K', baseUrl: 'https://p.example/v1', sleep: async () => {}, ...extra }, { fetchImpl });
const askModel = (m) => m.complete({ system: 's', messages: [{ role: 'user', content: 'q' }], tools: [] });

test('model: a 429 or 5xx is retried once, then succeeds', async () => {
  for (const status of [429, 503]) {
    let calls = 0;
    const m = mk(async () => (++calls === 1 ? failChat(status) : okChat()));
    assert.equal((await askModel(m)).text, 'done');
    assert.equal(calls, 2);
  }
});

test('model: a network failure is retried once, then reported without the host', async () => {
  let calls = 0;
  const m = mk(async () => { calls++; throw new Error('ECONNRESET secret-host'); });
  await assert.rejects(askModel(m), (e) => e.message === 'The model provider could not be reached.' && !/secret-host/.test(e.message));
  assert.equal(calls, 2);
});

test('model: 401, 403 and 400 are never retried', async () => {
  for (const status of [400, 401, 403, 404]) {
    let calls = 0;
    const m = mk(async () => { calls++; return failChat(status); });
    await assert.rejects(askModel(m), new RegExp(`HTTP ${status}`));
    assert.equal(calls, 1, `status ${status}`);
  }
});

test('model: a second failure after the retry is an error, not an endless loop', async () => {
  let calls = 0;
  const m = mk(async () => { calls++; return failChat(503); });
  await assert.rejects(askModel(m), /HTTP 503/);
  assert.equal(calls, 2);
});

test('model: the token limit is configurable and a cut-off answer is flagged', async () => {
  let body;
  const m = mk(async (_u, init) => { body = JSON.parse(init.body); return okChat({ choices: [{ finish_reason: 'length', message: { content: 'partial' } }] }); }, { maxTokens: 777 });
  const r = await askModel(m);
  assert.equal(body.max_tokens, 777);
  assert.equal(r.truncated, true);
  const d = mk(async (_u, init) => { body = JSON.parse(init.body); return okChat(); });
  assert.equal((await askModel(d)).truncated, false);
  assert.equal(body.max_tokens, 2500);
});

// ---- scoring version currency (D-19): a stored assessment never passes for a current one ----
import { versionCurrency } from '../src/modules/security/security.service.js';
import { staleScoreNote } from '../src/modules/investigator/report.js';

test('version currency: same version is current, a different one is superseded, unknown stays unknown', () => {
  assert.deepEqual(versionCurrency('v2-provisional', 'v2-provisional'), { activeScoringVersion: 'v2-provisional', isCurrentVersion: true, supersededByActiveVersion: false });
  assert.deepEqual(versionCurrency('v1-provisional', 'v2-provisional'), { activeScoringVersion: 'v2-provisional', isCurrentVersion: false, supersededByActiveVersion: true });
  assert.deepEqual(versionCurrency('v1-provisional', null), { activeScoringVersion: null, isCurrentVersion: null, supersededByActiveVersion: null });
});

const secCall = (networks) => ({ seq: 1, tool: 'wallet_security', input: {}, status: 'completed', error: null, result: { networks } });
const net = (networkId, version, active) => ({ networkId, findings: [], unavailableChecks: [], assessment: { score: 40, category: 'moderate', provisional: true, scoringVersion: version, calculatedAt: '2026-12-08T09:00:00.000Z', ...versionCurrency(version, active) } });

test('report: scores carry version, time and currency, and the old score is preserved as stored', () => {
  const r = buildReport({ entities: {}, calls: [secCall([net('base', 'v1-provisional', 'v2-provisional'), net('ethereum', 'v2-provisional', 'v2-provisional')])] });
  const base = r.scores.find((x) => x.networkId === 'base');
  assert.equal(base.score, 40, 'the stored score is not rewritten');
  assert.equal(base.scoringVersion, 'v1-provisional');
  assert.equal(base.calculatedAt, '2026-12-08T09:00:00.000Z');
  assert.equal(base.supersededByActiveVersion, true);
  assert.equal(r.scores.find((x) => x.networkId === 'ethereum').isCurrentVersion, true);
});

test('guard note: names only the superseded networks, and is absent when all scores are current or unknown', () => {
  const stale = buildReport({ entities: {}, calls: [secCall([net('base', 'v1-provisional', 'v2-provisional'), net('ethereum', 'v2-provisional', 'v2-provisional')])] });
  const note = staleScoreNote(stale);
  assert.equal(note.code, 'score_version_superseded');
  assert.ok(note.text.includes('base') && !note.text.includes('ethereum'));
  assert.ok(note.text.includes('v1-provisional') && note.text.includes('v2-provisional'));
  const fresh = buildReport({ entities: {}, calls: [secCall([net('ethereum', 'v2-provisional', 'v2-provisional')])] });
  assert.equal(staleScoreNote(fresh), null);
  const unknown = buildReport({ entities: {}, calls: [secCall([net('base', 'v1-provisional', null)])] });
  assert.equal(staleScoreNote(unknown), null);
});

test('wallet_approvals is read-only, owner scoped and absent without the protection service', async () => {
  const calls = [];
  const protection = { approvals: async (auth, id) => { calls.push([auth.userId, id]); return { walletId: id, networks: [] }; } };
  const ID = '11111111-1111-4111-8111-111111111111';
  const withIt = createToolRegistry({ prisma: {}, portfolio: {}, security: {}, tokenIntel: {}, safeTrade: {}, protection });
  const ctx = { userId: 'u1', auth: { userId: 'u1' } };
  assert.equal((await withIt.execute('wallet_approvals', { walletId: ID }, ctx)).status, 'completed');
  assert.deepEqual(calls, [['u1', ID]]);
  assert.equal((await withIt.execute('wallet_approvals', { walletId: ID, userId: 'other' }, ctx)).status, 'rejected');
  assert.equal((await withIt.execute('wallet_approvals', { walletId: 'nope' }, ctx)).status, 'rejected');
  const without = createToolRegistry({ prisma: {}, portfolio: {}, security: {}, tokenIntel: {}, safeTrade: {} });
  assert.equal((await without.execute('wallet_approvals', { walletId: ID }, ctx)).status, 'rejected');
});

test('readOnlyApprovals never writes to the approval table and passes other tables through', async () => {
  const { readOnlyApprovals } = await import('../src/modules/investigator/wiring.js');
  const writes = [];
  const row = { id: '22222222-2222-4222-8222-222222222222', state: 'active', spender: '0xabc' };
  const prisma = {
    approval: { findMany: async () => [row], findUnique: async ({ where }) => (where.id ? row : null), upsert: async () => writes.push('upsert'), update: async () => writes.push('update'), create: async () => writes.push('create') },
    wallet: { marker: 'wallet' },
  };
  const ro = readOnlyApprovals(prisma);
  assert.equal(ro.wallet.marker, 'wallet');
  assert.deepEqual(await ro.approval.findMany({}), [row]);
  const fresh = await ro.approval.upsert({ where: {}, create: { spender: '0xnew', state: 'active' }, update: { state: 'revoked' } });
  assert.equal(fresh.spender, '0xnew');
  assert.equal(fresh.id, '00000000-0000-0000-0000-000000000000');
  const merged = await ro.approval.update({ where: { id: row.id }, data: { state: 'revoked' } });
  assert.deepEqual(merged, { ...row, state: 'revoked' });
  assert.equal(ro.approval.create, undefined);
  assert.deepEqual(writes, []);
});

test('report PDF renders a conversation with evidence, a failed turn and embedded fonts', async () => {
  const turns = [
    { question: 'Is my wallet safe?', status: 'completed', explanation: 'One open finding.\n\n- Revoke the approval.', report: { confirmed: [{ title: 'Unlimited approval', severity: 'high' }], potential: [], unavailable: [{ title: 'No risk assessment yet for Main on Base.', reason: 'no_completed_check' }], scores: [] }, guardNotes: [], createdAt: new Date('2026-12-11T08:00:00Z'), toolCalls: [{ seq: 1, tool: 'account_overview', status: 'completed' }] },
    { question: 'And approvals?', status: 'failed', explanation: null, report: null, guardNotes: [], failureReason: 'The model provider did not respond.', createdAt: new Date('2026-12-11T08:01:00Z'), toolCalls: [] },
  ];
  const buf = await renderInvestigationPdf({ turns, user: { email: 'a@example.com', name: 'Alice' }, generatedAt: new Date('2026-12-11T09:00:00Z') });
  assert.equal(buf.subarray(0, 5).toString(), '%PDF-');
  assert.ok(buf.length > 5000);
  assert.ok(!buf.includes('Helvetica'), 'only embedded fonts are used');
  assert.equal(reportFilename(turns[0]), 'cupa-investigation-2026-12-11.pdf');
});

test('report items carry what the app needs to link the next step', () => {
  const r = buildReport({ entities: {}, calls: [
    { seq: 1, tool: 'account_overview', input: {}, status: 'completed', error: null, result: { wallets: [], openFindings: [{ findingId: 'f1', checkId: 'approval_spender_risk', targetRef: '0xabc', networkId: 'ethereum-mainnet', classification: 'potential_risk', severity: 'high', title: 'Risky spender' }] } },
    { seq: 2, tool: 'token_lookup', input: { networkId: 'solana-mainnet', address: 'Mint111' }, status: 'completed', error: null, result: { networkId: 'solana-mainnet', address: 'Mint111', checks: [{ id: 'mint', outcome: 'potential_risk', severity: 'medium', title: 'Mint authority' }] } },
  ] });
  assert.equal(r.potential[0].checkId, 'approval_spender_risk');
  assert.equal(r.potential[0].targetRef, '0xabc');
  assert.equal(r.potential[1].tokenAddress, 'Mint111');
});

test('the system prompt puts Solana first and asks for a direct first sentence', async () => {
  const { SYSTEM_PROMPT } = await import('../src/modules/investigator/orchestrator.js');
  assert.match(SYSTEM_PROMPT, /Solana first, then EVM/);
  assert.match(SYSTEM_PROMPT, /first sentence answers the question directly/);
});
