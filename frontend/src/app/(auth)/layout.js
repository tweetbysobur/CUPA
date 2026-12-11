import Link from "next/link";
import { AuthShowcase } from "@/components/auth/auth-showcase";

export default function AuthLayout({ children }) {
  return (
    <div className="min-h-screen bg-surface lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:gap-4 lg:p-4">
      <div className="flex min-h-screen flex-col px-6 py-8 sm:px-10 lg:min-h-[calc(100vh-2rem)] lg:py-6">
        <Link href="/" className="inline-flex w-fit items-center gap-2.5 rounded-lg">
          {/* eslint-disable-next-line @next/next/no-img-element -- local brand SVG at a fixed size */}
          <img src="/brand/cupa-mark.svg" alt="" width={32} height={32} className="size-8" />
          <span className="font-display text-lg font-semibold tracking-[0.08em] text-brand">CUPA</span>
        </Link>
        <main id="main" className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-12">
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
  );
}
