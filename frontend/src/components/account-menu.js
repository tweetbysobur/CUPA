"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useSession } from "@/components/session-provider";
import { Icon } from "@/components/ui/icon";

function initialOf(user) {
  return (user.name || user.email || "?").trim().charAt(0).toUpperCase();
}

// The signed-in person at the foot of the sidebar: their initial, name and email, and a way to sign out.
export function AccountCard({ user, collapsed = false, onSignOut, pending = false, failed = false }) {
  if (collapsed) {
    return (
      <div className="flex justify-center">
        <span title={`${user.name ?? ""} ${user.email ?? ""}`.trim()} className="inline-flex size-8 items-center justify-center rounded-full bg-brand-soft text-xs font-medium text-brand-strong">
          {initialOf(user)}
          <span className="sr-only">Signed in as {user.email ?? user.name}. Expand the sidebar to sign out.</span>
        </span>
      </div>
    );
  }
  return (
    <div>
      <div className="flex items-center gap-2.5 rounded-xl border border-border-soft bg-surface-2 p-2">
        <span aria-hidden="true" className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-brand text-xs font-medium text-on-brand">
          {initialOf(user)}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-medium text-fg">{user.name || user.email}</p>
          {user.name && <p className="truncate text-xs text-fg-3">{user.email}</p>}
        </div>
        <button
          type="button"
          onClick={onSignOut}
          disabled={pending}
          title="Sign out"
          className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-fg-3 transition-colors hover:bg-surface hover:text-fg disabled:opacity-50"
        >
          <Icon name="logout" className="size-4" />
          <span className="sr-only">{pending ? "Signing out" : "Sign out"}</span>
        </button>
      </div>
      {failed && (
        <p role="alert" className="mt-1.5 px-1 text-xs text-danger">
          Sign-out failed. Try again.
        </p>
      )}
    </div>
  );
}

export function AccountMenu({ collapsed = false }) {
  const session = useSession();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!session.user) return null;

  async function signOut() {
    setPending(true);
    setFailed(false);
    const res = await session.signOut();
    setPending(false);
    if (res.kind === "ok" || res.status === 401) router.replace("/sign-in");
    else setFailed(true);
  }

  return <AccountCard user={session.user} collapsed={collapsed} onSignOut={signOut} pending={pending} failed={failed} />;
}
