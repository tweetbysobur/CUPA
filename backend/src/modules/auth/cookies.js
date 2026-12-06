// Cookie names and options. In production the __Host- prefix makes the browser
// require Secure, Path=/ and no Domain, so subdomains cannot set or read it.
export function cookieNames(config) {
  return {
    session: config.isProduction ? '__Host-cupa_session' : 'cupa_session',
    oauth: config.isProduction ? '__Secure-cupa_oauth' : 'cupa_oauth',
  };
}

export function sessionCookieOptions(config, maxAgeMs) {
  return { httpOnly: true, secure: config.isProduction, sameSite: 'lax', path: '/', maxAge: maxAgeMs };
}

// Lax so the browser sends it on the top-level redirect back from Google.
export function oauthCookieOptions(config) {
  return { httpOnly: true, secure: config.isProduction, sameSite: 'lax', path: '/api/v1/auth/google', maxAge: 10 * 60 * 1000 };
}

export function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 1) continue;
    const name = part.slice(0, i).trim();
    if (!(name in out)) {
      try {
        out[name] = decodeURIComponent(part.slice(i + 1).trim());
      } catch {
        // ignore malformed values
      }
    }
  }
  return out;
}
