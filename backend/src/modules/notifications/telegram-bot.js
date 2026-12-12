// Telegram bot commands. A chat linked to a CUPA account reads that account through the same
// services the app uses, with the same ownership checks. A chat that is not linked can only run
// the public quick scan, under the same limits as the landing page. Every reply is plain text.
//
// The bot never asks for a seed phrase, a private key or a password, and it never moves money.
import { AppError, TooManyRequestsError } from '../../utils/errors.js';
import { SCAN_NETWORKS } from '../public-scan/public-scan.service.js';
import { investigationDto } from '../investigator/investigator.service.js';
import { ACTIVE_WALLETS, isVerifiedAccount } from '../auth/wallet-auth.js';

const SEVERITY_LABEL = { critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low', informational: 'Informational' };
const CATEGORY_LABEL = { critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low', informational: 'No indicators' };
const SEVERITY_ORDER = ['critical', 'high', 'medium', 'low', 'informational'];
const NETWORK_ALIASES = {
  sol: 'solana-mainnet', solana: 'solana-mainnet', 'solana-mainnet': 'solana-mainnet',
  eth: 'ethereum', ethereum: 'ethereum', base: 'base', arbitrum: 'arbitrum', arb: 'arbitrum',
  bnb: 'bnb-smart-chain', bsc: 'bnb-smart-chain', 'bnb-smart-chain': 'bnb-smart-chain', polygon: 'polygon', matic: 'polygon',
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
  ['wallets', 'Your saved wallets and their scores'],
  ['findings', 'Open findings, worst first'],
  ['alerts', 'Your latest alerts'],
  ['alerts_on', 'Send your alerts to this chat'],
  ['alerts_off', 'Stop sending alerts to this chat'],
  ['ask', 'Ask the AI Investigator about your wallets'],
  ['answer', 'Your latest Investigator answer'],
  ['report', 'Your latest Investigator answer as a PDF'],
  ['scan', 'Scan an address, token or transaction'],
  ['help', 'What this bot can do'],
];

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

// An investigation as a chat message. Used by /answer and by the worker when an answer is ready.
export function investigationText(inv) {
  const head = `You asked: ${inv.question}`;
  if (inv.status === 'queued' || inv.status === 'running') return `${head}\n\nCUPA is still working on this answer. It will be sent here when it is ready.`;
  if (inv.status === 'failed') return `${head}\n\nThis question could not be answered. ${inv.failureReason ?? 'Ask again.'}`;
  const notes = (inv.guardNotes ?? []).map((n) => n.text).filter(Boolean);
  const body = inv.explanation
    ? inv.explanation
    : 'There is no written answer for this question. Open it on the Investigator page in CUPA to see the checks that ran.';
  return [head, '', body, ...(notes.length ? ['', ...notes] : []), '', 'Send /report for this answer as a PDF.'].join('\n');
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
      'This chat is not linked to a CUPA account.',
      '',
      '/scan <address or transaction> [network] tells you what you sent and checks it: a wallet for token delegates or risky approvals, a token or contract for risk flags such as a honeypot or freeze authority, a transaction for what it did and any approval it granted. Networks: solana, ethereum, base, arbitrum, bnb, polygon. Solana input scans on Solana. A 0x address or hash scans on Ethereum unless you name another network.',
      '',
      LINK_HOW,
    ].join('\n');
  }
  return ['This chat is linked to your CUPA account. You can use:', '', ...BOT_COMMANDS.map(([c, d]) => `/${c} - ${d}`), '', 'CUPA never asks for your seed phrase or private keys.'].join('\n');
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
export function createTelegramBot({ prisma, limiter = null, services, log = null }) {
  const { wallets, security, publicScan, investigator, notifications } = services;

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
    if (!items.length) return 'You have no saved wallets yet. Add one in CUPA to see its score here.';
    const lines = [`Your wallets (${items.length}${items.length === 10 ? ', newest first' : ''}):`];
    for (const [i, w] of items.entries()) {
      lines.push('', `${i + 1}. ${w.label ? `${w.label} (${short(w.address)})` : short(w.address)}`);
      const sec = await security.walletSecurity(auth, w.id);
      if (!sec.networks.length) lines.push('   No networks selected for checks');
      for (const n of sec.networks) {
        const open = n.findings.length ? `, ${plural(n.findings.length, 'open finding')}` : '';
        const pending = n.assessmentPending ? ', a new check is running' : '';
        lines.push(`   ${n.name}: ${scoreLine(n)}${open}${pending}`);
      }
    }
    lines.push('', 'Send /findings to see what was found.');
    return lines.join('\n');
  }

  async function findingsText(auth) {
    const { counts, items } = await security.threats(auth, { status: 'open' });
    if (!items.length) return 'There are no open findings on your wallets.';
    const summary = SEVERITY_ORDER.filter((s) => counts[s]).map((s) => `${counts[s]} ${SEVERITY_LABEL[s].toLowerCase()}`).join(', ');
    const lines = [`${plural(items.length, 'open finding')}: ${summary}.`, ''];
    for (const f of items.slice(0, 10)) {
      const where = [f.walletLabel ?? short(f.walletAddress), f.networkName].filter(Boolean).join(', ');
      lines.push(`${SEVERITY_LABEL[f.severity]}: ${f.title}${where ? ` (${where})` : ''}`);
    }
    if (items.length > 10) lines.push('', `${items.length - 10} more are in the Threat Centre in CUPA.`);
    return lines.join('\n');
  }

  function telegramPref(prefs) {
    return prefs.externalChannels.find((c) => c.channel === 'telegram');
  }

  async function alertsText(auth) {
    const [{ items }, prefs] = await Promise.all([notifications.list(auth, { unread: false, cursor: undefined, limit: 5 }), notifications.preferences(auth)]);
    const tg = telegramPref(prefs);
    const lines = [];
    if (!items.length) lines.push('You have no alerts yet.');
    else {
      lines.push('Your latest alerts:');
      for (const n of items) lines.push('', `${SEVERITY_LABEL[n.severity] ?? n.severity}, ${when(n.createdAt)}`, n.title);
    }
    lines.push('', tg?.enabled
      ? `Telegram alerts are on, for ${tg.minSeverity} severity and above. Send /alerts_off to stop them.`
      : 'Telegram alerts are off. Send /alerts_on to get them here.');
    return lines.join('\n');
  }

  async function setAlerts(auth, enabled) {
    const prefs = await notifications.setPreferences(auth, { channel: 'telegram', enabled });
    const tg = telegramPref(prefs);
    return enabled
      ? `Telegram alerts are on. CUPA will send alerts of ${tg?.minSeverity ?? 'medium'} severity and above to this chat. You can change the level in Notifications.`
      : 'Telegram alerts are off. CUPA will not send alerts to this chat. Send /alerts_on to turn them back on.';
  }

  const why = (reason) => REASON[reason] ?? 'the data provider could not be reached';
  const flagLine = (c) => `${SEVERITY_LABEL[c.severity] ?? ''}: ${c.title}`.trim();

  function scanTransactionText(r) {
    const lines = [`Transaction ${short(r.hash)} on ${r.network.name}`, ''];
    if (r.lookup.status === 'unavailable') {
      lines.push(`It could not be read, because ${why(r.lookup.reason)}. Try again in a moment.`);
      return lines.join('\n');
    }
    if (r.lookup.status === 'not_found') {
      lines.push(`${r.network.name} has no transaction with this ${r.ecosystem === 'solana' ? 'signature' : 'hash'}. It may be on another network: add one, for example /scan 0x… base.`);
      return lines.join('\n');
    }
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
    if (r.kind === 'token') {
      lines.push('This is a token (Solana mint).', '');
      if (r.authority.status === 'unavailable') lines.push(`Its authorities could not be read, because ${why(r.authority.unavailableReason)}.`);
      else if (r.authority.outcome === 'confirmed_finding') lines.push(flagLine(r.authority));
      else lines.push('No authority can freeze holders, move their balance or pause transfers.');
      lines.push(`Mint authority: ${r.mint.mintAuthority ? short(r.mint.mintAuthority) : 'none, so supply is fixed'}`);
    } else {
      lines.push(r.contract.isToken ? 'This is a token contract.' : 'This is a contract.', '');
      if (r.contract.proxy) lines.push('It is a proxy, so its owner can change the code behind it.');
      const rep = r.reputation;
      if (rep.status === 'unavailable') lines.push(`Address reputation could not be checked, because ${why(rep.unavailableReason)}.`);
      else if (rep.outcome === 'potential_risk') lines.push(flagLine(rep));
      else lines.push('GoPlus reports no risk flags for this address.');
    }
    const t = r.report;
    if (t.status === 'unavailable') lines.push(`The token report could not be read, because ${why(t.unavailableReason)}. That is not a sign of safety.`);
    else if (t.outcome === 'potential_risk') lines.push(flagLine(t));
    else lines.push('GoPlus reports no token risk flags, such as a honeypot or hidden owner.');
    lines.push('', 'Nothing is stored and no score is given.');
    return lines.join('\n');
  }

  async function scanText(chatId, args) {
    const [rawAddress, rawNetwork] = args.split(/\s+/).filter(Boolean);
    if (!rawAddress) return 'Add an address or a transaction after /scan, for example: /scan <Solana address>, or /scan 0x… base. Networks: solana, ethereum, base, arbitrum, bnb, polygon.';
    const evmShape = /^0x([0-9a-fA-F]{40}|[0-9a-fA-F]{64})$/.test(rawAddress);
    const solShape = /^([1-9A-HJ-NP-Za-km-z]{32,44}|[1-9A-HJ-NP-Za-km-z]{64,88})$/.test(rawAddress);
    if (!evmShape && !solShape) return 'Enter a wallet, token or contract address, or a transaction hash. Solana or EVM (0x…).';
    const networkId = rawNetwork ? NETWORK_ALIASES[rawNetwork.toLowerCase()] : evmShape ? 'ethereum' : 'solana-mainnet';
    if (!networkId || !SCAN_NETWORKS.includes(networkId)) return 'The quick scan covers solana, ethereum, base, arbitrum, bnb and polygon.';
    if (networkId === 'solana-mainnet' && !solShape) return 'That is an EVM address or hash. Name an EVM network, for example: /scan 0x… base.';
    if (networkId !== 'solana-mainnet' && !evmShape) return 'That is a Solana address or signature. Send it without a network, or add solana.';
    // Same limits as the landing page scan. The chat stands in for the visitor.
    await limiter?.hit('public_scan_ip', `telegram:${chatId}`);
    await limiter?.hit('public_scan_all', 'all');
    const r = await publicScan.scan(networkId, rawAddress);
    if (r.kind === 'transaction') return scanTransactionText(r);
    if (r.kind === 'token' || r.kind === 'contract') return scanTokenText(r);
    const lines = [`Quick scan of ${short(r.address)} on ${r.network.name}`, r.kindChecked === false ? `Could not tell whether this is a wallet or a ${r.ecosystem === 'solana' ? 'token' : 'contract'}, so it was checked as a wallet.` : r.ecosystem === 'solana' ? 'This is not a token mint, so it was checked as a wallet.' : 'This is a wallet address, not a contract.', ''];
    if (r.ecosystem === 'solana') {
      if (r.accountList) {
        lines.push(`Token accounts could not be read, because ${REASON[r.accountList.unavailableReason] ?? 'the data provider could not be reached'}. That is not a sign of safety.`);
      } else {
        lines.push(`Token accounts: ${r.summary.accounts}, with a delegate: ${r.summary.delegated}, whole balance delegated: ${r.summary.fullBalance}`);
        for (const d of r.delegates.filter((x) => x.outcome === 'confirmed_finding').slice(0, 5)) lines.push(`${SEVERITY_LABEL[d.severity] ?? ''}: ${d.title}`.trim());
        if (!r.summary.delegated) lines.push('No token account has a delegate, so no other address can move these tokens for you.');
        lines.push('');
        if (r.tokens.length) for (const t of r.tokens.slice(0, 5)) lines.push(`${SEVERITY_LABEL[t.severity] ?? ''}: ${t.title}`.trim());
        else lines.push('No held token lets another address move or pause your balance.');
        if (r.summary.tokenNotes) lines.push(`${r.summary.tokenNotes} held ${r.summary.tokenNotes === 1 ? 'token has' : 'tokens have'} a lower-level note, such as a freeze authority. Add the address to your account to see them.`);
      }
      lines.push('', 'Read on-chain just now. Address reputation is not checked on Solana. Nothing is stored and no score is given.');
      return lines.join('\n');
    }
    const rep = r.reputation;
    if (rep.status === 'unavailable') lines.push(`Address reputation could not be checked, because ${REASON[rep.unavailableReason] ?? 'the data provider could not be reached'}. That is not a sign of safety.`);
    else if (rep.outcome === 'potential_risk') lines.push(`${SEVERITY_LABEL[rep.severity] ?? ''}: ${rep.title}`.trim());
    else lines.push('GoPlus reports no risk flags for this address.');
    lines.push('');
    if (r.approvalList) lines.push(`Approvals could not be checked, because ${REASON[r.approvalList.unavailableReason] ?? 'the data provider could not be reached'}.`);
    else if (!r.summary.approvals) lines.push('GoPlus lists no token approvals for this address. Its index may miss some, so this is not proof there are none.');
    else {
      lines.push(`Approvals: ${r.summary.approvals}, flagged: ${r.summary.flagged}, unlimited: ${r.summary.unlimited}`);
      const flagged = r.approvals.filter((a) => a.outcome === 'potential_risk').slice(0, 5);
      for (const a of flagged) lines.push(`${SEVERITY_LABEL[a.severity] ?? ''}: ${a.title} (${a.token.symbol ?? short(a.token.address)} to ${a.spender.name ?? short(a.spender.address)})`.trim());
    }
    lines.push('', 'This scan reads GoPlus data, stores nothing and gives no score.');
    return lines.join('\n');
  }

  async function askText(auth, question) {
    if (!question) return 'Add your question after /ask, for example: /ask Which of my approvals look risky?';
    await limiter?.hit('investigation_user', auth.userId);
    await investigator.create(auth, { question }, { notify: 'telegram' });
    return 'CUPA is looking into it. The answer will be sent here when it is ready. You can also send /answer to check.';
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
        if (cmd.name === 'scan') return [{ text: await scanText(chatId, cmd.args) }];
        if (!BOT_COMMANDS.some(([c]) => c === cmd.name)) return [{ text: 'I do not know that command. Send /help to see what I can do.' }];
        if (!linked) return [{ text: `This chat is not linked to a CUPA account. ${LINK_HOW}` }];
        if (!auth.verified) return [{ text: 'Verify your email in CUPA first, then try again.' }];
        switch (cmd.name) {
          case 'wallets': return chunkText(await walletsText(auth)).map((t) => ({ text: t }));
          case 'findings': return [{ text: await findingsText(auth) }];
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
