import Link from "next/link";
import { AuthShowcase } from "@/components/auth/auth-showcase";

// On a wide screen the two halves sit in one framed panel sized to its content, so a tall viewport (a phone
// in desktop mode, a portrait monitor) gets a centred panel, not a page stretched to the window's height. The
// panel grows with a longer form, like sign-up, instead of cutting off its last lines. Phones and tablets get
// the form alone at full height.
export default function AuthLayout({ children }) {
  return (
    <div className="min-h-dvh bg-surface lg:flex lg:items-center lg:justify-center lg:bg-surface-2 lg:p-6">
      <div className="lg:grid lg:min-h-[min(calc(100dvh-3rem),640px)] lg:w-full lg:max-w-[1360px] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:gap-4 lg:overflow-hidden lg:rounded-3xl lg:bg-surface lg:p-4 lg:shadow-[0_24px_64px_-32px_rgba(20,27,77,0.25)]">
        <div className="flex min-h-dvh flex-col px-6 py-8 sm:px-10 lg:min-h-0 lg:py-6">
          <Link href="/" className="inline-flex w-fit items-center gap-2.5 rounded-lg">
            {/* eslint-disable-next-line @next/next/no-img-element -- local brand SVG at a fixed size */}
            <img src="/brand/cupa-mark.svg" alt="" width={32} height={32} className="size-8" />
            <span className="font-display text-lg font-semibold tracking-[0.08em] text-brand">CUPA</span>
          </Link>
          <main id="main" className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10 lg:py-8">
            {children}
          </main>
          <footer className="flex items-center justify-between gap-4 text-xs text-fg-3">
            <nav aria-label="Legal" className="flex gap-5">
              <Link href="/privacy" className="rounded hover:text-fg">
                Privacy Policy
              </Link>
              <Link href="/terms" className="rounded hover:text-fg">
                Terms of Service
              </Link>
            </nav>
            <span>© CUPA</span>
          </footer>
        </div>
        <AuthShowcase />
      </div>
    </div>
  );
}
