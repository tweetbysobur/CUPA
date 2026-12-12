"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { AuthCard, linkClass } from "@/components/auth/auth-card";
import { GoogleButton, OrDivider } from "@/components/auth/google-button";
import { WalletButtons } from "@/components/auth/wallet-buttons";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { Field, FormMessage } from "@/components/ui/field";
import { apiRequest, errorMessage } from "@/lib/api";
import { AUTH_ERRORS, safeNext } from "@/lib/auth-messages";
import { useAuthMethods } from "@/lib/auth-methods";

export function SignInForm() {
  const router = useRouter();
  const params = useSearchParams();
  const session = useSession();
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(AUTH_ERRORS[params.get("error")] ?? null);
  const [unverifiedEmail, setUnverifiedEmail] = useState(null);
  const [notice, setNotice] = useState(params.get("reset") === "1" ? "Your password was reset. Sign in with the new password." : null);
  const [pending, setPending] = useState(false);
  const methods = useAuthMethods();
  const passwordOn = methods?.password === true;

  async function onSubmit(e) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const email = String(form.get("email") ?? "").trim();
    const password = String(form.get("password") ?? "");
    const next = {};
    if (!email) next.email = "Enter your email address.";
    if (!password) next.password = "Enter your password.";
    setErrors(next);
    setFormError(null);
    setNotice(null);
    setUnverifiedEmail(null);
    if (Object.keys(next).length) return;

    setPending(true);
    const res = await apiRequest("POST", "/v1/auth/login", { body: { email, password } });
    setPending(false);
    if (res.kind === "ok") {
      session.signedIn(res.data.user, res.data.csrfToken);
      router.replace(safeNext(params.get("next")));
      return;
    }
    if (res.error?.code === "EMAIL_NOT_VERIFIED" && passwordOn) setUnverifiedEmail(email);
    setFormError(errorMessage(res));
  }

  async function resend() {
    const res = await apiRequest("POST", "/v1/auth/resend-verification", { body: { email: unverifiedEmail } });
    setUnverifiedEmail(null);
    if (res.kind !== "ok") setFormError(errorMessage(res));
    else if (res.data.emailDelivery === "unavailable") setFormError("Email delivery is not set up yet, so the verification email could not be sent.");
    else setNotice("If that address needs verifying, a new link is on its way.");
  }

  return (
    <AuthCard
      title="Sign in to CUPA"
      description="Welcome back to CUPA."
      footer={
        <>
          New to CUPA?{" "}
          <Link href="/sign-up" className={linkClass}>
            Create an account
          </Link>
        </>
      }
    >
      <GoogleButton />
      <OrDivider />
      <WalletButtons />
      {methods && !passwordOn && (
        <div className="space-y-3 pt-4">
          <FormMessage>{formError}</FormMessage>
          <p className="text-center text-sm leading-6 text-fg-2">
            A wallet opens its own account, separate from Google. To use both, sign in and link the other in Settings. Made an account with a password? Continue with Google using the same email.
          </p>
        </div>
      )}
      {passwordOn && <OrDivider />}
      {passwordOn && (
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <FormMessage>{formError}</FormMessage>
        <FormMessage tone="success">{notice}</FormMessage>
        {unverifiedEmail && (
          <Button variant="secondary" onClick={resend} className="w-full justify-center">
            Send a new verification link
          </Button>
        )}
        <Field id="email" label="Email" type="email" autoComplete="email" inputMode="email" error={errors.email} />
        <div>
          <Field id="password" label="Password" type="password" autoComplete="current-password" error={errors.password} />
          <Link href="/forgot-password" className={`${linkClass} mt-2 inline-block text-xs`}>
            Forgot password?
          </Link>
        </div>
        <Button type="submit" variant="primary" disabled={pending} className="w-full justify-center">
          {pending ? "Signing in" : "Sign in"}
        </Button>
      </form>
      )}
    </AuthCard>
  );
}
