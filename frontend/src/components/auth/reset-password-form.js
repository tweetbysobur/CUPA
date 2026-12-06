"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { AuthCard, linkClass } from "@/components/auth/auth-card";
import { Button } from "@/components/ui/button";
import { Field, FormMessage } from "@/components/ui/field";
import { apiRequest, errorMessage } from "@/lib/api";

// Reads the token from the URL fragment once, then removes it from the address bar.
let captured;
function readToken() {
  if (captured === undefined) {
    captured = new URLSearchParams(window.location.hash.slice(1)).get("token");
    if (captured) window.history.replaceState(null, "", window.location.pathname);
  }
  return captured;
}
const noop = () => () => {};

export function ResetPasswordForm() {
  const router = useRouter();
  const token = useSyncExternalStore(noop, readToken, () => undefined);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(e) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const password = String(f.get("password") ?? "");
    const confirm = String(f.get("confirm") ?? "");
    const next = {};
    if (password.length < 12) next.password = "Use at least 12 characters.";
    else if (password.length > 128) next.password = "Use 128 characters or fewer.";
    else if (confirm !== password) next.confirm = "The passwords do not match.";
    setErrors(next);
    setFormError(null);
    if (Object.keys(next).length) return;
    setPending(true);
    const res = await apiRequest("POST", "/v1/auth/reset-password", { body: { token, password } });
    setPending(false);
    if (res.kind === "ok") router.replace("/sign-in?reset=1");
    else setFormError(errorMessage(res));
  }

  const footer = (
    <Link href="/sign-in" className={linkClass}>
      Back to sign in
    </Link>
  );
  if (token === undefined) return <AuthCard title="Choose a new password" footer={footer} />;
  if (!token) {
    return (
      <AuthCard title="Choose a new password" footer={footer}>
        <FormMessage>
          This link is missing its token. Open the link from your email again, or{" "}
          <Link href="/forgot-password" className={linkClass}>
            request a new one
          </Link>
          .
        </FormMessage>
      </AuthCard>
    );
  }
  return (
    <AuthCard title="Choose a new password" description="Resetting signs you out on every device." footer={footer}>
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <FormMessage>{formError}</FormMessage>
        <Field id="password" label="New password" type="password" autoComplete="new-password" hint="At least 12 characters." error={errors.password} />
        <Field id="confirm" label="Confirm new password" type="password" autoComplete="new-password" error={errors.confirm} />
        <Button type="submit" variant="primary" disabled={pending} className="w-full justify-center">
          {pending ? "Saving" : "Save new password"}
        </Button>
      </form>
    </AuthCard>
  );
}
