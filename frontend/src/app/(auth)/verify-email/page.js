import { Suspense } from "react";
import { VerifyEmail } from "@/components/auth/verify-email";

export const metadata = { title: "Verify email · CUPA" };

export default function Page() {
  return (
    <Suspense>
      <VerifyEmail />
    </Suspense>
  );
}
