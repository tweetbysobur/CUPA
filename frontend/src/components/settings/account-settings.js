"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/ui/field";
import { SettingsRow, SettingsSection } from "@/components/ui/settings-section";
import { Status } from "@/components/ui/status";
import { apiRequest, errorMessage } from "@/lib/api";
import { AUTH_ERRORS } from "@/lib/auth-messages";
import { ECOSYSTEM_LABEL, shortAddress, walletAuth } from "@/lib/wallet-sign-in";

const LINK = "inline-flex min-h-8 items-center rounded-md border border-border bg-surface-2 px-3 text-[13px] text-fg transition-colors hover:bg-surface-3";

function initials(user) {
  const source = (user.name || user.email || "").trim();
  const parts = source.split(/[\s@._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "?";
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

  async function linkWallet(ecosystem) {
    setPending(`link-${ecosystem}`);
    setMessage(null);
    const r = await walletAuth(ecosystem, { intent: "link", csrfToken: session.csrfToken });
    setPending(null);
    if (!r.ok) return setMessage({ tone: "danger", text: r.text });
    session.setUser(r.data.user);
    setMessage({ tone: "success", text: `Your ${ECOSYSTEM_LABEL[ecosystem]} wallet is linked. You can sign in with it.` });
  }

  async function unlinkWallet(ecosystem) {
    setPending(`unlink-${ecosystem}`);
    setMessage(null);
    const res = await apiRequest("DELETE", `/v1/auth/wallet/link/${ecosystem}`, { csrfToken: session.csrfToken });
    setPending(null);
    if (res.kind !== "ok") return setMessage({ tone: "danger", text: errorMessage(res) });
    session.setUser(res.data.user);
    setMessage({ tone: "success", text: `The ${ECOSYSTEM_LABEL[ecosystem]} wallet no longer signs in to this account.` });
  }

  if (!user) return null;
  const wallets = user.wallets ?? [];
  // Methods left after removing one: the server refuses removing the last, the hint says so first.
  const methodCount = Number(user.hasPassword) + Number(user.google.linked) + wallets.length;
  return (
    <div className="divide-y divide-border-soft">
      {message && (
        <div className="pb-6">
          <FormMessage tone={message.tone}>{message.text}</FormMessage>
        </div>
      )}
      <SettingsSection id="profile" title="Profile" description="Who this CUPA account belongs to.">
        <div className="flex items-center gap-4 px-5 py-5">
          <span aria-hidden="true" className="flex size-12 shrink-0 items-center justify-center rounded-full bg-brand-soft font-display text-base font-semibold text-brand-strong">
            {initials(user)}
          </span>
          <div className="min-w-0">
            <p className="truncate font-display text-[19px] font-semibold tracking-tight text-fg">{user.name || "No name set"}</p>
            <p className="truncate text-sm text-fg-2">{user.email ?? "No email. This account signs in with a wallet."}</p>
          </div>
        </div>
        {user.email && (
          <SettingsRow label="Email status" hint={user.emailVerified ? undefined : "Verify your email to add wallets and get alerts."}>
            <Status tone={user.emailVerified ? "success" : "warning"}>{user.emailVerified ? "Verified" : "Not verified"}</Status>
          </SettingsRow>
        )}
      </SettingsSection>

      <SettingsSection
        id="sign-in-methods"
        title="Sign-in methods"
        description="Ways you can sign in to this account. A sign-in wallet is separate from the wallets you monitor, and opens only this account."
      >
        {user.email && (
          <SettingsRow label="Password" hint={user.hasPassword ? "Sign in with your email and password." : "No password on this account yet."}>
            <Status tone={user.hasPassword ? "success" : "unavailable"}>{user.hasPassword ? "Set" : "Not set"}</Status>
            <Link href="/forgot-password" className={LINK}>
              {user.hasPassword ? "Change" : "Set a password"}
            </Link>
          </SettingsRow>
        )}
        <SettingsRow
          label="Google"
          hint={user.google.linked ? `${user.google.email}${methodCount > 1 ? "" : ". Link a wallet before unlinking Google, so you can still sign in."}` : "Sign in with your Google account."}
        >
          {user.google.linked ? (
            <>
              <Status tone="success">Linked</Status>
              <Button onClick={unlinkGoogle} disabled={pending !== null || methodCount < 2} className="min-h-8 text-[13px]">
                {pending === "unlink" ? "Unlinking" : "Unlink"}
              </Button>
            </>
          ) : (
            <Button onClick={linkGoogle} disabled={pending !== null} className="min-h-8 text-[13px]">
              {pending === "link" ? "Opening Google" : "Link Google"}
            </Button>
          )}
        </SettingsRow>
        {["solana", "evm"].map((ecosystem) => {
          const linked = wallets.find((w) => w.ecosystem === ecosystem);
          const label = ECOSYSTEM_LABEL[ecosystem];
          return (
            <SettingsRow
              key={ecosystem}
              label={`${label} wallet`}
              hint={
                linked ? (
                  <>
                    <span className="num text-fg-2" title={linked.address}>{shortAddress(linked.address)}</span>
                    {methodCount > 1 ? "" : `. Link Google or another wallet before unlinking this one.`}
                  </>
                ) : (
                  `Sign in by signing a message in your ${label} wallet. It sends nothing and costs no fee.`
                )
              }
            >
              {linked ? (
                <>
                  <Status tone="success">Linked</Status>
                  <Button onClick={() => unlinkWallet(ecosystem)} disabled={pending !== null || methodCount < 2} className="min-h-8 text-[13px]">
                    {pending === `unlink-${ecosystem}` ? "Unlinking" : "Unlink"}
                  </Button>
                </>
              ) : (
                <Button onClick={() => linkWallet(ecosystem)} disabled={pending !== null} className="min-h-8 text-[13px]">
                  {pending === `link-${ecosystem}` ? "Waiting for wallet" : "Link wallet"}
                </Button>
              )}
            </SettingsRow>
          );
        })}
      </SettingsSection>

      <SettingsSection id="alerts" title="Alerts" description="In-app, email and Telegram alerts are set in Notifications.">
        <SettingsRow label="Alert delivery" hint="Choose where alerts go and from which severity.">
          <Link href="/notifications" className={LINK}>
            Open Notifications
          </Link>
        </SettingsRow>
      </SettingsSection>

      <SettingsSection id="activity" title="Account activity" description="Sign-ins, wallet changes, monitoring and protective actions recorded for your account.">
        <SettingsRow label="Activity log" hint="Everything that happened on your account, newest first.">
          <Link href="/settings/activity" className={LINK}>
            View activity
          </Link>
        </SettingsRow>
      </SettingsSection>
    </div>
  );
}
