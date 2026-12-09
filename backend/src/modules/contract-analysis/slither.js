// Runs Slither on verified source. Slither and solc are installed in the worker image.
// Without them the analysis is unavailable (slither_not_installed). It is never clean.
// Every Slither result is a Potential risk. Static analysis is a lead, not a confirmed finding.
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, normalize, sep } from 'node:path';
import { SourceError } from './sourcify.js';

const IMPACT = { High: 'high', Medium: 'medium', Low: 'low', Informational: 'informational' };
const MAX_FINDINGS = 50;
const VERSION_RE = /^\d+\.\d+\.\d+$/;

export function parseSlither(json) {
  if (!json || json.success !== true || !Array.isArray(json.results?.detectors)) throw new SourceError('slither_output_invalid');
  const seen = new Set();
  const out = [];
  for (const d of json.results.detectors) {
    const severity = IMPACT[d.impact];
    if (!severity) continue; // Optimization and unknown impacts are not security findings.
    const description = String(d.description ?? '').replace(/\s+/g, ' ').trim().slice(0, 400);
    const key = `${d.check}|${description}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ check: String(d.check), severity, confidence: String(d.confidence ?? '').toLowerCase(), description, class: 'potential_risk' });
  }
  const rank = { high: 0, medium: 1, low: 2, informational: 3 };
  out.sort((a, b) => rank[a.severity] - rank[b.severity]);
  return out.slice(0, MAX_FINDINGS);
}

// Source paths come from a third party. Refuse anything that would leave the work directory.
export function safePath(root, p) {
  const n = normalize(p.replace(/^\/+/, ''));
  if (n.startsWith('..') || n.includes(`..${sep}`) || n === '.') throw new SourceError('source_path_invalid');
  return join(root, n);
}

const run = (file, args, opts) => new Promise((resolve) => {
  execFile(file, args, { ...opts, maxBuffer: 20 * 1024 * 1024 }, (error, stdout, stderr) => resolve({ error, stdout, stderr }));
});

export function createSlither({ exec = run, timeoutMs = 120000, workRoot = tmpdir() } = {}) {
  return {
    async version() {
      const r = await exec('slither', ['--version'], { timeout: 15000 });
      return r.error ? null : String(r.stdout).trim().split('\n').pop();
    },
    async analyse(source) {
      if (!VERSION_RE.test(source.compilerVersion)) throw new SourceError('compiler_version_unsupported');
      const slitherVersion = await this.version();
      if (!slitherVersion) throw new SourceError('slither_not_installed');
      const dir = await mkdtemp(join(workRoot, 'cupa-slither-'));
      try {
        for (const [p, content] of Object.entries(source.sources)) {
          const target = safePath(dir, p);
          await mkdir(dirname(target), { recursive: true });
          await writeFile(target, content);
        }
        // A small allow list. Secrets in the worker environment never reach the child process.
        const pass = ['PATH', 'HOME', 'HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY', 'SSL_CERT_FILE', 'REQUESTS_CA_BUNDLE'];
        const env = { ...Object.fromEntries(pass.filter((k) => process.env[k]).map((k) => [k, process.env[k]])), SOLC_VERSION: source.compilerVersion };
        const installed = await exec('solc-select', ['install', source.compilerVersion], { timeout: 90000, env });
        if (installed.error) throw new SourceError('compiler_unavailable');
        const entry = source.fullyQualifiedName?.split(':')[0];
        const target = entry && source.sources[entry] !== undefined ? entry : Object.keys(source.sources)[0];
        const outFile = join(dir, '.cupa-slither.json');
        const r = await exec('slither', [target, '--json', outFile, '--disable-color'], { cwd: dir, timeout: timeoutMs, env });
        if (r.error?.killed) throw new SourceError('analysis_timeout');
        let json;
        try {
          json = JSON.parse(await readFile(outFile, 'utf8'));
        } catch {
          throw new SourceError('compile_failed');
        }
        return { slitherVersion, findings: parseSlither(json) };
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
  };
}
