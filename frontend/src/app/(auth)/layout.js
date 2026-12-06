import Link from "next/link";

export default function AuthLayout({ children }) {
  return (
    <div className="flex min-h-screen flex-col items-center px-4 py-10 sm:py-16">
      <Link href="/" className="mb-10 rounded font-mono text-sm font-semibold tracking-[0.2em] text-fg">
        CUPA
      </Link>
      <main id="main" className="w-full max-w-sm">
        {children}
      </main>
      <nav aria-label="Legal" className="mt-10 flex gap-5 text-xs text-fg-3">
        <Link href="/privacy" className="rounded hover:text-fg">
          Privacy Policy
        </Link>
        <Link href="/terms" className="rounded hover:text-fg">
          Terms of Service
        </Link>
      </nav>
    </div>
  );
}
