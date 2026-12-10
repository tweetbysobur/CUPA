"use client";

import { useState } from "react";

// A token's logo from CoinGecko, or a lettered brand chip when there is none or it fails to load.
// Cosmetic only: a missing logo says nothing about the token. Only CoinGecko image hosts are drawn,
// the same list the API enforces.
const HOSTS = new Set(["assets.coingecko.com", "coin-images.coingecko.com", "assets.geckoterminal.com"]);

function safeUrl(value) {
  if (typeof value !== "string") return null;
  try {
    const u = new URL(value);
    return u.protocol === "https:" && HOSTS.has(u.hostname) ? u.toString() : null;
  } catch {
    return null;
  }
}

const letters = (symbol) => (typeof symbol === "string" && symbol.trim() ? symbol.trim().slice(0, 2).toUpperCase() : "?");

export function TokenLogo({ url, symbol, size = 24, className = "" }) {
  const [failed, setFailed] = useState(false);
  const src = failed ? null : safeUrl(url);
  const box = { width: size, height: size };
  if (src) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- remote CoinGecko image at a fixed small size; next/image would need a remote host config for no gain
      <img
        src={src}
        alt=""
        width={size}
        height={size}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`shrink-0 rounded-full bg-surface-3 object-cover ${className}`}
        style={box}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center rounded-full bg-brand font-medium text-on-brand ${className}`}
      style={{ ...box, fontSize: Math.max(9, Math.round(size * 0.38)) }}
    >
      {letters(symbol)}
    </span>
  );
}
