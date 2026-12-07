import Link from "next/link";
import { Panel } from "@/components/ui/panel";

// The wallet API requires a verified email (any sign-in method). Shown when the
// session reports it unverified, or the API answers EMAIL_NOT_VERIFIED.
export function VerifyEmailNotice() {
  return (
    <Panel id="verify-email" title="Verify your email to use Wallet Intelligence">
      <p className="text-sm text-fg-2">
        Wallet Intelligence needs a verified email address. Your current status is in{" "}
        <Link href="/settings" className="rounded text-fg underline decoration-border underline-offset-4 hover:decoration-fg">
          Settings
        </Link>
        .
      </p>
    </Panel>
  );
}
