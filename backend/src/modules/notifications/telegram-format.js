// Bold in Telegram messages. Text is built as plain strings, with b() marking the few parts that
// matter (a verdict, a count, an amount, the next step). Only at send time is the whole text
// escaped for Telegram's HTML mode and the marks turned into <b> tags, so no value from a provider,
// a wallet label or a question can ever be read as markup. Unbalanced marks are dropped, never sent.
const OPEN = '\u0001';
const CLOSE = '\u0002';
const MARKS = /[\u0001\u0002]/g;

export const b = (s) => `${OPEN}${String(s).replace(MARKS, '')}${CLOSE}`;

export const plainText = (text) => String(text).replace(MARKS, '');

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function balanced(text) {
  let open = false;
  for (const ch of text) {
    if (ch === OPEN) { if (open) return false; open = true; }
    else if (ch === CLOSE) { if (!open) return false; open = false; }
  }
  return !open;
}

export function toTelegramHtml(text) {
  const t = String(text);
  if (!balanced(t)) return esc(plainText(t));
  return esc(t).replaceAll(OPEN, '<b>').replaceAll(CLOSE, '</b>');
}
