// Slither parser, path safety and the Sourcify client. Fetch and exec are fakes (MOCK).
// The real Slither run is recorded in RELEASE_READINESS.md, not here.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSlither, parseSlither, safePath } from '../src/modules/contract-analysis/slither.js';
import { createSourcify, SourceError } from '../src/modules/contract-analysis/sourcify.js';

const det = (check, impact, description = 'd') => ({ check, impact, confidence: 'High', description });

test('parser keeps security impacts as potential risks, drops optimization and duplicates, sorts by severity', () => {
  const f = parseSlither({ success: true, results: { detectors: [det('a', 'Low'), det('b', 'High'), det('c', 'Optimization'), det('b', 'High'), det('d', 'Informational')] } });
  assert.deepEqual(f.map((x) => x.check), ['b', 'a', 'd']);
  assert.ok(f.every((x) => x.class === 'potential_risk'));
});

test('parser refuses output that is not a successful Slither result', () => {
  assert.throws(() => parseSlither({ success: false }), SourceError);
  assert.throws(() => parseSlither(null), SourceError);
  assert.throws(() => parseSlither({ success: true, results: {} }), SourceError);
});

test('source paths cannot leave the work directory', () => {
  assert.throws(() => safePath('/w', '../etc/passwd'), /source_path_invalid/);
  assert.throws(() => safePath('/w', 'a/../../b'), /source_path_invalid/);
  assert.equal(safePath('/w', '/contracts/A.sol'), '/w/contracts/A.sol');
});

test('without Slither installed the result is unavailable, never an empty clean list', async () => {
  const s = createSlither({ exec: async () => ({ error: new Error('ENOENT'), stdout: '' }) });
  await assert.rejects(s.analyse({ sources: { 'A.sol': 'x' }, compilerVersion: '0.8.20' }), (e) => e.reason === 'slither_not_installed');
  await assert.rejects(s.analyse({ sources: {}, compilerVersion: 'nightly' }), (e) => e.reason === 'compiler_version_unsupported');
});

const resp = (status, body) => ({ ok: status < 300, status, json: async () => body });
test('sourcify maps 404 to not verified and failures to fetch failed', async () => {
  const mk = (r) => createSourcify({ fetchImpl: async () => r });
  await assert.rejects(mk(resp(404, {})).fetch(1, '0x1'), (e) => e.reason === 'source_not_verified');
  await assert.rejects(mk(resp(500, {})).fetch(1, '0x1'), (e) => e.reason === 'source_fetch_failed');
  await assert.rejects(createSourcify({ fetchImpl: async () => { throw new Error('x'); } }).fetch(1, '0x1'), (e) => e.reason === 'source_fetch_failed');
  await assert.rejects(mk(resp(200, { sources: {}, compilation: {} })).fetch(1, '0x1'), (e) => e.reason === 'source_not_verified');
  await assert.rejects(mk(resp(200, { sources: { 'A.vy': { content: 'x' } }, compilation: { compilerVersion: '0.3.1', language: 'Vyper' } })).fetch(1, '0x1'), (e) => e.reason === 'unsupported_language');
  const ok = await mk(resp(200, { sources: { 'A.sol': { content: 'c' } }, compilation: { compilerVersion: '0.8.20+commit.abc', name: 'A', fullyQualifiedName: 'A.sol:A' }, match: 'match' })).fetch(1, '0x1');
  assert.equal(ok.compilerVersion, '0.8.20');
  assert.equal(ok.match, 'match');
});

import { DEFAULT_LIMITS, limitedCommand } from '../src/modules/contract-analysis/slither.js';

test('limits wrap the command in timeout and prlimit, and no limits leaves it alone', () => {
  assert.deepEqual(limitedCommand('slither', ['a'], { limits: null, wallSec: 5 }), ['slither', ['a']]);
  const [file, args] = limitedCommand('slither', ['a.sol'], { limits: DEFAULT_LIMITS, wallSec: 120 });
  assert.equal(file, 'timeout');
  assert.deepEqual(args.slice(0, 4), ['-k', '5', '120', 'prlimit']);
  assert.ok(args.includes(`--cpu=${DEFAULT_LIMITS.cpuSec}`) && args.includes(`--as=${DEFAULT_LIMITS.memBytes}`));
  assert.deepEqual(args.slice(-2), ['slither', 'a.sol']);
  assert.ok(args.includes('--'));
});

test('a killed or timed out analysis is analysis_timeout, a missing output is compile_failed, never an empty list', async () => {
  const mk = (err) => createSlither({ limits: DEFAULT_LIMITS, exec: async (file) => (file === 'slither' || file === 'timeout' ? (file === 'timeout' && err === null ? { error: null, stdout: '0.11.6' } : { error: err, stdout: '0.11.6' }) : { error: null, stdout: '0.11.6' }) });
  const src = { sources: { 'A.sol': 'x' }, compilerVersion: '0.8.20' };
  const calls = [];
  const s = createSlither({ limits: DEFAULT_LIMITS, exec: async (file, args) => { calls.push(file); if (file === 'slither') return { error: null, stdout: '0.11.6' }; if (args.includes('slither')) return { error: Object.assign(new Error('t'), { code: 124 }), stdout: '' }; return { error: null, stdout: '' }; } });
  await assert.rejects(s.analyse(src), (e) => e.reason === 'analysis_timeout');
  const k = createSlither({ limits: DEFAULT_LIMITS, exec: async (file, args) => (file === 'slither' ? { error: null, stdout: '0.11.6' } : args.includes('slither') ? { error: Object.assign(new Error('k'), { code: 137 }), stdout: '' } : { error: null, stdout: '' }) });
  await assert.rejects(k.analyse(src), (e) => e.reason === 'analysis_timeout');
  const none = createSlither({ limits: DEFAULT_LIMITS, exec: async (file) => (file === 'slither' ? { error: null, stdout: '0.11.6' } : { error: null, stdout: '' }) });
  await assert.rejects(none.analyse(src), (e) => e.reason === 'compile_failed');
  assert.ok(mk(null));
});
