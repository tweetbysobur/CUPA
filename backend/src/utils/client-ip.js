// The client address used for rate limits. On Vercel the edge sets x-vercel-forwarded-for to the
// visitor's address and overwrites any value the visitor sent, so it is read first there. Without it,
// every visitor would share the platform's own address and one visitor could use up everyone's limit.
export function clientIpOf(req, { header = null, onVercel = Boolean(process.env.VERCEL) } = {}) {
  const first = (name) => (name ? String(req.headers?.[name] ?? '').split(',')[0].trim() : '');
  return (onVercel && first('x-vercel-forwarded-for')) || first(header) || req.ip || 'unknown';
}
