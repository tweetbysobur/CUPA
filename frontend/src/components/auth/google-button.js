"use client";

import { useSearchParams } from "next/navigation";
import { safeNext } from "@/lib/auth-messages";

// A full-page navigation: the API runs the OAuth flow and redirects back, to the page the
// visitor was opening when there is one (the API checks it is a same-site path again).
export function GoogleButton({ children = "Continue with Google" }) {
  const next = safeNext(useSearchParams().get("next"));
  return (
    <a
      href={next === "/" ? "/api/v1/auth/google" : `/api/v1/auth/google?next=${encodeURIComponent(next)}`}
      className="inline-flex min-h-10 w-full items-center justify-center gap-2.5 rounded-md border border-border bg-surface-2 px-3 text-sm text-fg transition-colors hover:bg-surface-3"
    >
      <svg viewBox="0 0 18 18" className="size-4" aria-hidden="true" focusable="false">
        <path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62z" />
        <path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.83.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18z" />
        <path fill="#FBBC05" d="M3.97 10.72a5.41 5.41 0 0 1 0-3.44V4.95H.96a9 9 0 0 0 0 8.1l3.01-2.33z" />
        <path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58A9 9 0 0 0 .96 4.95l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58z" />
      </svg>
      {children}
    </a>
  );
}

export function OrDivider() {
  return (
    <div className="my-6 flex items-center gap-3 text-xs text-fg-3" aria-hidden="true">
      <span className="h-px flex-1 bg-border" />
      or
      <span className="h-px flex-1 bg-border" />
    </div>
  );
}
