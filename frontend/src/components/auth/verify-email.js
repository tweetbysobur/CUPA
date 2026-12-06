"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AuthCard, linkClass } from "@/components/auth/auth-card";
import { FormMessage } from "@/components/ui/field";
import { apiRequest, errorMessage } from "@/lib/api";

// The token arrives in the URL fragment, which browsers never send to servers
// or in Referer headers. It is read and submitted once per page load (effects
// can run twice in development), then removed from the address bar.
let verification;
function verifyOnce() {
  if (!verification) {
    const token = new URLSearchParams(window.location.hash.slice(1)).get("token");
    window.history.replaceState(null, "", window.location.pathname);
    verification = token ? apiRequest("POST", "/v1/auth/verify-email", { body: { token } }) : Promise.resolve(null);
  }
  return verification;
}

export function VerifyEmail() {
  const [state, setState] = useState({ status: "verifying", message: null });

  useEffect(() => {
    verifyOnce().then((res) => {
      if (!res) setState({ status: "failed", message: "This link is missing its token. Open the link from your email again." });
      else if (res.kind === "ok") setState({ status: "verified", message: null });
      else if (res.kind !== "aborted") setState({ status: "failed", message: errorMessage(res) });
    });
  }, []);

  return (
    <AuthCard title="Verify your email">
      <div aria-live="polite">
        {state.status === "verifying" && <p className="text-sm text-fg-2">Verifying your email address.</p>}
        {state.status === "verified" && <FormMessage tone="success">Your email address is verified. You can sign in now.</FormMessage>}
        {state.status === "failed" && <FormMessage>{state.message}</FormMessage>}
      </div>
      {state.status !== "verifying" && (
        <Link href="/sign-in" className={`${linkClass} mt-6 inline-block text-sm`}>
          Go to sign in
        </Link>
      )}
    </AuthCard>
  );
}
