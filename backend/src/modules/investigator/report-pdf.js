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
  const text = (s, font = 'body', size = 10, color = C.ink, opts = {}) => doc.font(font).fontSize(size).fillColor(color).text(String(s ?? ''), { width: W, lineGap: 2, ...opts });
  const gap = (h = 8) => { doc.y += h; };
  const ensure = (h) => { if (doc.y + h > doc.page.height - doc.page.margins.bottom) doc.addPage(); };
  const rule = () => { ensure(12); doc.moveTo(L, doc.y).lineTo(L + W, doc.y).lineWidth(0.6).strokeColor(C.border).stroke(); gap(10); };
  const label = (s) => { ensure(28); text(s.toUpperCase(), 'bold', 8, C.fg3, { characterSpacing: 0.6 }); gap(3); };

  // Header
  doc.image(f.mark, L, 48, { width: 26 });
  doc.font('head').fontSize(15).fillColor(C.ink).text('CUPA', L + 34, 53, { lineBreak: false });
  doc.font('body').fontSize(9).fillColor(C.fg3).text(`Generated ${fmt(generatedAt)}`, L, 56, { width: W, align: 'right' });
  doc.y = 96;
  text('Investigation report', 'head', 20);
  gap(4);
  const models = [...new Set(turns.map((t) => t.modelName).filter(Boolean))];
  text(`Prepared for ${user?.name ? `${user.name}, ` : ''}${user?.email ?? 'the account owner'}. ${plural(turns.length, 'question')}, from ${fmt(turns[0]?.createdAt)}.`, 'body', 10, C.fg2);
  text(models.length ? `Answers written by ${models.join(', ')} from CUPA evidence. The evidence sections are built by CUPA's deterministic checks, not by the model.` : 'No model wrote these answers. The evidence sections are built by CUPA\'s deterministic checks.', 'body', 10, C.fg2);
  gap(10);
  rule();

  turns.forEach((t, i) => {
    ensure(60);
    label(`Question ${i + 1}`);
    text(t.question, 'bold', 11.5);
    text(`Asked ${fmt(t.createdAt)}`, 'body', 8.5, C.fg3);
    gap(10);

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
          doc.font('body').fontSize(10).fillColor(C.brand).text('•', L + 2, y, { lineBreak: false });
          doc.font('body').fontSize(10).fillColor(C.ink).text(body.slice(li[0].length), L + 14, y, { width: W - 14, lineGap: 2 });
          doc.x = L;
        } else text(body, 'body', 10);
      }
    } else text('No written answer. The evidence CUPA collected is below.', 'body', 10, C.fg2);
    for (const n of t.guardNotes ?? []) { gap(2); text(n.text, 'body', 8.5, C.fg3); }
    gap(10);

    const r = t.report;
    if (r) {
      label('Evidence');
      text(`${plural(r.confirmed.length, 'confirmed finding')}, ${plural(r.potential.length, 'potential risk')}, ${plural(r.unavailable.length, 'unavailable check')}.`, 'body', 10, C.fg2);
      if (r.unavailable.length) text('Some checks were unavailable, so this report is not a statement that anything is safe.', 'body', 9, C.fg3);
      gap(4);
      const list = (title, items, color, line) => {
        if (!items.length) return;
        ensure(30);
        text(title, 'bold', 9.5, C.ink);
        for (const it of items.slice(0, 40)) {
          ensure(14);
          const y = doc.y;
          doc.circle(L + 4, y + 6, 2.2).fillColor(color).fill();
          doc.font('body').fontSize(9.5).fillColor(C.ink).text(line(it), L + 14, y, { width: W - 14, lineGap: 1.5 });
          doc.x = L;
        }
        if (items.length > 40) text(`And ${items.length - 40} more.`, 'body', 9, C.fg3);
        gap(4);
      };
      list('Confirmed findings', r.confirmed, C.danger, (x) => `${x.title}${x.severity ? `, ${SEV[x.severity] ?? x.severity}` : ''}${x.networkId ? ` (${x.networkId})` : ''}`);
      list('Potential risks', r.potential, C.warning, (x) => `${x.title}${x.severity ? `, ${SEV[x.severity] ?? x.severity}` : ''}${x.networkId ? ` (${x.networkId})` : ''}`);
      list('Unavailable checks', r.unavailable, C.unavailable, (x) => `${String(x.title).replace(/\.$/, '')}${x.reason ? `. Reason: ${String(x.reason).replaceAll('_', ' ')}` : ''}`);
      list('Risk scores', r.scores ?? [], C.brand, (s) => `${s.walletAddress ? `${s.walletAddress} on ` : ''}${s.networkId}: ${s.atLeast ? 'at least ' : ''}${s.score} (${String(s.category ?? '').replaceAll('_', ' ')}), scoring ${s.scoringVersion ?? 'unknown'}, calculated ${fmt(s.calculatedAt)}${s.supersededByActiveVersion ? ', older scoring version' : ''}${s.provisional ? ', provisional' : ''}`);
    }
    if (t.toolCalls?.length) {
      ensure(30);
      text('Checks run', 'bold', 9.5);
      for (const c of t.toolCalls) {
        ensure(13);
        text(`${c.seq}. ${TOOL[c.tool] ?? c.tool}: ${STATUS[c.status] ?? c.status}${c.error ? `. ${c.error}` : ''}`, 'body', 9, C.fg2);
      }
    }
    gap(12);
    if (i < turns.length - 1) rule();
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
