// Telegram bot commands. A chat linked to a CUPA account reads that account through the same
// services the app uses, with the same ownership checks. A chat that is not linked can only run
// the public quick scan, under the same limits as the landing page.
//
// Layout of every reply: the verdict first, in bold, then one fact per line, then the next step.
// Bold (b) marks only what matters: a verdict, a count, an amount, the next step. Never a sentence.
//
// The bot never asks for a seed phrase, a private key or a password, and it never moves money.
import { AppError, TooManyRequestsError } from '../../utils/errors.js';
import { SCAN_NETWORKS } from '../public-scan/public-scan.service.js';
import { investigationDto } from '../investigator/investigator.service.js';
import { ACTIVE_WALLETS, isVerifiedAccount } from '../auth/wallet-auth.js';
import { registerBody } from '../wallets/wallet.validation.js';
import { b } from './telegram-format.js';
import { buttonUrl, guardianPath } from './guardian-link.js';

const SEVERITY_LABEL = { critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low', informational: 'Informational' };
const CATEGORY_LABEL = { critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low', informational: 'No indicators' };
const SEVERITY_ORDER = ['critical', 'high', 'medium', 'low', 'informational'];
const NETWORK_ALIASES = {
  sol: 'solana-mainnet', solana: 'solana-mainnet', 'solana-mainnet': 'solana-mainnet',
  eth: 'ethereum', ethereum: 'ethereum', base: 'base', arbitrum: 'arbitrum', arb: 'arbitrum',
  bnb: 'bnb-smart-chain', bsc: 'bnb-smart-chain', 'bnb-smart-chain': 'bnb-smart-chain', polygon: 'polygon', matic: 'polygon',
  monad: 'monad', mon: 'monad',
};
const REASON = {
  rate_limited: 'the data provider is busy',
  provider_timeout: 'the data provider took too long',
  missing_data: 'the data provider returned no usable signals',
  unsupported_network: 'it is not available on this network',
};
const MAX_TEXT = 3900;
const LINK_HOW = 'To see your wallets and alerts here, open CUPA, go to Notifications, press Link Telegram, then press Start.';

// The bot's commands, in the order BotFather shows them. The /setcommands text is built from this list.
export const BOT_COMMANDS = [
  ['scan', 'Scan an address, token, contract or transaction'],
  ['wallets', 'Your saved wallets and their scores'],
  ['portfolio', 'Total value and largest holdings'],
  ['findings', 'Open findings, worst first'],
  ['approvals', 'Approvals and delegates on a wallet'],
  ['check', 'Run the security checks on a wallet now'],
  ['add', 'Watch a new address'],
  ['monitor', 'Live alerts when a wallet sends, receives or swaps'],
  ['alerts', 'Your latest alerts'],
  ['alerts_on', 'Send your alerts to this chat'],
  ['alerts_off', 'Stop sending alerts to this chat'],
  ['ask', 'Ask the AI Investigator about your wallets'],
  ['answer', 'Your latest Investigator answer'],
  ['report', 'Your latest Investigator answer as a PDF'],
  ['help', 'What this bot can do'],
];
// Commands that read or change the linked account.
const ACCOUNT_COMMANDS = new Set(BOT_COMMANDS.map(([c]) => c).filter((c) => !['scan', 'help'].includes(c)));

const short = (a) => (a && a.length > 14 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a ?? '');
const when = (iso) => (iso ? `${iso.slice(0, 16).replace('T', ' ')} UTC` : '');
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// Splits long text on line breaks so each message stays under Telegram's limit.
export function chunkText(text, max = MAX_TEXT) {
  const out = [];
  let cur = '';
  for (const line of String(text).split('\n')) {
    let rest = line;
    while (rest.length > max) {
      if (cur) { out.push(cur); cur = ''; }
      out.push(rest.slice(0, max));
      rest = rest.slice(max);
    }
    if (cur && cur.length + 1 + rest.length > max) { out.push(cur); cur = rest; } else cur = cur ? `${cur}\n${rest}` : rest;
  }
  if (cur || !out.length) out.push(cur);
  return out;
}

// Same rules as the app's score headline: never says "safe", and a zero without full coverage is neutral.
export function scoreLine(network) {
  const a = network.assessment;
  if (!a) return network.unavailableChecks?.length ? 'Not assessed: every check was unavailable' : 'Not assessed yet';
  if (a.score === 0) {
    if (a.state === 'no_indicators_partial') return 'No risk indicators in the checks that ran, but coverage is incomplete';
    if (a.state === 'no_indicators_unknown_coverage') return 'No risk indicators in completed checks. Coverage was not recorded';
    return 'No risk indicators in completed checks';
  }
  return `${CATEGORY_LABEL[a.category] ?? a.category} risk, ${a.atLeast ? 'at least ' : ''}${a.score} of 100`;
}

// The model writes **bold** and "- " lists for the app. In a chat they become bold marks and bullets.
export function chatMarkup(text) {
  return String(text)
    .split('\n')
    .map((line) => line.replace(/^\s*[-*•]\s+/, '• ').replace(/\*\*([^*\n]+)\*\*/g, (_, x) => b(x)).replace(/\*\*/g, ''))
    .join('\n');
}

// An investigation as a chat message. Used by /answer and by the worker when an answer is ready.
export function investigationText(inv) {
  const head = `${b('You asked:')} ${inv.question}`;
  if (inv.status === 'queued' || inv.status === 'running') return `${head}\n\nCUPA is still working on this answer. It will be sent here when it is ready.`;
  if (inv.status === 'failed') return `${head}\n\n${b('Not answered.')} ${inv.failureReason ?? 'Ask again.'}`;
  const notes = (inv.guardNotes ?? []).map((n) => n.text).filter(Boolean);
  const body = inv.explanation
    ? chatMarkup(inv.explanation)
    : 'There is no written answer for this question. Open it on the Investigator page in CUPA to see the checks that ran.';
  return [head, '', body, ...(notes.length ? ['', ...notes] : []), '', `${b('Next:')} /report for this answer as a PDF.`].join('\n');
}

// Worker side: sends a finished investigation to the chat linked to its owner. Nothing is sent
// when the chat was unlinked in the meantime or the bot token is not set.
export async function sendInvestigationToTelegram({ prisma, sender, investigationId }) {
  if (!sender?.configured) return { sent: false };
  const row = await prisma.investigation.findUnique({ where: { id: investigationId } });
  if (!row) return { sent: false };
  const link = await prisma.telegramLink.findUnique({ where: { userId: row.userId } });
  if (!link) return { sent: false };
  for (const t of chunkText(investigationText(investigationDto(row)))) await sender.sendMessage(link.chatId, t);
  return { sent: true };
}

function helpText(linked) {
  if (!linked) {
    return [
      b('This chat is not linked to a CUPA account.'),
      '',
      `${b('/scan')} <address or transaction> [network]`,
      'Tells you what you sent and checks it:',
      '• a wallet, for token delegates or risky approvals',
      '• a token or contract, for flags such as a honeypot or freeze authority',
      '• a transaction, for what it did and any approval it granted',
      '',
      'Networks: solana, ethereum, base, arbitrum, bnb, polygon, monad. Solana input scans on Solana. A 0x address or hash scans on Ethereum unless you name another network.',
      '',
      `${b('To use your account here:')} ${LINK_HOW.replace('To see your wallets and alerts here, open', 'open')}`,
    ].join('\n');
  }
  return [
    b('This chat is linked to your CUPA account.'),
    '',
    ...BOT_COMMANDS.map(([c, d]) => `/${c} - ${d}`),
    '',
    'Wallet commands take the number from /wallets, for example /approvals 1.',
    'CUPA never asks for your seed phrase or private keys.',
  ].join('\n');
}

export function parseCommand(text) {
  const m = /^\/([A-Za-z0-9_]+)(?:@\w+)?(?:\s+([\s\S]*))?$/.exec(String(text ?? '').trim());
  if (!m) return null;
  return { name: m[1].toLowerCase(), args: (m[2] ?? '').trim() };
}

/**
 * @param {object} p
 * @param {object} p.prisma
 * @param {object} [p.limiter]   shared rate limiter
 * @param {object} p.services    { wallets, security, publicScan, investigator, notifications }
 * @param {object} [p.log]
 */
export function createTelegramBot({ prisma, limiter = null, services, log = null, appUrl = null }) {
  const { wallets, security, publicScan, investigator, notifications, portfolio = null, protection = null, monitoring = null } = services;
  const inApp = (path, words) => (appUrl ? `${appUrl}${path}` : words);

  // The CUPA account linked to this chat, as the services' auth object. Null when not linked or
  // when the account can no longer use CUPA.
  async function accountFor(chatId) {
    const link = await prisma.telegramLink.findUnique({ where: { chatId: BigInt(chatId) } });
    if (!link) return null;
    const user = await prisma.user.findUnique({ where: { id: link.userId }, select: { id: true, status: true, deletedAt: true, emailVerifiedAt: true, walletIdentities: ACTIVE_WALLETS } });
    if (!user || user.status !== 'active' || user.deletedAt) return null;
    return { userId: user.id, sessionId: null, verified: isVerifiedAccount(user) };
  }

  async function walletsText(auth) {
    const { items } = await wallets.listWallets(auth, { limit: 10 });
    if (!items.length) return `${b('No saved wallets yet.')}\n\n${b('Next:')} /add and an address to watch one.`;
    const lines = [`${b('Your wallets')} · ${items.length}${items.length === 10 ? ', newest first' : ''}`];
    let open = 0;
    for (const [i, w] of items.entries()) {
      lines.push('', `${i + 1}. ${w.label ? `${b(w.label)} (${short(w.address)})` : b(short(w.address))}`);
      const sec = await security.walletSecurity(auth, w.id);
      if (!sec.networks.length) lines.push('No networks selected for checks');
      for (const n of sec.networks) {
        open += n.findings.length;
        const found = n.findings.length ? `, ${plural(n.findings.length, 'open finding')}` : '';
        const pending = n.assessmentPending ? ', a new check is running' : '';
        lines.push(`${n.name}: ${b(scoreLine(n))}${found}${pending}`);
      }
    }
    lines.push('', `${b('Next:')} ${open ? '/findings to see what was found, ' : ''}/approvals 1 for approvals, /check 1 to check again.`);
    return lines.join('\n');
  }

  async function findingsText(auth) {
    const { counts, items } = await security.threats(auth, { status: 'open' });
    if (!items.length) return `${b('No open findings')} on your wallets.\n\nThat covers the checks that ran. /wallets shows any that could not.`;
    const summary = SEVERITY_ORDER.filter((s) => counts[s]).map((s) => `${counts[s]} ${SEVERITY_LABEL[s].toLowerCase()}`).join(', ');
    const lines = [`${b(plural(items.length, 'open finding'))}: ${summary}.`, ''];
    for (const f of items.slice(0, 10)) {
      const where = [f.walletLabel ?? short(f.walletAddress), f.networkName].filter(Boolean).join(', ');
      lines.push(`${b(SEVERITY_LABEL[f.severity])}: ${f.title}${where ? ` (${where})` : ''}`);
    }
    if (items.length > 10) lines.push('', `${items.length - 10} more are in the Threat Centre in CUPA.`);
    lines.push('', `${b('Next:')} /approvals 1 to see what can be revoked, or /ask why a finding matters.`);
    return lines.join('\n');
  }

  function telegramPref(prefs) {
    return prefs.externalChannels.find((c) => c.channel === 'telegram');
  }

  async function alertsText(auth) {
    const [{ items }, prefs] = await Promise.all([notifications.list(auth, { unread: false, cursor: undefined, limit: 5 }), notifications.preferences(auth)]);
    const tg = telegramPref(prefs);
    const lines = [];
    if (!items.length) lines.push(b('No alerts yet.'));
    else {
      lines.push(b('Your latest alerts'));
      for (const n of items) lines.push('', `${b(n.kind === 'activity' && n.severity === 'informational' ? 'Activity' : SEVERITY_LABEL[n.severity] ?? n.severity)}, ${when(n.createdAt)}`, n.title);
    }
    lines.push('', tg?.enabled
      ? `Telegram alerts are ${b('on')}, for ${tg.minSeverity} severity and above, plus wallet activity. Send /alerts_off to stop them.`
      : `Telegram alerts are ${b('off')}. Send /alerts_on to get them here.`);
    if (prefs.activity === false) lines.push('Wallet activity alerts are off in Notifications, so only risky transactions alert you.');
    return lines.join('\n');
  }

  async function setAlerts(auth, enabled) {
    const prefs = await notifications.setPreferences(auth, { channel: 'telegram', enabled });
    const tg = telegramPref(prefs);
    return enabled
      ? `Telegram alerts are ${b('on')}. CUPA will send alerts of ${tg?.minSeverity ?? 'medium'} severity and above to this chat, and each send, receive and swap of a monitored wallet.\n\n${b('Next:')} /monitor 1 to turn on live monitoring for a wallet.`
      : `Telegram alerts are ${b('off')}. CUPA will not send alerts to this chat. Send /alerts_on to turn them back on.`;
  }

  // A wallet named by its number in /wallets, its label or its address. One wallet needs no name.
  async function pickWallet(auth, arg, command) {
    const { items } = await wallets.listWallets(auth, { limit: 10 });
    if (!items.length) return { text: `${b('No saved wallets yet.')}\n\n${b('Next:')} /add and an address to watch one.` };
    const a = arg.trim().toLowerCase();
    if (!a) {
      if (items.length === 1) return { wallet: items[0] };
      return { text: `Which wallet? Send its number from /wallets, for example ${b(`/${command} 1`)}.` };
    }
    if (/^\d+$/.test(a)) {
      const i = Number(a);
      if (i >= 1 && i <= items.length) return { wallet: items[i - 1] };
      return { text: `There is no wallet ${a}. You have ${plural(items.length, 'wallet')}. Send /wallets to see them.` };
    }
    const hit = items.find((w) => (w.label ?? '').toLowerCase() === a || w.address.toLowerCase() === a);
    return hit ? { wallet: hit } : { text: `No saved wallet is called ${arg.trim()}. Send /wallets and use its number.` };
  }
  const nameOf = (w) => (w.label ? `${w.label} (${short(w.address)})` : short(w.address));

  async function checkText(auth, arg) {
    const pick = await pickWallet(auth, arg, 'check');
    if (!pick.wallet) return pick.text;
    const r = await security.requestAssessment(auth, pick.wallet.id);
    if (!r.networks) return `${b(nameOf(pick.wallet))} has no networks selected for checks. Choose them on its wallet page in CUPA.`;
    return [
      `${b('Checks started')} on ${nameOf(pick.wallet)}, ${plural(r.networks, 'network')}.`,
      '',
      `${b('Next:')} /wallets in about a minute for the new score.`,
    ].join('\n');
  }

  const usd = (v) => `$${Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const networkLabel = (id) => ({ 'solana-mainnet': 'Solana', ethereum: 'Ethereum', base: 'Base', arbitrum: 'Arbitrum', 'bnb-smart-chain': 'BNB Chain', polygon: 'Polygon', monad: 'Monad' }[id] ?? id);

  async function portfolioText(auth) {
    if (!portfolio) return 'The portfolio cannot be read from this chat yet. Open Portfolio in CUPA.';
    await limiter?.hit('portfolio_user', auth.userId);
    const p = await portfolio.portfolio(auth, {});
    if (!p.wallets?.length) return `${b('No saved wallets yet.')}\n\n${b('Next:')} /add and an address to watch one.`;
    const t = p.totals;
    const lines = [`${b('Portfolio')} · ${b(usd(t.valuedUsd))}`, `${plural(t.wallets, 'wallet')}, ${plural(t.networks, 'network')}, ${plural(t.valuedAssets, 'priced asset')}`];
    if (p.changes?.available && p.changes.totals?.changeUsd !== undefined) {
      const c = p.changes.totals.changeUsd;
      lines.push(`7 days: ${b(`${c >= 0 ? '+' : '-'}${usd(Math.abs(c))}`)}`);
    }
    const priced = p.assets.filter((a) => a.valued).slice(0, 5);
    if (priced.length) {
      lines.push('', b('Largest holdings'));
      for (const a of priced) lines.push(`• ${a.symbol ?? 'Unnamed token'} on ${networkLabel(a.networkId)}: ${b(usd(a.valueUsd))}${a.amount ? ` (${a.amount})` : ''}`);
    }
    const notes = [];
    if (t.unpricedAssets) notes.push(`${plural(t.unpricedAssets, 'token')} without a price ${t.unpricedAssets === 1 ? 'is' : 'are'} not counted.`);
    if (t.networksUnavailable) notes.push(`${plural(t.networksUnavailable, 'network')} could not be read just now, so the total is lower than it may be.`);
    else if (t.networksPartial) notes.push(`${plural(t.networksPartial, 'network')} was only partly read.`);
    if (notes.length) lines.push('', ...notes);
    lines.push('', `Read live from the providers just now. ${b('Next:')} /wallets for risk scores.`);
    return lines.join('\n');
  }

  // Why a network's approvals could not be read, in plain words. A network the provider
  // does not cover says so, so it is not mistaken for a passing glitch.
  function unreadLine(n, solana) {
    const reason = n.list?.status === 'unavailable' ? n.list.reason : n.allowanceRead?.reason;
    if (!solana && (reason === 'unsupported_capability' || reason === 'unsupported_network')) {
      return `${n.name}: approvals are not supported on this network yet, so CUPA cannot list them.`;
    }
    if (n.list?.status === 'unavailable' && reason === 'missing_data') {
      return `${n.name}: GoPlus only has part of this wallet's approvals right now, so the list is not shown. CUPA asks again on the next check.`;
    }
    if (reason === 'rate_limited') return `${n.name}: the data provider is busy. Try /approvals again in a minute.`;
    return `${n.name}: could not be read just now. That is not a sign there are none.`;
  }

  async function approvalsText(auth, arg) {
    if (!protection) return 'Approvals cannot be read from this chat yet. Open Approval Guardian in CUPA.';
    const pick = await pickWallet(auth, arg, 'approvals');
    if (!pick.wallet) return pick.text;
    await limiter?.hit('guardian_user', auth.userId);
    const g = await protection.approvals(auth, pick.wallet.id);
    const all = g.networks.flatMap((n) => n.items.map((a) => ({ ...a, networkName: n.name })));
    const active = all.filter((a) => a.state === 'active');
    const unread = g.networks.filter((n) => n.list?.status === 'unavailable' || n.allowanceRead?.status === 'unavailable');
    const solana = g.ecosystem === 'solana';
    const what = solana ? 'token delegate' : 'active approval';
    const lines = [`${b(nameOf(pick.wallet))}`];
    if (!active.length) {
      lines.push(unread.length ? `${b('Not fully read.')} No ${what}s found in what could be read.` : `${b(`No ${what}s.`)} No other address can spend tokens from this wallet.`);
    } else {
      const unlimited = active.filter((a) => a.isUnlimited).length;
      lines.push(`${b(plural(active.length, what))}${unlimited ? `, ${b(`${unlimited} unlimited`)}` : ''}`, '');
      for (const a of active.slice(0, 8)) {
        if (a.kind === 'delegate') lines.push(`• Delegate ${short(a.spender.address)} on token account ${short(a.token.address)}${a.isUnlimited ? `: ${b('whole balance')}` : ''}`);
        else lines.push(`• ${a.token.symbol ?? short(a.token.address)} to ${a.spender.name ?? short(a.spender.address)} on ${a.networkName}${a.isUnlimited ? `: ${b('unlimited')}` : ''}`);
      }
      if (active.length > 8) lines.push(`${active.length - 8} more in Approval Guardian.`);
    }
    for (const n of unread) lines.push('', unreadLine(n, solana));
    const buttons = [];
    if (active.length) {
      const shown = active.slice(0, 8);
      lines.push('', g.connected
        ? `${b('To revoke:')} ${buttonUrl(appUrl, '/guardian') ? 'tap a button below, or open' : 'open'} ${inApp(guardianPath({ walletId: pick.wallet.id }), 'Approval Guardian in CUPA')} and press Revoke. You sign it in your own wallet. CUPA never signs for you.`
        : `${b('To revoke:')} this wallet is watch-only. Connect it on its page in CUPA first${appUrl ? ` (${appUrl}/wallets/${pick.wallet.id})` : ''}, then press Revoke in Approval Guardian.`);
      if (g.connected) {
        for (const a of shown) {
          const url = buttonUrl(appUrl, guardianPath({ walletId: pick.wallet.id, networkId: a.networkId, token: a.token.address, spender: a.spender.address }));
          const what = a.kind === 'delegate' ? `delegate ${short(a.spender.address)}` : `${a.token.symbol ?? short(a.token.address)} · ${a.spender.name ?? short(a.spender.address)}`;
          if (url) buttons.push([{ text: `Revoke ${what}`.slice(0, 60), url }]);
        }
      } else {
        const url = buttonUrl(appUrl, `/wallets/${pick.wallet.id}`);
        if (url) buttons.push([{ text: 'Connect wallet to revoke', url }]);
      }
    }
    return { text: lines.join('\n'), buttons: buttons.length ? buttons : null };
  }

  const EVM_RE = /^0x[0-9a-fA-F]{40}$/;
  const SOL_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
  // Every network CUPA has for this kind of address, Solana first, read from the same list the
  // app's Add wallet form shows. Adding from Telegram picks all of them, like Select all in the app.
  async function networksFor(ecosystem) {
    return (await wallets.listNetworks()).filter((n) => n.ecosystem === ecosystem).map((n) => n.id);
  }

  // The saved wallet with this address, if any. Addresses are compared without case.
  async function savedWallet(auth, address) {
    const a = address.toLowerCase();
    let cursor;
    for (let page = 0; page < 10; page += 1) {
      const { items, nextCursor } = await wallets.listWallets(auth, { limit: 100, ...(cursor ? { cursor } : {}) });
      const hit = items.find((w) => w.address.toLowerCase() === a);
      if (hit || !nextCursor) return hit ?? null;
      cursor = nextCursor;
    }
    return null;
  }

  async function addText(auth, args) {
    const [address, ...rest] = args.split(/\s+/).filter(Boolean);
    if (!address) return `Add an address after /add, for example ${b('/add <Solana address> savings')} or ${b('/add 0x… trading')}.`;
    const evm = EVM_RE.test(address);
    if (!evm && !SOL_RE.test(address)) return 'Enter a public Solana or EVM (0x…) wallet address. CUPA never needs a seed phrase or private key.';
    const nets = [];
    const words = [];
    for (const w of rest) {
      const id = NETWORK_ALIASES[w.toLowerCase()];
      if (id) nets.push(id); else words.push(w);
    }
    if (nets.includes('solana-mainnet') && evm) return 'That is an EVM address. Name an EVM network, for example /add 0x… base.';
    if (!evm && nets.some((n) => n !== 'solana-mainnet')) return 'That is a Solana address. Send it without an EVM network.';
    const networks = [...new Set(nets.length ? nets : await networksFor(evm ? 'evm' : 'solana'))];
    const label = words.length ? words.join(' ') : undefined;
    const narrowed = evm && nets.length > 0;
    const moreHint = narrowed ? ' To watch it on another network later, send /add with the address and that network.' : '';

    // Already saved: add the networks it is missing instead of refusing the address.
    const saved = await savedWallet(auth, address);
    if (saved) {
      const has = new Set((saved.networks ?? []).filter((n) => n.monitoringSelected !== false).map((n) => n.networkId));
      const missing = networks.filter((n) => !has.has(n));
      if (!missing.length) {
        return [
          `${b('Already watching')} ${nameOf(saved)} on ${networks.map(networkLabel).join(', ')}.`,
          '',
          `${b('Next:')} /wallets for its score.`,
        ].join('\n');
      }
      await wallets.addNetworks(auth, saved.id, missing);
      let started = false;
      try { started = Boolean((await security.requestAssessment(auth, saved.id)).queued); } catch { /* the networks were added */ }
      let live = false;
      try { if (monitoring) { await monitoring.setEnabled(auth, saved.id, { enabled: true, networks: missing }); live = true; } } catch { /* the networks were added */ }
      return [
        `${b('Added')} ${missing.map(networkLabel).join(', ')} to ${nameOf(saved)}.`,
        started ? 'Security checks are running on its networks.' : 'Send /check to run security checks on them.',
        live ? 'Live monitoring is on for the added networks.' : 'Send /monitor to turn on live alerts for them.',
        '',
        `${b('Next:')} /wallets in about a minute for its score.`,
      ].join('\n');
    }

    const body = registerBody({ address, accessType: 'watch_only', networks, ...(label ? { label } : {}) });
    const w = await wallets.registerWatchOnly(auth, body);
    let started = false;
    try { started = Boolean((await security.requestAssessment(auth, w.id)).queued); } catch { /* the add already succeeded */ }
    // Added from Telegram to get its alerts here, so live monitoring starts with it.
    let live = false;
    try { if (monitoring) { await monitoring.setEnabled(auth, w.id, { enabled: true }); live = true; } } catch { /* the add already succeeded */ }
    return [
      `${b('Now watching')} ${nameOf(w)} on ${networks.map(networkLabel).join(', ')}.`,
      started ? 'The first security checks are running.' : 'Send /check to run the first security checks.',
      live ? `Live monitoring is on: each send, receive and swap is alerted, about every 5 minutes${networks.length > 1 ? ', on every network above' : ''}.` : 'Send /monitor to turn on live alerts for it.',
      '',
      `${b('Next:')} /wallets in about a minute for its score.${moreHint}`,
    ].join('\n');
  }

  async function monitorText(auth, args) {
    if (!monitoring) return 'Live monitoring cannot be changed from here right now. Turn it on from the wallet page in CUPA.';
    const words = args.split(/\s+/).filter(Boolean);
    const last = words.at(-1)?.toLowerCase();
    const enabled = last !== 'off';
    if (last === 'on' || last === 'off') words.pop();
    const pick = await pickWallet(auth, words.join(' '), 'monitor');
    if (!pick.wallet) return pick.text;
    const r = await monitoring.setEnabled(auth, pick.wallet.id, { enabled });
    const names = (r.networks ?? []).map((n) => n.name ?? networkLabel(n.networkId));
    if (!names.length) return `${b(nameOf(pick.wallet))} has no networks to monitor. Choose them on its wallet page in CUPA.`;
    if (!enabled) return `${b('Live monitoring is off')} for ${nameOf(pick.wallet)}. Security checks still run when you send /check.`;
    const tg = telegramPref(await notifications.preferences(auth));
    return [
      `${b('Live monitoring is on')} for ${nameOf(pick.wallet)} on ${names.join(', ')}.`,
      'CUPA looks about every 5 minutes and alerts each send, receive and swap. A risky one, such as a scam token or a flagged address, is marked high.',
      '',
      tg?.enabled ? `${b('Next:')} nothing. Alerts come to this chat and to Notifications in CUPA.` : `${b('Next:')} /alerts_on to get these alerts in this chat.`,
    ].join('\n');
  }

  const why = (reason) => REASON[reason] ?? 'the data provider could not be reached';
  const flagLine = (c) => `${b(SEVERITY_LABEL[c.severity] ?? 'Flag')}: ${c.title}`;
  // The verdict that opens a scan: flags found, a check that could not run, or nothing in what ran. Never "safe".
  const verdict = (flags, gaps) => (flags
    ? b(`Needs attention: ${plural(flags, 'risk flag')}`)
    : gaps ? b('Partly checked: some checks could not run') : b('No risk flags in the checks that ran'));

  function scanTransactionText(r) {
    const lines = [`Transaction ${short(r.hash)} on ${r.network.name}`];
    if (r.lookup.status === 'unavailable') {
      lines.push('', `${b('Not read.')} It could not be read, because ${why(r.lookup.reason)}. Try again in a moment.`);
      return lines.join('\n');
    }
    if (r.lookup.status === 'not_found') {
      lines.push('', `${b('Not found.')} ${r.network.name} has no transaction with this ${r.ecosystem === 'solana' ? 'signature' : 'hash'}. It may be on another network: add one, for example /scan 0x… base.`);
      return lines.join('\n');
    }
    lines.push(verdict(r.findings.length, 0), '');
    lines.push(...r.facts.slice(0, 6));
    if (r.ecosystem === 'evm') {
      lines.push('', `From ${short(r.from)}${r.to ? ` to ${short(r.to)}` : ''}`);
      if (r.decoded?.function?.name) lines.push(`Call: ${r.decoded.function.name}`);
    } else {
      lines.push('', `Signed by ${r.signers.map(short).join(', ') || 'no one listed'}`, `Programs: ${r.programs.map(short).join(', ') || 'none'}`);
    }
    if (r.findings.length) lines.push('', ...r.findings.map((f) => `${flagLine(f)}. ${f.note}`));
    lines.push('', 'Read on-chain just now. Nothing is stored and no score is given.');
    return lines.join('\n');
  }

  function scanTokenText(r) {
    const name = r.report.symbol ? `${r.report.symbol} ` : '';
    const lines = [`Quick scan of ${name}${short(r.address)} on ${r.network.name}`];
    const body = [];
    let flags = 0;
    let gaps = 0;
    if (r.kind === 'token') {
      body.push('This is a token (Solana mint).', '');
      if (r.authority.status === 'unavailable') { gaps += 1; body.push(`Its authorities could not be read, because ${why(r.authority.unavailableReason)}.`); }
      else if (r.authority.outcome === 'confirmed_finding') { flags += 1; body.push(flagLine(r.authority)); }
      else body.push('No authority can freeze holders, move their balance or pause transfers.');
      body.push(`Mint authority: ${r.mint.mintAuthority ? short(r.mint.mintAuthority) : 'none, so supply is fixed'}`);
    } else {
      body.push(r.contract.isToken ? 'This is a token contract.' : 'This is a contract.', '');
      if (r.contract.proxy) body.push('It is a proxy, so its owner can change the code behind it.');
      const rep = r.reputation;
      if (rep.status === 'unavailable') { gaps += 1; body.push(`Address reputation could not be checked, because ${why(rep.unavailableReason)}.`); }
      else if (rep.outcome === 'potential_risk') { flags += 1; body.push(flagLine(rep)); }
      else body.push('GoPlus reports no risk flags for this address.');
    }
    const t = r.report;
    if (t.status === 'unavailable') { gaps += 1; body.push(`The token report could not be read, because ${why(t.unavailableReason)}. That is not a sign of safety.`); }
    else if (t.outcome === 'potential_risk') { flags += 1; body.push(flagLine(t)); }
    else body.push('GoPlus reports no token risk flags, such as a honeypot or hidden owner.');
    lines.push(verdict(flags, gaps), '', ...body, '', 'Nothing is stored and no score is given.');
    return lines.join('\n');
  }

  async function scanText(chatId, args, linked) {
    const [rawAddress, rawNetwork] = args.split(/\s+/).filter(Boolean);
    if (!rawAddress) return 'Add an address or a transaction after /scan, for example: /scan <Solana address>, or /scan 0x… base. Networks: solana, ethereum, base, arbitrum, bnb, polygon, monad.';
    const evmShape = /^0x([0-9a-fA-F]{40}|[0-9a-fA-F]{64})$/.test(rawAddress);
    const solShape = /^([1-9A-HJ-NP-Za-km-z]{32,44}|[1-9A-HJ-NP-Za-km-z]{64,88})$/.test(rawAddress);
    if (!evmShape && !solShape) return 'Enter a wallet, token or contract address, or a transaction hash. Solana or EVM (0x…).';
    const networkId = rawNetwork ? NETWORK_ALIASES[rawNetwork.toLowerCase()] : evmShape ? 'ethereum' : 'solana-mainnet';
    if (!networkId || !SCAN_NETWORKS.includes(networkId)) return 'The quick scan covers solana, ethereum, base, arbitrum, bnb, polygon and monad.';
    if (networkId === 'solana-mainnet' && !solShape) return 'That is an EVM address or hash. Name an EVM network, for example: /scan 0x… base.';
    if (networkId !== 'solana-mainnet' && !evmShape) return 'That is a Solana address or signature. Send it without a network, or add solana.';
    // Same limits as the landing page scan. The chat stands in for the visitor.
    await limiter?.hit('public_scan_ip', `telegram:${chatId}`);
    await limiter?.hit('public_scan_all', 'all');
    const r = await publicScan.scan(networkId, rawAddress);
    if (r.kind === 'transaction') return scanTransactionText(r);
    if (r.kind === 'token' || r.kind === 'contract') return scanTokenText(r);
    const head = [`Quick scan of ${short(r.address)} on ${r.network.name}`];
    const kindLine = r.kindChecked === false ? `Could not tell whether this is a wallet or a ${r.ecosystem === 'solana' ? 'token' : 'contract'}, so it was checked as a wallet.` : r.ecosystem === 'solana' ? 'This is not a token mint, so it was checked as a wallet.' : 'This is a wallet address, not a contract.';
    const body = [kindLine, ''];
    let flags = 0;
    let gaps = 0;
    const next = Boolean(linked);
    if (r.ecosystem === 'solana') {
      if (r.accountList) {
        gaps += 1;
        body.push(`Token accounts could not be read, because ${why(r.accountList.unavailableReason)}. That is not a sign of safety.`);
      } else {
        body.push(`Token accounts: ${r.summary.accounts}, with a delegate: ${b(r.summary.delegated)}, whole balance delegated: ${b(r.summary.fullBalance)}`);
        const delegates = r.delegates.filter((x) => x.outcome === 'confirmed_finding');
        flags += delegates.length + r.tokens.length;
        for (const d of delegates.slice(0, 5)) body.push(flagLine(d));
        if (!r.summary.delegated) body.push('No token account has a delegate, so no other address can move these tokens for you.');
        body.push('');
        if (r.tokens.length) for (const t of r.tokens.slice(0, 5)) body.push(flagLine(t));
        else body.push('No held token lets another address move or pause your balance.');
        if (r.summary.tokenNotes) body.push(`${r.summary.tokenNotes} held ${r.summary.tokenNotes === 1 ? 'token has' : 'tokens have'} a lower-level note, such as a freeze authority. Add the address to your account to see them.`);
      }
      return [...head, verdict(flags, gaps), '', ...body, '', 'Read on-chain just now. Address reputation is not checked on Solana. Nothing is stored and no score is given.', ...(next ? ['', addHint(r.address)] : [])].join('\n');
    }
    const rep = r.reputation;
    if (rep.status === 'unavailable') { gaps += 1; body.push(`Address reputation could not be checked, because ${why(rep.unavailableReason)}. That is not a sign of safety.`); }
    else if (rep.outcome === 'potential_risk') { flags += 1; body.push(flagLine(rep)); }
    else body.push('GoPlus reports no risk flags for this address.');
    body.push('');
    if (r.approvalList) { gaps += 1; body.push(`Approvals could not be checked, because ${why(r.approvalList.unavailableReason)}.`); }
    else if (!r.summary.approvals) body.push('GoPlus lists no token approvals for this address. Its index may miss some, so this is not proof there are none.');
    else {
      body.push(`Approvals: ${r.summary.approvals}, flagged: ${b(r.summary.flagged)}, unlimited: ${b(r.summary.unlimited)}`);
      const flagged = r.approvals.filter((a) => a.outcome === 'potential_risk');
      flags += flagged.length;
      for (const a of flagged.slice(0, 5)) body.push(`${flagLine(a)} (${a.token.symbol ?? short(a.token.address)} to ${a.spender.name ?? short(a.spender.address)})`);
    }
    return [...head, verdict(flags, gaps), '', ...body, '', 'This scan reads GoPlus data, stores nothing and gives no score.', ...(next ? ['', addHint(r.address)] : [])].join('\n');
  }
  const addHint = (address) => `${b('Next:')} /add ${address} to watch it and get its alerts here.`;

  async function askText(auth, question) {
    if (!question) return 'Add your question after /ask, for example: /ask Which of my approvals look risky?';
    await limiter?.hit('investigation_user', auth.userId);
    await investigator.create(auth, { question }, { notify: 'telegram' });
    return `${b('CUPA is looking into it.')} The answer will be sent here when it is ready. You can also send /answer to check.`;
  }

  async function latestInvestigation(auth) {
    const { items } = await investigator.list(auth);
    return items[0] ?? null;
  }

  async function answerTexts(auth) {
    const latest = await latestInvestigation(auth);
    if (!latest) return ['You have not asked the Investigator anything yet. Send /ask and your question.'];
    return chunkText(investigationText(await investigator.get(auth, latest.id)));
  }

  async function report(auth, canSendFiles) {
    const latest = await latestInvestigation(auth);
    if (!latest) return [{ text: 'You have not asked the Investigator anything yet. Send /ask and your question.' }];
    if (!canSendFiles) return [{ text: 'The PDF cannot be sent from this chat yet. Download it on the Investigator page in CUPA.' }];
    await limiter?.hit('investigation_pdf_user', auth.userId);
    const { filename, buffer } = await investigator.reportPdf(auth, latest.id);
    return [{ document: { filename, buffer }, caption: 'Your CUPA Investigator report.' }];
  }

  function errorText(err) {
    if (err instanceof TooManyRequestsError || err?.status === 429) {
      const secs = Number(err.retryAfterSeconds);
      return Number.isFinite(secs) && secs > 0
        ? `You have reached the limit for this for now. Try again in ${plural(Math.max(1, Math.ceil(secs / 60)), 'minute')}.`
        : 'You have reached the limit for this for now. Wait for your running questions to finish, then try again.';
    }
    if (err instanceof AppError && err.expose) return err.message;
    return null;
  }

  return {
    /**
     * Handles one text from a private chat. Returns the messages to send back, in order:
     * { text } or { document: { filename, buffer }, caption }.
     */
    async handle({ chatId, text, canSendFiles = false }) {
      const cmd = parseCommand(text);
      try {
        const auth = await accountFor(chatId);
        const linked = Boolean(auth);
        if (!cmd) return [{ text: linked ? 'Send /help to see what I can do.' : helpText(false) }];
        if (cmd.name === 'start' || cmd.name === 'help') return [{ text: helpText(linked) }];
        if (cmd.name === 'scan') return [{ text: await scanText(chatId, cmd.args, linked && auth.verified) }];
        if (!ACCOUNT_COMMANDS.has(cmd.name)) return [{ text: 'I do not know that command. Send /help to see what I can do.' }];
        if (!linked) return [{ text: `This chat is not linked to a CUPA account. ${LINK_HOW}` }];
        if (!auth.verified) return [{ text: 'Verify your email in CUPA first, then try again.' }];
        switch (cmd.name) {
          case 'wallets': return chunkText(await walletsText(auth)).map((t) => ({ text: t }));
          case 'portfolio': return [{ text: await portfolioText(auth) }];
          case 'findings': return [{ text: await findingsText(auth) }];
          case 'approvals': {
            const r = await approvalsText(auth, cmd.args);
            if (typeof r === 'string') return chunkText(r).map((t) => ({ text: t }));
            // The buttons go under the last part, after the list they act on.
            const parts = chunkText(r.text);
            return parts.map((t, i) => (i === parts.length - 1 && r.buttons ? { text: t, buttons: r.buttons } : { text: t }));
          }
          case 'check': return [{ text: await checkText(auth, cmd.args) }];
          case 'add': return [{ text: await addText(auth, cmd.args) }];
          case 'monitor': return [{ text: await monitorText(auth, cmd.args) }];
          case 'alerts': return [{ text: await alertsText(auth) }];
          case 'alerts_on': return [{ text: await setAlerts(auth, true) }];
          case 'alerts_off': return [{ text: await setAlerts(auth, false) }];
          case 'ask': return [{ text: await askText(auth, cmd.args) }];
          case 'answer': return (await answerTexts(auth)).map((t) => ({ text: t }));
          case 'report': return report(auth, canSendFiles);
          default: return [{ text: helpText(linked) }];
        }
      } catch (err) {
        const shown = errorText(err);
        if (!shown) log?.warn?.({ err: String(err?.message), command: cmd?.name }, 'telegram command failed');
        return [{ text: shown ?? 'That did not work just now. Try again in a minute.' }];
      }
    },
  };
}
