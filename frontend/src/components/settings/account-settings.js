"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/ui/field";
import { Panel } from "@/components/ui/panel";
import { Status } from "@/components/ui/status";
import { apiRequest, errorMessage } from "@/lib/api";
import { AUTH_ERRORS } from "@/lib/auth-messages";

function Row({ label, children }) {
  return (
    <div className="flex flex-col gap-1 py-3 text-sm sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <dt className="text-fg-2">{label}</dt>
      <dd className="min-w-0 break-words text-fg sm:text-right">{children}</dd>
    </div>
  );
}

export function AccountSettings() {
  const session = useSession();
  const params = useSearchParams();
  const [message, setMessage] = useState(() => {
    if (params.get("linked") === "google") return { tone: "success", text: "Google is now linked. You can sign in with it." };
    const error = AUTH_ERRORS[params.get("error")];
    return error ? { tone: "danger", text: error } : null;
  });
  const [pending, setPending] = useState(null);
  const user = session.user;

  async function linkGoogle() {
    setPending("link");
    setMessage(null);
    const res = await apiRequest("POST", "/v1/auth/google/link", { body: {}, csrfToken: session.csrfToken });
    if (res.kind === "ok") {
      window.location.assign(res.data.authorizationUrl);
      return;
    }
    setPending(null);
    setMessage({ tone: "danger", text: res.error?.code === "GOOGLE_NOT_CONFIGURED" ? AUTH_ERRORS.google_unavailable : errorMessage(res) });
  }

  async function unlinkGoogle() {
    setPending("unlink");
    setMessage(null);
    const res = await apiRequest("DELETE", "/v1/auth/google/link", { csrfToken: session.csrfToken });
    setPending(null);
    if (res.kind === "ok") {
      session.setUser(res.data.user);
      setMessage({ tone: "success", text: "Google is no longer linked." });
    } else {
      setMessage({ tone: "danger", text: errorMessage(res) });
    }
  }

  if (!user) return null;
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      {message && (
        <div className="lg:col-span-2">
          <FormMessage tone={message.tone}>{message.text}</FormMessage>
        </div>
      )}
      <Panel id="profile" title="Profile">
        <dl className="divide-y divide-border">
          <Row label="Name">{user.name}</Row>
          <Row label="Email">{user.email}</Row>
          <Row label="Email status">
            <Status tone={user.emailVerified ? "success" : "warning"}>{user.emailVerified ? "Verified" : "Not verified"}</Status>
          </Row>
        </dl>
      </Panel>
      <Panel id="sign-in-methods" title="Sign-in methods" description="Ways you can sign in to this account.">
        <dl className="divide-y divide-border">
          <Row label="Password">
            {user.hasPassword ? (
              <span className="flex flex-wrap items-center gap-3 sm:justify-end">
                <Status tone="success">Set</Status>
                <Link href="/forgot-password" className="rounded text-sm text-fg underline decoration-border underline-offset-4 hover:decoration-fg">
                  Change
                </Link>
              </span>
            ) : (
              <span className="flex flex-wrap items-center gap-3 sm:justify-end">
                <Status tone="unavailable">Not set</Status>
                <Link href="/forgot-password" className="rounded text-sm text-fg underline decoration-border underline-offset-4 hover:decoration-fg">
                  Set a password
                </Link>
              </span>
            )}
          </Row>
          <Row label="Google">
            {user.google.linked ? (
              <span className="flex flex-wrap items-center gap-3 sm:justify-end">
                <span className="break-all">{user.google.email}</span>
                <Button onClick={unlinkGoogle} disabled={pending !== null}>
                  {pending === "unlink" ? "Unlinking" : "Unlink"}
                </Button>
              </span>
            ) : (
              <Button onClick={linkGoogle} disabled={pending !== null}>
                {pending === "link" ? "Opening Google" : "Link Google"}
              </Button>
            )}
          </Row>
        </dl>
        {user.google.linked && !user.hasPassword && (
          <p className="mt-3 text-xs text-fg-2">Set a password before unlinking Google, so you can still sign in.</p>
        )}
      </Panel>
      <Panel id="activity" title="Account activity" description="Sign-ins, wallet changes, monitoring and protective actions recorded for your account.">
        <Link href="/settings/activity" className="rounded text-sm text-fg underline decoration-border underline-offset-4 hover:decoration-fg">
          View account activity
        </Link>
      </Panel>
    </div>
  );
}
