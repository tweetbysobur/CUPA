// Output guard. The model's explanation is stored apart from the evidence and is never a
// source of facts. This removes sentences that state something the evidence does not hold:
// an address or transaction hash that no tool returned, a score that no tool returned,
// or a "safe" claim while any check was unavailable.

const EVM = /0x[0-9a-fA-F]{40}\b/g;
const HASH = /0x[0-9a-fA-F]{64}\b/g;
const SOL = /\b[1-9A-HJ-NP-Za-km-z]{32,44}\b/g;
const SCORE = /\bscore\b[^0-9.\n]{0,20}(\d{1,3})\b/gi;
const SAFE_CLAIM = /\b(is|are|looks|appears|seems|deemed|considered)\s+(completely |totally |entirely |fully )?(safe|clean|risk[- ]free|harmless|secure|trustworthy)\b|\bno risks?\b(?!\s+(?:assessment|score|scores|check|checks|data|rating|category))|\bnothing to worry\b/i;

function guardSentence(s, { known, evidenceText, anyUnavailable }) {
  const addrs = [...(s.match(EVM) ?? []), ...(s.match(HASH) ?? []), ...((s.match(SOL) ?? []).filter((x) => /\d/.test(x) && /[a-z]/.test(x) && /[A-Z]/.test(x)))];
  if (addrs.find((a) => !known.includes(a.toLowerCase()))) return { code: 'unverified_identifier', text: 'A sentence named an address or hash that no tool returned. It was removed.' };
  const scores = [...s.matchAll(SCORE)].map((m) => m[1]);
  if (scores.some((n) => !new RegExp(`"score":${n}[,}]`).test(evidenceText))) return { code: 'unverified_score', text: 'A sentence stated a risk score that no deterministic check produced. It was removed.' };
  if (anyUnavailable && SAFE_CLAIM.test(s)) return { code: 'safe_claim_with_unavailable', text: 'A sentence called the subject safe while a check was unavailable. It was removed.' };
  return null;
}

// Line breaks are kept, so short paragraphs and "- " lists survive the guard. A line whose every
// sentence was removed is dropped.
export function guardExplanation(text, { evidenceText, allowedText = '', anyUnavailable }) {
  const notes = [];
  const ctx = { known: `${evidenceText}\n${allowedText}`.toLowerCase(), evidenceText, anyUnavailable };
  const lines = [];
  for (const line of String(text ?? '').replace(/\r/g, '').split('\n')) {
    if (!line.trim()) { if (lines.length && lines[lines.length - 1] !== '') lines.push(''); continue; }
    const lead = line.match(/^\s*(?:[-*\u2022]\s+|\d+[.)]\s+)?/)[0];
    const sentences = line.slice(lead.length).split(/(?<=[.!?])\s+/).filter(Boolean);
    const kept = [];
    for (const s of sentences) {
      const note = guardSentence(s, ctx);
      if (note) notes.push(note);
      else kept.push(s);
    }
    if (kept.length) lines.push(`${lead}${kept.join(' ')}`);
  }
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  const unique = [...new Map(notes.map((n) => [n.code, n])).values()];
  return { text: lines.join('\n').trim(), notes: unique };
}

// For an answer that is still being written: guards only the part that ends in a finished
// sentence or line, so a half-written sentence is never shown and never judged early.
export function guardDraft(text, opts) {
  const t = String(text ?? '');
  let cut = -1;
  const re = /[.!?](?=\s)|\n/g;
  let m;
  while ((m = re.exec(t))) cut = m.index + 1;
  if (cut <= 0) return '';
  return guardExplanation(t.slice(0, cut), opts).text;
}
