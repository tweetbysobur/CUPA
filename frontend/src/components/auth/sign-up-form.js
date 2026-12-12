"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { AuthCard, linkClass } from "@/components/auth/auth-card";
import { GoogleButton, OrDivider } from "@/components/auth/google-button";
import { WalletButtons } from "@/components/auth/wallet-buttons";
import { Button } from "@/components/ui/button";
import { Field, FormMessage } from "@/components/ui/field";
import { apiRequest, errorMessage } from "@/lib/api";
import { useAuthMethods } from "@/lib/auth-methods";
import { safeNext } from "@/lib/auth-messages";

const MIN = 12;

function validate({ name, email, password, confirm }) {
  const e = {};
  if (!name) e.name = "Enter your name.";
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) e.email = "Enter a valid email address.";
  if (password.length < MIN) e.password = `Use at least ${MIN} characters.`;
  else if (password.length > 128) e.password = "Use 128 characters or fewer.";
  if (!e.password && confirm !== password) e.confirm = "The passwords do not match.";
  return e;
}

export function SignUpForm() {
  const nextPath = safeNext(useSearchParams().get("next"));
  const nextQuery = nextPath === "/" ? "" : `?next=${encodeURIComponent(nextPath)}`;
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(null);
  const methods = useAuthMethods();
  const passwordOn = methods?.password === true;

  async function onSubmit(ev) {
    ev.preventDefault();
    const f = new FormData(ev.currentTarget);
    const values = {
      name: String(f.get("name") ?? "").trim(),
      email: String(f.get("email") ?? "").trim(),
      password: String(f.get("password") ?? ""),
      confirm: String(f.get("confirm") ?? ""),
    };
    const next = validate(values);
    setErrors(next);
    setFormError(null);
    if (Object.keys(next).length) return;

    setPending(true);
    const res = await apiRequest("POST", "/v1/auth/register", { body: { name: values.name, email: values.email, password: values.password } });
    setPending(false);
    if (res.kind === "ok") setDone({ email: values.email, delivery: res.data.emailDelivery });
    else setFormError(errorMessage(res));
  }

  if (done) {
    return (
      <AuthCard
        title={done.delivery === "unavailable" ? "Account created" : "Check your email"}
        footer={
          <Link href="/sign-in" className={linkClass}>
            Back to sign in
          </Link>
        }
      >
        {done.delivery === "unavailable" ? (
          <FormMessage tone="info">
            Email delivery is not set up yet, so no verification email was sent to {done.email}. You can sign in once your address is verified.
          </FormMessage>
        ) : (
          <p className="text-sm text-fg-2">
            If <span className="text-fg">{done.email}</span> can be used, we sent a link to verify it. The link expires in 24 hours.
          </p>
        )}
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title="Create your account"
      description="An account is needed to add and monitor wallets."
      footer={
        <>
          Already have an account?{" "}
          <Link href={`/sign-in${nextQuery}`} className={linkClass}>
            Sign in
          </Link>
        </>
      }
    >
      <GoogleButton>Sign up with Google</GoogleButton>
      <OrDivider />
      <WalletButtons verb="Sign up" />
      {methods && !passwordOn && (
        <div className="pt-4">
          <TermsLine />
        </div>
      )}
      {passwordOn && <OrDivider />}
      {passwordOn && (
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <FormMessage>{formError}</FormMessage>
        <Field id="name" label="Name" autoComplete="name" maxLength={100} error={errors.name} />
        <Field id="email" label="Email" type="email" autoComplete="email" inputMode="email" error={errors.email} />
        <Field id="password" label="Password" type="password" autoComplete="new-password" hint={`At least ${MIN} characters.`} error={errors.password} />
        <Field id="confirm" label="Confirm password" type="password" autoComplete="new-password" error={errors.confirm} />
        <Button type="submit" variant="primary" disabled={pending} className="w-full justify-center">
          {pending ? "Creating account" : "Create account"}
        </Button>
        <TermsLine />
      </form>
      )}
    </AuthCard>
  );
}

function TermsLine() {
  return (
    <p className="text-center text-xs text-fg-3">
      By creating an account you agree to the{" "}
      <Link href="/terms" className={linkClass}>
        Terms
      </Link>{" "}
      and the{" "}
      <Link href="/privacy" className={linkClass}>
        Privacy Policy
      </Link>
      .
    </p>
  );
}
