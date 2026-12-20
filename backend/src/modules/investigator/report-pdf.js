// Investigation report as a PDF. Built from stored investigations only: the questions, the guarded
// written answers and the evidence report that code built from tool results. Nothing is read from
// a provider and no model is called here.
import { readFileSync } from 'node:fs';
import PDFDocument from 'pdfkit';

// Literal paths so the deployment bundler traces and ships each file.
let fonts;
function loadFonts() {
  fonts ??= {
    body: readFileSync(new URL('../../../assets/fonts/Inter-Regular.woff', import.meta.url)),
    bodyBold: readFileSync(new URL('../../../assets/fonts/Inter-SemiBold.woff', import.meta.url)),
    head: readFileSync(new URL('../../../assets/fonts/Geist-SemiBold.ttf', import.meta.url)),
    mono: readFileSync(new URL('../../../assets/fonts/GeistMono-Regular.ttf', import.meta.url)),
    mark: readFileSync(new URL('../../../assets/brand/cupa-mark.png', import.meta.url)),
  };
  return fonts;
}

const C = { ink: '#0E1120', fg2: '#474D66', fg3: '#646A82', brand: '#5158DC', soft: '#F2F3FF', border: '#E4E6EF', danger: '#DC2626', warning: '#B45309', unavailable: '#8A90A6', info: '#0369A1' };
const SEV = { critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low', informational: 'Informational' };
const TOOL = {
  account_overview: 'Account record',
  list_my_wallets: 'List my wallets',
  wallet_security: 'Wallet security assessment',
  run_security_checks: 'Security checks run now',
  wallet_portfolio: 'Wallet portfolio',
  wallet_approvals: 'Token approvals',
  token_lookup: 'Token and contract lookup',
  finding_detail: 'Finding detail',
  lookup_transaction: 'Transaction lookup',
  check_transaction: 'Transaction check',
};
const STATUS = { completed: 'Completed', unavailable: 'Unavailable', rejected: 'Rejected', failed: 'Failed' };

const NET = { 'solana-mainnet': 'Solana', ethereum: 'Ethereum', base: 'Base', arbitrum: 'Arbitrum One', 'bnb-smart-chain': 'BNB Smart Chain', polygon: 'Polygon' };
const net = (id) => (id ? NET[id] ?? id : '');
const cap = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);
const fmt = (d) => (d ? `${new Date(d).toISOString().slice(0, 16).replace('T', ' ')} UTC` : '-');
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

export function reportFilename(turn, at = new Date()) {
  return `cupa-investigation-${(turn.createdAt ?? at).toISOString().slice(0, 10)}.pdf`;
}

/**
 * @param {object} p
 * @param {Array} p.turns   oldest first: { question, status, explanation, report, guardNotes, failureReason, modelName, createdAt, completedAt, toolCalls }
 * @param {object} p.user   { email, name }
 * @returns {Promise<Buffer>}
 */
export function renderInvestigationPdf({ turns, user, generatedAt = new Date() }) {
  const f = loadFonts();
  const doc = new PDFDocument({ size: 'A4', margins: { top: 56, bottom: 64, left: 56, right: 56 }, bufferPages: true, font: f.body, info: { Title: 'CUPA investigation report', Author: 'CUPA', Creator: 'CUPA' } });
  doc.registerFont('body', f.body);
  doc.registerFont('bold', f.bodyBold);
  doc.registerFont('head', f.head);
  doc.registerFont('mono', f.mono);
  const chunks = [];
  doc.on('data', (c) => chunks.push(c));
  const done = new Promise((resolve, reject) => { doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject); });

  const W = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const L = doc.page.margins.left;
  const R = L + W;
  const text = (s, font = 'body', size = 10, color = C.ink, opts = {}) => doc.font(font).fontSize(size).fillColor(color).text(String(s ?? ''), { width: W, lineGap: 2, ...opts });
  const gap = (h = 8) => { doc.y += h; };
  const ensure = (h) => { if (doc.y + h > doc.page.height - doc.page.margins.bottom) doc.addPage(); };
  const hair = (y = doc.y, x0 = L, x1 = R) => doc.moveTo(x0, y).lineTo(x1, y).lineWidth(0.6).strokeColor(C.border).stroke();
  const label = (s, keep = 30) => { ensure(keep); text(s.toUpperCase(), 'bold', 7.5, C.fg3, { characterSpacing: 0.8 }); gap(4); };
  const sevColor = (s) => (s === 'critical' || s === 'high' ? C.danger : s === 'medium' ? C.warning : s === 'low' ? C.info : C.unavailable);

  // A small severity tag: coloured dot and word, read like a status, not a badge.
  const tag = (x, y, sev) => {
    const word = SEV[sev] ?? 'Unrated';
    doc.circle(x + 3, y + 5.2, 2.6).fillColor(sevColor(sev)).fill();
    doc.font('bold').fontSize(8.5).fillColor(sevColor(sev)).text(word, x + 10, y + 0.5, { lineBreak: false });
  };

  // Header
  doc.image(f.mark, L, 46, { width: 24 });
  doc.font('head').fontSize(14).fillColor(C.ink).text('CUPA', L + 31, 51, { lineBreak: false });
  doc.font('body').fontSize(8.5).fillColor(C.fg3).text(`Generated ${fmt(generatedAt)}`, L, 54, { width: W, align: 'right', lineBreak: false });
  doc.moveTo(L, 84).lineTo(R, 84).lineWidth(1.2).strokeColor(C.brand).stroke();
  doc.y = 104; doc.x = L;
  text('Investigation report', 'head', 24);
  gap(2);
  const models = [...new Set(turns.map((t) => t.modelName).filter(Boolean))];
  text(`Prepared for ${user?.name ? `${user.name}, ` : ''}${user?.email ?? 'the account owner'}. ${plural(turns.length, 'question')}, from ${fmt(turns[0]?.createdAt)}.`, 'body', 9.5, C.fg2);
  text(models.length ? `Answers written by ${models.join(', ')} from CUPA evidence. Evidence comes from CUPA's deterministic checks, not from the model.` : 'No model wrote these answers. The evidence comes from CUPA\'s deterministic checks.', 'body', 9.5, C.fg2);
  gap(18);

  turns.forEach((t, i) => {
    if (i > 0) { ensure(140); hair(); gap(20); }
    label(`Question ${i + 1} of ${turns.length}`);
    text(t.question, 'head', 15);
    text(`Asked ${fmt(t.createdAt)}`, 'body', 8.5, C.fg3);
    gap(12);

    const r = t.report;
    // Verdict: the one block that says how serious this is, before any detail.
    if (r) {
      const worst = [...r.confirmed].map((x) => x.severity);
      const v = t.status === 'failed'
        ? { tone: C.danger, title: 'The investigation did not finish', body: 'The evidence below is what CUPA collected before it stopped.' }
        : worst.some((s) => s === 'critical' || s === 'high')
          ? { tone: C.danger, title: 'Action needed', body: 'CUPA confirmed a serious risk from on-chain data. Read the findings below and act on them first.' }
          : r.confirmed.length || r.potential.length
            ? { tone: C.warning, title: 'Review needed', body: 'Something here may be risky. Read each item and decide if you trust it.' }
            : r.unavailable.length
              ? { tone: C.unavailable, title: 'No risks found, but the check is incomplete', body: 'Some checks could not run, so risks may exist that CUPA could not see.' }
              : { tone: C.brand, title: 'No risks found in the checks that ran', body: 'This is not a guarantee that everything is safe.' };
      ensure(118);
      const top = doc.y;
      const H = 104;
      doc.roundedRect(L, top, W, H, 6).fillColor(C.soft).fill();
      doc.rect(L, top, 3.5, H).fillColor(v.tone).fill();
      doc.font('head').fontSize(13).fillColor(v.tone).text(v.title, L + 18, top + 14, { width: W - 36 });
      doc.font('body').fontSize(9.5).fillColor(C.fg2).text(v.body, L + 18, doc.y + 2, { width: W - 36, lineGap: 1.5 });
      const stats = [['Confirmed', r.confirmed.length], ['Potential', r.potential.length], ['Could not run', r.unavailable.length], ['Checks run', t.toolCalls?.length ?? 0]];
      const cw = (W - 36) / stats.length;
      stats.forEach(([k, n], j) => {
        const x = L + 18 + j * cw;
        doc.font('head').fontSize(17).fillColor(C.ink).text(String(n), x, top + H - 40, { width: cw, lineBreak: false });
        doc.font('body').fontSize(8).fillColor(C.fg3).text(k, x, top + H - 19, { width: cw, lineBreak: false });
      });
      doc.x = L; doc.y = top + H + 20;
    }

    label('Answer');
    if (t.status === 'failed') text(t.failureReason ?? 'The investigation did not finish.', 'body', 10, C.danger);
    else if (t.explanation) {
      for (const line of String(t.explanation).split('\n')) {
        if (!line.trim()) { gap(4); continue; }
        ensure(16);
        const li = line.match(/^\s*(?:[-*•]|\d+[.)])\s+/);
        const body = line.replace(/\*\*/g, '');
        if (li) {
          const y = doc.y;
          doc.rect(L + 2, y + 5, 3, 3).fillColor(C.brand).fill();
          doc.font('body').fontSize(10.5).fillColor(C.ink).text(body.slice(li[0].length), L + 14, y, { width: W - 14, lineGap: 2.5 });
          doc.x = L;
          gap(2);
        } else { text(body, 'body', 10.5, C.ink, { lineGap: 2.5 }); gap(2); }
      }
    } else text('No written answer. The evidence CUPA collected is below.', 'body', 10, C.fg2);
    for (const n of t.guardNotes ?? []) { gap(2); text(n.text, 'body', 8.5, C.fg3); }
    gap(12);

    if (r) {
      // Findings as rows: severity, title, network. Hairlines between rows, like a statement.
      const rows = (title, items, note) => {
        if (!items.length) return;
        label(title, 80);
        if (note) { text(note, 'body', 8.5, C.fg3); gap(4); }
        hair(); gap(8);
        for (const it of items.slice(0, 40)) {
          ensure(30);
          const y = doc.y;
          tag(L, y, it.severity);
          doc.font('bold').fontSize(10).fillColor(C.ink).text(it.title, L + 92, y, { width: W - 92 - 110 });
          const after = doc.y;
          doc.font('body').fontSize(8.5).fillColor(C.fg3).text(net(it.networkId), R - 110, y + 1, { width: 110, align: 'right', lineBreak: false });
          doc.x = L; doc.y = Math.max(after, y + 12) + 8;
          hair(); gap(8);
        }
        if (items.length > 40) text(`And ${items.length - 40} more.`, 'body', 9, C.fg3);
        gap(10);
      };
      rows('Confirmed findings', r.confirmed, 'Read from on-chain data by CUPA.');
      rows('Potential risks', r.potential, 'Reported by a provider. A report is a warning, not proof.');

      if ((r.scores ?? []).length) {
        label('Risk scores', 90);
        hair(); gap(10);
        for (const sc of r.scores) {
          ensure(48);
          const y = doc.y;
          doc.font('head').fontSize(22).fillColor(C.ink).text(`${sc.atLeast ? '≥' : ''}${sc.score}`, L, y, { width: 70, lineBreak: false });
          doc.font('body').fontSize(7.5).fillColor(C.fg3).text('of 100', L, y + 26, { width: 70, lineBreak: false });
          const meta = [sc.category ? cap(sc.category) : null, sc.provisional ? 'Provisional' : null, net(sc.networkId)].filter(Boolean).join(' · ');
          doc.font('bold').fontSize(10).fillColor(C.ink).text(meta, L + 80, y + 2, { width: W - 80 });
          if (sc.walletAddress) doc.font('mono').fontSize(8).fillColor(C.fg2).text(sc.walletAddress, L + 80, doc.y + 2, { width: W - 80 });
          const when = [sc.calculatedAt ? `Calculated ${fmt(sc.calculatedAt)}` : null, sc.scoringVersion ? `Scoring ${sc.scoringVersion}` : null].filter(Boolean).join(', ');
          if (when) doc.font('body').fontSize(8).fillColor(C.fg3).text(when, L + 80, doc.y + 2, { width: W - 80 });
          doc.x = L; doc.y = Math.max(doc.y, y + 36) + 10;
          hair(); gap(10);
        }
        gap(6);
      }

      if (r.unavailable.length) {
        label('Checks that could not run', 70);
        text('These gaps mean this report is not a statement that anything is safe.', 'body', 8.5, C.fg3);
        gap(6);
        for (const u of r.unavailable.slice(0, 40)) {
          ensure(16);
          const y = doc.y;
          doc.circle(L + 3, y + 5.5, 2.4).lineWidth(0.9).strokeColor(C.unavailable).stroke();
          doc.font('body').fontSize(9.5).fillColor(C.ink).text(`${String(u.title).replace(/\.$/, '')}${u.reason ? `. ${cap(String(u.reason).replaceAll('_', ' '))}.` : '.'}`, L + 14, y, { width: W - 14 });
          doc.x = L; gap(3);
        }
        gap(12);
      }
    }

    if (t.toolCalls?.length) {
      label('Checks run', 50);
      const half = W / 2;
      t.toolCalls.forEach((c, k) => {
        if (k % 2 === 0) ensure(16);
        const x = L + (k % 2) * half;
        const y = k % 2 === 0 ? doc.y : doc.y - 14;
        const ok = c.status === 'completed';
        doc.font('mono').fontSize(8).fillColor(C.fg3).text(String(c.seq).padStart(2, '0'), x, y + 1, { lineBreak: false });
        doc.font('body').fontSize(9).fillColor(ok ? C.ink : C.warning).text(`${TOOL[c.tool] ?? c.tool}${ok ? '' : `, ${(STATUS[c.status] ?? c.status).toLowerCase()}`}`, x + 20, y, { width: half - 24, lineBreak: false });
        doc.x = L; doc.y = y + 14;
      });
      gap(10);
    }
  });

  // Footer on every page.
  const range = doc.bufferedPageRange();
  for (let p = range.start; p < range.start + range.count; p += 1) {
    doc.switchToPage(p);
    const y = doc.page.height - 44;
    const bottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.font('body').fontSize(7.5).fillColor(C.fg3)
      .text('CUPA never signs or sends transactions. Written answers explain the evidence and are not a source of facts.', L, y, { width: W - 60, lineBreak: false })
      .text(`Page ${p - range.start + 1} of ${range.count}`, L, y, { width: W, align: 'right', lineBreak: false });
    doc.page.margins.bottom = bottom;
  }
  doc.end();
  return done;
}
