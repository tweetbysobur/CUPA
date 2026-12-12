import Link from "next/link";
import { NAVIGATION, isActive } from "@/lib/navigation";
import { ErrorLink, ErrorScreen } from "@/components/errors/error-screen";

// Shown in place of an app page when nobody is signed in. App pages show a person's own
// wallets, findings and alerts, so nothing from the page renders here; the visitor stays on
// the address they opened and signing in brings them back to it.
export function SignInPrompt({ pathname }) {
  const page = [...NAVIGATION].reverse().find((item) => isActive(item.href, pathname));
  const title = page ? `Sign in to open ${page.label}` : "Sign in to open this page";
  const next = pathname && pathname !== "/" ? `?next=${encodeURIComponent(pathname)}` : "";
  return (
    <ErrorScreen
      page
      title={title}
      actions={
        <>
          <ErrorLink href={`/sign-in${next}`} primary>
            Sign in
          </ErrorLink>
          <ErrorLink href="/sign-up">Create account</ErrorLink>
        </>
      }
      footer={
        <>
          No account yet? You can still{" "}
          <Link href="/#scan" className="text-brand underline-offset-2 hover:underline">
            scan any address
          </Link>{" "}
          from the home page.
        </>
      }
    >
      This page shows your own wallets, findings and alerts, so it needs a CUPA account.
    </ErrorScreen>
  );
}
