// Coverage of one assessment (D-19 decision 6, 7 and 12). Coverage is reported beside the score, never inside it.
//
// Check states:
//   completed      the check ran and produced an outcome
//   unavailable    the check could not run now (provider timeout, error, rate limit, stale or missing data)
//   notApplicable  the network or provider structurally cannot offer the check (unsupported capability, network or asset)
//   skipped        a held token was not checked because of the per-run token budget
// A domain is `partial` when some of its checks completed and some did not.
// Level `full` means every applicable check completed and no token was skipped.
// Level `none` means nothing completed. Zero score with a level other than `full` is never "no risk".
import { NOT_APPLICABLE_REASONS } from './scoring-v2.js';

export const DOMAINS = {
  wallet_address_reputation: 'address_reputation',
  approval_spender_risk: 'approvals',
  held_token_security: 'token_security',
  solana_token_delegate: 'token_accounts',
  solana_mint_authority: 'mint_authorities',
};

export const classify = (c) => (c.status === 'completed' ? 'completed' : NOT_APPLICABLE_REASONS.has(c.unavailableReason) ? 'notApplicable' : 'unavailable');

export function coverageOf(checks, { tokensHeld = 0, tokensChecked = 0, tokenLimit = null, pricedFirst = false } = {}) {
  const byDomain = new Map();
  for (const c of checks) {
    const d = DOMAINS[c.checkId] ?? c.checkId;
    const e = byDomain.get(d) ?? { completed: 0, unavailable: 0, notApplicable: 0 };
    e[classify(c)] += 1;
    byDomain.set(d, e);
  }
  const skipped = Math.max(0, tokensHeld - tokensChecked);
  const domains = [...byDomain.entries()].map(([domain, e]) => {
    let state;
    if (e.completed && !e.unavailable) state = 'completed';
    else if (e.completed) state = 'partial';
    else if (e.unavailable) state = 'unavailable';
    else state = 'notApplicable';
    if (domain === 'token_security' && skipped > 0) state = state === 'completed' ? 'partial' : state;
    return { domain, state, ...e };
  }).sort((a, b) => (a.domain < b.domain ? -1 : 1));
  const total = { completed: 0, unavailable: 0, notApplicable: 0 };
  for (const e of byDomain.values()) for (const k of Object.keys(total)) total[k] += e[k];
  const level = total.completed === 0 ? 'none' : total.unavailable === 0 && skipped === 0 ? 'full' : 'partial';
  return { level, ...total, domains, tokens: { held: tokensHeld, checked: tokensChecked, skipped, limit: tokenLimit, pricedFirst } };
}

// Wording shown with a score. `atLeast` is true when a nonzero score may be higher with more coverage.
export function coverageNote(level, skipped) {
  if (level === 'full') return null;
  if (level === 'none') return 'No check completed.';
  const parts = ['Some checks could not run.'];
  if (skipped > 0) parts.push(`${skipped} held token${skipped === 1 ? ' was' : 's were'} not checked because of the per-run limit.`);
  return parts.join(' ');
}
