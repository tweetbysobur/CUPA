"use client";

import Link from "next/link";
import { useState } from "react";
import { AuthCard, linkClass } from "@/components/auth/auth-card";
import { Button } from "@/components/ui/button";
import { Field, FormMessage } from "@/components/ui/field";
import { apiRequest, errorMessage } from "@/lib/api";

export function ForgotPasswordForm() {
  const [error, setError] = useState(null);
  const [formError, setFormError] = useState(null);
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(null);

  async function onSubmit(e) {
    e.preventDefault();
    const email = String(new FormData(e.currentTarget).get("email") ?? "").trim();
    setFormError(null);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return setError("Enter a valid email address.");
    setError(null);
    setPending(true);
    const res = await apiRequest("POST", "/v1/auth/forgot-password", { body: { email } });
    setPending(false);
    if (res.kind === "ok") setDone({ email, delivery: res.data.emailDelivery });
    else setFormError(errorMessage(res));
  }

  return (
    <AuthCard
      title="Reset your password"
      description={done ? null : "Enter your account email and we will send a reset link."}
      footer={
        <Link href="/sign-in" className={linkClass}>
          Back to sign in
        </Link>
      }
    >
      {done ? (
        done.delivery === "unavailable" ? (
          <FormMessage tone="info">Email delivery is not set up yet, so no reset email could be sent.</FormMessage>
        ) : (
          <p className="text-sm text-fg-2" role="status">
            If <span className="text-fg">{done.email}</span> has a CUPA account, a reset link is on its way. It expires in 30 minutes.
          </p>
        )
      ) : (
        <form onSubmit={onSubmit} noValidate className="space-y-4">
          <FormMessage>{formError}</FormMessage>
          <Field id="email" label="Email" type="email" autoComplete="email" inputMode="email" error={error} />
          <Button type="submit" variant="primary" disabled={pending} className="w-full justify-center">
            {pending ? "Sending" : "Send reset link"}
          </Button>
        </form>
      )}
    </AuthCard>
  );
}
