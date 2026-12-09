// D-23 audit harness. READ ONLY: it feeds synthetic check records to the existing scoring v1-provisional
// and prints what it returns. It changes nothing and touches no database or provider.
//   node scripts/d23-audit-scenarios.js
import { scoreChecks, SCORING_V1 } from '../src/modules/security/scoring.js';

let n = 0;
const mk = (checkId, targetType, targetRef, outcome, severity, confidence = 'medium') => ({
  checkId, checkVersion: 1, targetType, targetRef, status: 'completed', outcome, confidence,
  finding: outcome === 'no_issue_detected' ? null : { severity, title: `${checkId} ${severity}`, uncertaintyNote: null },
  id: `c${n++}`,
});
const clean = (checkId, t = 'wallet', ref = '0xw') => mk(checkId, t, ref, 'no_issue_detected', null);
const down = (checkId, t = 'wallet', ref = '0xw') => ({ checkId, checkVersion: 1, targetType: t, targetRef: ref, status: 'unavailable', outcome: null, unavailableReason: 'provider_error', confidence: null });
const appr = (tok, sp, sev, o = 'potential_risk', c = 'medium') => mk('approval_spender_risk', 'approval', `${tok}|${sp}`, o, sev, c);
const tokc = (ref, sev, o = 'potential_risk', c = 'medium') => mk('held_token_security', 'token', ref, o, sev, c);
const addr = (sev, c = 'medium') => mk('wallet_address_reputation', 'wallet', '0xw', 'potential_risk', sev, c);
const del = (acct, sev) => mk('solana_token_delegate', 'token_account', acct, 'confirmed_finding', sev, 'high');
const mint = (m, sev) => mk('solana_mint_authority', 'token', m, 'confirmed_finding', sev, 'high');

const scenarios = [
  ['S01 provider-reported sanction (potential, medium confidence)', [addr('critical')]],
  ['S02 on-chain confirmed permanent delegate (confirmed, high)', [mint('M1', 'high')]],
  ['S03 on-chain confirmed delegate over full balance (confirmed, medium)', [del('A1', 'medium')]],
  ['S04 EVM unlimited approval to unverified contract (potential, low)', [appr('0xt', '0xs', 'low')]],
  ['S05 same as S04, low confidence', [appr('0xt', '0xs', 'low', 'potential_risk', 'low')]],
  ['S06 high potential, low confidence (boundary)', [addr('high', 'low')]],
  ['S07 critical potential, low confidence (boundary)', [addr('critical', 'low')]],
  ['S08 same spender, 5 tokens (EVM)', [1, 2, 3, 4, 5].map((i) => appr(`0xt${i}`, '0xs', 'low'))],
  ['S09 same delegate, 5 token accounts (Solana)', [1, 2, 3, 4, 5].map((i) => del(`A${i}`, 'low'))],
  ['S10 same token flagged by approval check and token check', [appr('0xt', '0xs', 'high'), tokc('0xt', 'high')]],
  ['S11 one token, five medium flags vs one flag (both medium)', [tokc('0xt', 'medium')]],
  ['S12 ten different medium tokens', Array.from({ length: 10 }, (_, i) => tokc(`0x${i}`, 'medium'))],
  ['S13 one high plus ten lows', [addr('high'), ...Array.from({ length: 10 }, (_, i) => tokc(`0x${i}`, 'low'))]],
  ['S14 only address reputation completed clean, approvals and tokens unavailable (EVM)', [clean('wallet_address_reputation'), down('approval_spender_risk'), down('held_token_security')]],
  ['S15 Solana: token accounts unavailable, address check permanently unavailable, one token clean', [down('wallet_address_reputation'), down('solana_token_delegate'), down('solana_mint_authority'), clean('held_token_security', 'token', 'M1')]],
  ['S16 all unavailable', [down('wallet_address_reputation'), down('approval_spender_risk')]],
  ['S17 one potential medium and 50 clean checks', [tokc('0xt', 'medium'), ...Array.from({ length: 50 }, (_, i) => clean('held_token_security', 'token', `0xc${i}`))]],
  ['S18 one potential medium, five unavailable', [tokc('0xt', 'medium'), ...Array.from({ length: 5 }, (_, i) => down('held_token_security', 'token', `0xd${i}`))]],
  ['S19 four lows in four groups', Array.from({ length: 4 }, (_, i) => tokc(`0x${i}`, 'low'))],
  ['S20 fifty lows in fifty groups', Array.from({ length: 50 }, (_, i) => tokc(`0x${i}`, 'low'))],
];

console.log(`scoring ${SCORING_V1.id}`);
console.log('scenario | score | category | groups | extra | unavailable | completedNoIssue');
for (const [name, checks] of scenarios) {
  const r = scoreChecks(checks);
  if (!r) { console.log(`${name} | no assessment`); continue; }
  const e = r.explanation;
  console.log(`${name} | ${r.score} | ${r.category} | ${e.contributions.length} | ${e.extraPoints} | ${e.unavailableChecks} | ${e.completedNoIssue}`);
}
// Boundary sweep: the score at which each category begins and ends, and which severity base can reach it.
const probe = (sev, conf) => scoreChecks([tokc('0x1', sev, 'potential_risk', conf)]).score;
console.log('base scores (potential, medium confidence):', ['low', 'medium', 'high', 'critical'].map((s) => `${s}=${probe(s, 'medium')}`).join(' '));
console.log('base scores (potential, low confidence):   ', ['low', 'medium', 'high', 'critical'].map((s) => `${s}=${probe(s, 'low')}`).join(' '));
