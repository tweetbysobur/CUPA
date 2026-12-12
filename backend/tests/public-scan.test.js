import assert from 'node:assert/strict';
import { test } from 'node:test';
import express from 'express';
import request from 'supertest';
import { errorHandler } from '../src/middleware/error-handler.js';
import { requestId } from '../src/middleware/request-id.js';
import { createPublicScanRouter } from '../src/modules/public-scan/public-scan.routes.js';
import { createPublicScanService } from '../src/modules/public-scan/public-scan.service.js';
import { memoryLogger } from './helpers/fixtures.js';

const OWNER = '0x5aaeb6053f3e94c9b9a09f33669435e7ef1beaed';
const TOKEN = '0xdac17f958d2ee523a2206206994597c13d831ec7';
const SPENDER_BAD = '0x1111111111111111111111111111111111111111';
const SPENDER_OK = '0x2222222222222222222222222222222222222222';

const SOL_OWNER = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM';
const EVM_TX = `0x${'ab'.repeat(32)}`;
const SOL_SIG = '5'.repeat(87);

// Only the network read is allowed: the scan stores nothing.
const prisma = { network: { findUnique: async ({ where }) => (where.id === 'ethereum' ? { id: 'ethereum', ecosystem: 'evm', chainId: 1n, name: 'Ethereum' } : null) } };

const sig = (name, value) => ({ name, value, raw: value === null ? null : value ? '1' : '0' });
function approval(spender, { doubt = false, unlimited = false } = {}) {
  return {
    token: { address: TOKEN, symbol: 'USDT', signals: [sig('malicious_address', false)], maliciousBehavior: [] },
    spender: { address: spender, name: null, signals: [sig('is_contract', true), sig('is_open_source', !unlimited), sig('doubt_list', doubt)], maliciousBehavior: [] },
    amountAsReported: unlimited ? 'Unlimited' : '100',
    approvedAt: null,
    txHash: null,
  };
}

function fakeRetrieval({ approvals = 'ok' } = {}) {
  const calls = [];
  return {
    calls,
    async retrieve(targets, capability) {
      calls.push([targets[0].network.id, targets[0].address, capability]);
      if (capability === 'address_security') {
        return { networks: [{ networkId: 'ethereum', status: 'available', providerId: 'goplus', retrievedAt: 't', data: { signals: [sig('phishing_activities', false), sig('sanctioned', false)], dataSources: [] } }] };
      }
      if (approvals === 'down') return { networks: [{ networkId: 'ethereum', status: 'unavailable', reason: 'rate_limited', providerId: 'goplus', data: null }] };
      return { networks: [{ networkId: 'ethereum', status: 'available', providerId: 'goplus', retrievedAt: 't', data: { items: [approval(SPENDER_OK), approval(SPENDER_BAD, { doubt: true, unlimited: true })] } }] };
    },
  };
}

test('quick scan flags risky approvals first, gives no score and reads only the network table', async () => {
  const retrieval = fakeRetrieval();
  const r = await createPublicScanService({ prisma, retrieval }).scan('ethereum', OWNER);
  assert.deepEqual(retrieval.calls.map((c) => c[2]).sort(), ['address_security', 'approvals', 'evm_contract']);
  assert.equal(r.kind, 'wallet');
  assert.equal(r.reputation.outcome, 'no_issue_detected');
  assert.equal(r.summary.approvals, 2);
  assert.equal(r.summary.flagged, 1);
  assert.equal(r.summary.unlimited, 1);
  assert.equal(r.approvals[0].spender.address, SPENDER_BAD);
  assert.equal(r.approvals[0].severity, 'high');
  assert.match(r.approvals[0].uncertaintyNote, /not read on-chain/);
  assert.ok(!('score' in r));
  assert.ok(r.limits.includes('nothing_stored'));
});

test('a failed approval list is an unavailable check, never an empty safe list', async () => {
  const r = await createPublicScanService({ prisma, retrieval: fakeRetrieval({ approvals: 'down' }) }).scan('ethereum', OWNER);
  assert.equal(r.approvalList.status, 'unavailable');
  assert.equal(r.approvalList.unavailableReason, 'rate_limited');
  assert.equal(r.summary.approvals, 0);
});

test('quick scan refuses unknown networks and bad addresses before calling a provider', async () => {
  const retrieval = fakeRetrieval();
  const s = createPublicScanService({ prisma, retrieval });
  await assert.rejects(s.scan('solana-mainnet', OWNER), /That is an EVM address. Pick an EVM network/);
  await assert.rejects(s.scan('ethereum', SOL_OWNER), /That is a Solana address. Pick Solana/);
  await assert.rejects(s.scan('solana-mainnet', EVM_TX), /EVM transaction hash/);
  await assert.rejects(s.scan('ethereum', SOL_SIG), /Solana transaction signature/);
  await assert.rejects(s.scan('ethereum', 'hello'), /checksum|valid/i);
  await assert.rejects(s.scan('optimism', OWNER), /quick scan covers/);
  await assert.rejects(s.scan('ethereum', '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAeD'), /checksum/);
  assert.equal(retrieval.calls.length, 0);
});

test('the route needs no account and is limited per visitor and in total', async () => {
  const hits = [];
  const limiter = { hit: async (scope, id) => hits.push([scope, id]) };
  const { logger } = memoryLogger();
  const app = express();
  app.use(requestId());
  app.use('/scan', createPublicScanRouter({ prisma, limiter, retrieval: fakeRetrieval(), config: {} }));
  app.use(errorHandler(logger, { isProduction: true }));
  const res = await request(app).get(`/scan/ethereum/${OWNER}`).expect(200);
  assert.equal(res.body.data.summary.flagged, 1);
  assert.deepEqual(hits.map((h) => h[0]), ['public_scan_ip', 'public_scan_all']);
  await request(app).get('/scan/ethereum/not-an-address').expect(400);
  await request(app).get(`/scan/ethereum/${OWNER}?x=1`).expect(400);
  assert.equal(hits.length, 2, 'invalid requests spend no limit');
});

// Solana: token accounts and mints read on-chain (Alchemy), through the same rules as the full assessment.
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const USDC_MINT = USDC;
const BAD_MINT = 'So11111111111111111111111111111111111111112';
const DELEGATE = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VxPQ5DA';
const solPrisma = { network: { findUnique: async ({ where }) => (where.id === 'solana-mainnet' ? { id: 'solana-mainnet', ecosystem: 'solana', chainId: null, name: 'Solana Mainnet' } : null) } };
const account = (tokenAccount, mint, over = {}) => ({ tokenAccount, mint, owner: SOL_OWNER, program: 'spl-token', rawAmount: '1000', decimals: 6, state: 'initialized', delegate: null, delegatedAmount: '0', closeAuthority: null, ...over });
function solRetrieval({ down = false } = {}) {
  const calls = [];
  return {
    calls,
    async retrieve(targets, capability) {
      calls.push([targets[0].network.id, targets[0].address, capability]);
      if (down) return { networks: [{ networkId: 'solana-mainnet', status: 'unavailable', reason: 'provider_timeout', providerId: 'alchemy', data: null }] };
      return { networks: [{ networkId: 'solana-mainnet', status: 'available', providerId: 'alchemy', retrievedAt: 't', data: {
        kind: 'token_accounts', slot: 100, complete: true, malformedRows: 0,
        items: [
          account('A1111111111111111111111111111111111111111111', USDC, { delegate: DELEGATE, delegatedAmount: '1000' }),
          account('B1111111111111111111111111111111111111111111', BAD_MINT),
        ],
        mints: {
          [USDC]: { status: 'ok', freezeAuthority: DELEGATE, permanentDelegate: null },
          [BAD_MINT]: { status: 'ok', freezeAuthority: null, permanentDelegate: DELEGATE },
        },
      } }] };
    },
  };
}

test('Solana quick scan reads token accounts once and reports delegates and risky mints, worst first', async () => {
  const retrieval = solRetrieval();
  const r = await createPublicScanService({ prisma: solPrisma, retrieval }).scan('solana-mainnet', SOL_OWNER);
  assert.deepEqual(retrieval.calls.map((c) => c[2]), ['mint_info', 'token_accounts']);
  assert.equal(r.kind, 'wallet');
  assert.equal(r.ecosystem, 'solana');
  assert.equal(r.network.name, 'Solana Mainnet');
  assert.deepEqual(r.summary, { accounts: 2, delegated: 1, fullBalance: 1, riskyTokens: 1, tokenNotes: 1 });
  assert.equal(r.delegates[0].delegate, DELEGATE);
  assert.equal(r.delegates[0].severity, 'medium');
  assert.equal(r.tokens.length, 1, 'a freeze authority alone is counted, not listed');
  assert.equal(r.tokens[0].token.address, BAD_MINT);
  assert.equal(r.tokens[0].severity, 'high');
  assert.match(r.tokens[0].title, /permanent delegate/);
  assert.ok(!('score' in r));
  assert.ok(r.limits.includes('no_address_reputation'));
});

test('a failed Solana read is an unavailable check, never an empty safe list', async () => {
  const r = await createPublicScanService({ prisma: solPrisma, retrieval: solRetrieval({ down: true }) }).scan('solana-mainnet', SOL_OWNER);
  assert.equal(r.accountList.status, 'unavailable');
  assert.equal(r.accountList.unavailableReason, 'provider_timeout');
  assert.equal(r.delegates.length, 0);
});

test('the route takes a Solana address', async () => {
  const app = express();
  app.use(requestId());
  app.use('/scan', createPublicScanRouter({ prisma: solPrisma, limiter: null, retrieval: solRetrieval(), config: {} }));
  app.use(errorHandler(memoryLogger().logger, { isProduction: true }));
  const res = await request(app).get(`/scan/solana-mainnet/${SOL_OWNER}`).expect(200);
  assert.equal(res.body.data.summary.delegated, 1);
});

// Any input: the scan works out whether it is a wallet, a token or contract, or a transaction.
const MAX = 'f'.repeat(64);
const approveData = (spender) => `0x095ea7b3${spender.slice(2).padStart(64, '0')}${MAX}`;
function anyRetrieval(answers) {
  const calls = [];
  return {
    calls,
    async retrieve(targets, capability, params) {
      calls.push([capability, params ?? null]);
      const a = answers[capability];
      if (a === undefined) throw new Error(`unexpected read ${capability}`);
      if (a === 'down') return { networks: [{ networkId: targets[0].network.id, status: 'unavailable', reason: 'provider_timeout', providerId: 'alchemy', data: null }] };
      return { networks: [{ networkId: targets[0].network.id, status: 'available', providerId: capability === 'token_security' || capability === 'address_security' ? 'goplus' : 'alchemy', retrievedAt: 't', data: a }] };
    },
  };
}
const cleanRep = { signals: [sig('phishing_activities', false)], dataSources: [] };

test('an EVM transaction hash is read on-chain, and an unlimited approval it granted is a finding', async () => {
  const retrieval = anyRetrieval({ tx_receipt: {
    found: true,
    tx: { from: OWNER, to: TOKEN, value: '0', data: approveData(SPENDER_BAD), blockNumber: '19000000' },
    receipt: { status: 'success', blockNumber: '19000000' },
  } });
  const r = await createPublicScanService({ prisma, retrieval }).scan('ethereum', EVM_TX.toUpperCase().replace('0X', '0x'));
  assert.deepEqual(retrieval.calls, [['tx_receipt', { hash: EVM_TX.toUpperCase().replace('0X', '0x') }]]);
  assert.equal(r.kind, 'transaction');
  assert.equal(r.hash, EVM_TX);
  assert.equal(r.lookup.status, 'available');
  assert.equal(r.executionStatus, 'success');
  assert.equal(r.from, OWNER);
  assert.equal(r.decoded.function.name, 'approve');
  assert.equal(r.findings.length, 1);
  assert.match(r.findings[0].title, /unlimited token allowance/);
  assert.ok(!('score' in r));
});

test('a transaction the network does not know is not found, and a failed read is unavailable', async () => {
  const s1 = createPublicScanService({ prisma, retrieval: anyRetrieval({ tx_receipt: { found: false, tx: null, receipt: null } }) });
  const nf = await s1.scan('ethereum', EVM_TX);
  assert.equal(nf.lookup.status, 'not_found');
  assert.equal(nf.findings.length, 0);
  const s2 = createPublicScanService({ prisma, retrieval: anyRetrieval({ tx_receipt: 'down' }) });
  const down = await s2.scan('ethereum', EVM_TX);
  assert.deepEqual(down.lookup, { status: 'unavailable', reason: 'provider_timeout' });
});

test('an EVM contract address gets the token report and address reputation, not the wallet checks', async () => {
  const retrieval = anyRetrieval({
    evm_contract: { isContract: true, decimals: 6, totalSupply: '1000000', proxy: { kind: 'eip1967', implementation: SPENDER_OK }, codeBytes: 1200 },
    address_security: cleanRep,
    token_security: { signals: [sig('is_honeypot', true), sig('hidden_owner', false)], attributes: { token_symbol: 'BAD', token_name: 'Bad Token' } },
  });
  const r = await createPublicScanService({ prisma, retrieval }).scan('ethereum', TOKEN);
  assert.deepEqual(retrieval.calls.map((c) => c[0]).sort(), ['address_security', 'evm_contract', 'token_security']);
  assert.equal(r.kind, 'contract');
  assert.equal(r.contract.isToken, true);
  assert.equal(r.contract.proxy.kind, 'eip1967');
  assert.equal(r.report.outcome, 'potential_risk');
  assert.equal(r.report.severity, 'high');
  assert.equal(r.report.symbol, 'BAD');
  assert.deepEqual(r.report.risks, ['is_honeypot']);
  assert.match(r.report.title, /^BAD: GoPlus reports is honeypot/);
  assert.equal(r.reputation.outcome, 'no_issue_detected');
  assert.ok(!('approvals' in r));
});

test('when the code read fails, an EVM address is scanned as a wallet and says it could not tell', async () => {
  const retrieval = anyRetrieval({ evm_contract: 'down', address_security: cleanRep, approvals: { items: [] } });
  const r = await createPublicScanService({ prisma, retrieval }).scan('ethereum', OWNER);
  assert.equal(r.kind, 'wallet');
  assert.equal(r.kindChecked, false);
});

test('a Solana mint is scanned as a token: authorities read on-chain, GoPlus adds its report', async () => {
  const retrieval = anyRetrieval({
    mint_info: { kind: 'mint_info', slot: 5, mint: { mint: SOL_OWNER, status: 'ok', program: 'token-2022', decimals: 6, supply: '10', mintAuthority: null, freezeAuthority: null, permanentDelegate: USDC_MINT, extensions: ['permanentDelegate'], transferHookProgram: null, transferHookAuthority: null, transferFeeAuthority: null, pauseAuthority: null, paused: null, defaultAccountState: null } },
    token_security: { signals: [sig('freezable', false)], attributes: { token_symbol: 'XYZ' } },
  });
  const r = await createPublicScanService({ prisma: solPrisma, retrieval }).scan('solana-mainnet', SOL_OWNER);
  assert.deepEqual(retrieval.calls.map((c) => c[0]), ['mint_info', 'token_security']);
  assert.equal(r.kind, 'token');
  assert.equal(r.mint.program, 'token-2022');
  assert.equal(r.authority.severity, 'high');
  assert.deepEqual(r.authority.risks, ['permanent_delegate']);
  assert.equal(r.report.outcome, 'no_issue_detected');
  assert.equal(r.report.symbol, 'XYZ');
});

test('a Solana signature is read on-chain and lists its signers and programs', async () => {
  const keys = [SOL_OWNER, 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VxPQ5DA'];
  const retrieval = anyRetrieval({ solana_tx: { found: true, tx: { slot: 9, blockTime: 1700000000, meta: { err: null, fee: 5000 }, transaction: { message: { accountKeys: keys, header: { numRequiredSignatures: 1 }, instructions: [{ programIdIndex: 1 }] } } } } });
  const r = await createPublicScanService({ prisma: solPrisma, retrieval }).scan('solana-mainnet', SOL_SIG);
  assert.deepEqual(retrieval.calls, [['solana_tx', { signature: SOL_SIG }]]);
  assert.equal(r.kind, 'transaction');
  assert.equal(r.executionStatus, 'success');
  assert.deepEqual(r.signers, [SOL_OWNER]);
  assert.deepEqual(r.programs, [keys[1]]);
  assert.equal(r.feeLamports, 5000);
});

test('the route takes a transaction hash', async () => {
  const app = express();
  app.use(requestId());
  app.use('/scan', createPublicScanRouter({ prisma, limiter: null, retrieval: anyRetrieval({ tx_receipt: { found: false, tx: null, receipt: null } }), config: {} }));
  app.use(errorHandler(memoryLogger().logger, { isProduction: true }));
  const res = await request(app).get(`/scan/ethereum/${EVM_TX}`).expect(200);
  assert.equal(res.body.data.kind, 'transaction');
  assert.equal(res.body.data.lookup.status, 'not_found');
});
