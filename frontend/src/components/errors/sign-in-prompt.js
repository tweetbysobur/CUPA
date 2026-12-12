import Link from "next/link";
import { NAVIGATION, isActive } from "@/lib/navigation";
import { ErrorLink, ErrorScreen } from "@/components/errors/error-screen";

// Shown in place of an app page when nobody is signed in. App pages show a person's own
// wallets, findings and alerts, so nothing from the page renders here; the visitor stays on
// the address they opened and signing in brings them back to it.
export function SignInPrompt({ pathname }) {
  const page = [...NAVIGATION].reverse().find((item) => isActive(item.href, pathname));
  const title = page ? `Create an account or sign in to open ${page.label}` : "Create an account or sign in to open this page";
  const next = pathname && pathname !== "/" ? `?next=${encodeURIComponent(pathname)}` : "";
  return (
    <ErrorScreen
      page
      title={title}
      actions={
        <>
          <ErrorLink href={`/sign-up${next}`} primary>
            Create account
          </ErrorLink>
          <ErrorLink href={`/sign-in${next}`}>Sign in</ErrorLink>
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
      This page shows your own wallets, findings and alerts, so it needs a free CUPA account. After you sign up or sign in, it opens right here.
    </ErrorScreen>
  );
}
