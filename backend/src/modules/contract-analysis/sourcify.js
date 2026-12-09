// Verified source from Sourcify (public, no key). A contract with no verified source cannot be
// analysed, and that is reported as unavailable. It is never reported as clean.
export class SourceError extends Error {
  constructor(reason) {
    super(reason);
    this.reason = reason;
  }
}

const MAX_BYTES = 2_000_000;

export function createSourcify({ fetchImpl = fetch, baseUrl = 'https://sourcify.dev/server', timeoutMs = 20000 } = {}) {
  return {
    async fetch(chainId, address) {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), timeoutMs);
      let res;
      try {
        res = await fetchImpl(`${baseUrl}/v2/contract/${chainId}/${address}?fields=sources,compilation`, { signal: ctl.signal, headers: { accept: 'application/json' } });
      } catch {
        throw new SourceError('source_fetch_failed');
      } finally {
        clearTimeout(timer);
      }
      if (res.status === 404) throw new SourceError('source_not_verified');
      if (!res.ok) throw new SourceError('source_fetch_failed');
      let d;
      try {
        d = await res.json();
      } catch {
        throw new SourceError('source_fetch_failed');
      }
      const files = Object.entries(d?.sources ?? {}).filter(([, v]) => typeof v?.content === 'string');
      if (!files.length || !d?.compilation?.compilerVersion) throw new SourceError('source_not_verified');
      if (d.compilation.language && d.compilation.language !== 'Solidity') throw new SourceError('unsupported_language');
      const total = files.reduce((n, [, v]) => n + v.content.length, 0);
      if (total > MAX_BYTES) throw new SourceError('source_too_large');
      return {
        sources: Object.fromEntries(files.map(([k, v]) => [k, v.content])),
        compilerVersion: String(d.compilation.compilerVersion).split('+')[0],
        fullyQualifiedName: d.compilation.fullyQualifiedName ?? null,
        name: d.compilation.name ?? null,
        match: d.match ?? null,
      };
    },
  };
}
