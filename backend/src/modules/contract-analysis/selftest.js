// Smoke test for the contract analysis runtime. Run it inside the worker image:
//   docker run --rm <image> node src/modules/contract-analysis/selftest.js
// It runs the real Slither and solc-select through the same runner the worker uses, with the same
// limits, on small embedded contracts. It needs network access to binaries.soliditylang.org for the compiler.
// Exit code 0 only when every case behaves as required.
import { createSlither, DEFAULT_LIMITS } from './slither.js';

const COMPILER = '0.8.19';
const src = (code) => ({ compilerVersion: COMPILER, fullyQualifiedName: 'T.sol:T', sources: { 'T.sol': code } });
const RISKY = 'pragma solidity ^0.8.19; contract T { address owner; constructor(){ owner = msg.sender; } function auth() public view { require(tx.origin == owner); } }';
const CLEAN = 'pragma solidity ^0.8.19; contract T { uint256 public x; function set(uint256 v) external { x = v; } }';
const BROKEN = 'pragma solidity ^0.8.19; contract T { this is not solidity }';

const results = [];
const check = (name, ok, info = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`); };
const outcome = async (slither, source) => {
  try {
    return { ok: true, ...(await slither.analyse(source)) };
  } catch (e) {
    return { ok: false, reason: e.message };
  }
};

const slither = createSlither({ limits: DEFAULT_LIMITS, timeoutMs: 120000 });
const version = await slither.version();
check('slither is installed', Boolean(version), version ?? 'missing');

const risky = await outcome(slither, src(RISKY));
check('a contract with tx.origin authorisation yields a finding', risky.ok && risky.findings.some((f) => f.check === 'tx-origin'), risky.ok ? `${risky.findings.length} findings` : risky.reason);
check('every finding is a potential risk, never confirmed', risky.ok && risky.findings.every((f) => f.class === 'potential_risk'));

const clean = await outcome(slither, src(CLEAN));
check('a simple contract completes with no high or medium finding. That is not proof of safety', clean.ok && !clean.findings.some((f) => f.severity === 'high' || f.severity === 'medium'), clean.ok ? `completed, ${clean.findings.length} informational or low` : clean.reason);

const broken = await outcome(slither, src(BROKEN));
check('source that does not compile is unavailable (compile_failed), not clean', !broken.ok && broken.reason === 'compile_failed', broken.reason ?? 'completed');

const oldCompiler = await outcome(slither, { ...src(CLEAN), compilerVersion: '0.1.0' });
check('a compiler version that cannot be installed is unavailable (compiler_unavailable)', !oldCompiler.ok && oldCompiler.reason === 'compiler_unavailable', oldCompiler.reason ?? 'completed');

const badVersion = await outcome(slither, { ...src(CLEAN), compilerVersion: '0.8.19; rm -rf /' });
check('a malformed compiler version is refused before anything runs', !badVersion.ok && badVersion.reason === 'compiler_version_unsupported', badVersion.reason ?? 'completed');

const timeout = await outcome(createSlither({ limits: DEFAULT_LIMITS, timeoutMs: 300 }), src(RISKY));
check('the wall clock limit stops the analysis (analysis_timeout)', !timeout.ok && timeout.reason === 'analysis_timeout', timeout.reason ?? 'completed');

const memory = await outcome(createSlither({ limits: { ...DEFAULT_LIMITS, memBytes: 32 * 1024 ** 2 } }), src(RISKY));
check('the memory limit stops the analysis and it is not reported as clean', !memory.ok, memory.ok ? 'completed under 32 MiB' : memory.reason);

const escape = await outcome(slither, { ...src(CLEAN), sources: { '../../escape.sol': CLEAN, 'T.sol': CLEAN } });
check('a source path that leaves the work directory is refused', !escape.ok && escape.reason === 'source_path_invalid', escape.reason ?? 'completed');

console.log(`${results.filter(Boolean).length} of ${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
