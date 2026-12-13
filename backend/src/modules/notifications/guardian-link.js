// Links from an alert into Approval Guardian, opened on one wallet and, when known, one approval.
//
// The path is plain segments only, /guardian/<walletId>[/<networkId>/<token>[/<spender>]], so
// it survives sign-in: the sign-in return path accepts plain segments and nothing else.
//   EVM:    token is the ERC-20 contract, spender the approved address.
//   Solana: token is the token account, spender the delegate (optional: one delegate per account).
// The page matches the approval it reads on-chain now. A link never revokes anything by itself.

import { CHECKS } from '../security/rules.js';

const SEG = /^[A-Za-z0-9_-]{1,100}$/;
const MAX_PATH = 200; // same cap as the sign-in return path
export const GUARDIAN_PATH_RE = /^\/guardian\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+){0,3}$/;

export function guardianPath({ walletId, networkId = null, token = null, spender = null }) {
  if (!SEG.test(String(walletId ?? ''))) return null;
  const base = `/guardian/${walletId}`;
  if (!networkId || !token || !SEG.test(networkId) || !SEG.test(token)) return base;
  let p = `${base}/${networkId}/${token}`;
  if (spender && SEG.test(spender)) p += `/${spender}`;
  return p.length <= MAX_PATH ? p : base;
}

// The approval a finding is about, from its key `${checkId}:${networkId}:${targetRef}`.
export function guardianPathForFinding(finding, walletId) {
  const key = String(finding?.findingKey ?? '');
  const a = key.indexOf(':');
  const b = key.indexOf(':', a + 1);
  if (a < 1 || b < 0) return null;
  const checkId = key.slice(0, a);
  const networkId = key.slice(a + 1, b);
  const ref = key.slice(b + 1);
  if (checkId === CHECKS.approvalSpenderRisk.id) {
    const [token, spender] = ref.split('|');
    if (!token || !spender) return null;
    return guardianPath({ walletId, networkId, token, spender });
  }
  if (checkId === CHECKS.solanaTokenDelegate.id) return guardianPath({ walletId, networkId, token: ref });
  return null;
}

// Whether a guardian path names one approval (network and token), not only a wallet.
export const namesApproval = (path) => GUARDIAN_PATH_RE.test(String(path ?? '')) && String(path).split('/').length >= 5;

const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/;

// A URL Telegram accepts on an inline button: https on a public host name. Telegram refuses
// other schemes and host names it cannot open, and a refused button fails the whole message,
// so anything doubtful gets no button (the link stays in the text).
export function buttonUrl(appUrl, path) {
  if (!appUrl || typeof path !== 'string' || !path.startsWith('/')) return null;
  let u;
  try {
    u = new URL(path, appUrl);
  } catch {
    return null;
  }
  const host = u.hostname;
  if (u.protocol !== 'https:' || u.username || u.password || !host.includes('.') || host === 'localhost' || host.endsWith('.localhost') || IPV4.test(host) || host.startsWith('[')) return null;
  return u.href.length <= 512 ? u.href : null;
}

const WALLET_PATH = /^\/wallets\/([A-Za-z0-9_-]+)$/;

// The one action button for an alert, or null:
//   an alert about one approval or delegate: Revoke in Approval Guardian, on that approval;
//   a risky transaction: Check approvals, Approval Guardian on that wallet.
export function alertAction(n) {
  if (namesApproval(n?.link)) return { text: 'Revoke in Approval Guardian', path: n.link };
  const w = WALLET_PATH.exec(String(n?.link ?? ''));
  if (w && n.kind === 'activity' && (n.severity === 'high' || n.severity === 'critical')) return { text: 'Check approvals', path: `/guardian/${w[1]}` };
  return null;
}

// The Telegram inline keyboard for an alert, or null when there is no action or no usable URL.
export function alertButtons(n, appUrl) {
  const a = alertAction(n);
  const url = a && buttonUrl(appUrl, a.path);
  return url ? [[{ text: a.text, url }]] : null;
}
