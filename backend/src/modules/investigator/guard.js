// Output guard. The model's explanation is stored apart from the evidence and is never a
// source of facts. This removes sentences that state something the evidence does not hold:
// an address or transaction hash that no tool returned, a score that no tool returned,
// or a "safe" claim while any check was unavailable.

const EVM = /0x[0-9a-fA-F]{40}\b/g;
const HASH = /0x[0-9a-fA-F]{64}\b/g;
const SOL = /\b[1-9A-HJ-NP-Za-km-z]{32,44}\b/g;
const SCORE = /\bscore\b[^0-9.\n]{0,20}(\d{1,3})\b/gi;
const SAFE_CLAIM = /\b(is|are|looks|appears|seems|deemed|considered)\s+(completely |totally |entirely |fully )?(safe|clean|risk[- ]free|harmless|secure|trustworthy)\b|\bno risks?\b|\bnothing to worry\b/i;

export function guardExplanation(text, { evidenceText, allowedText = '', anyUnavailable }) {
  const notes = [];
  const known = `${evidenceText}\n${allowedText}`.toLowerCase();
  const sentences = String(text ?? '').split(/(?<=[.!?])\s+/).filter(Boolean);
  const kept = [];
  for (const s of sentences) {
    const addrs = [...(s.match(EVM) ?? []), ...(s.match(HASH) ?? []), ...((s.match(SOL) ?? []).filter((x) => /\d/.test(x) && /[a-z]/.test(x) && /[A-Z]/.test(x)))];
    const foreign = addrs.find((a) => !known.includes(a.toLowerCase()));
    if (foreign) {
      notes.push({ code: 'unverified_identifier', text: 'A sentence named an address or hash that no tool returned. It was removed.' });
      continue;
    }
    const scores = [...s.matchAll(SCORE)].map((m) => m[1]);
    if (scores.some((n) => !new RegExp(`"score":${n}[,}]`).test(evidenceText))) {
      notes.push({ code: 'unverified_score', text: 'A sentence stated a risk score that no deterministic check produced. It was removed.' });
      continue;
    }
    if (anyUnavailable && SAFE_CLAIM.test(s)) {
      notes.push({ code: 'safe_claim_with_unavailable', text: 'A sentence called the subject safe while a check was unavailable. It was removed.' });
      continue;
    }
    kept.push(s);
  }
  const unique = [...new Map(notes.map((n) => [n.code, n])).values()];
  return { text: kept.join(' ').trim(), notes: unique };
}
