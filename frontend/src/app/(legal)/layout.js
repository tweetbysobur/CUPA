import Link from "next/link";
import { LegalFooter } from "@/components/legal/legal-page";

export default function LegalLayout({ children }) {
  return (
    <div className="mx-auto flex min-h-screen w-full max-w-3xl flex-col px-5 py-10 sm:py-14">
      <Link href="/" className="mb-10 inline-flex items-center gap-2.5 rounded-lg">
        {/* eslint-disable-next-line @next/next/no-img-element -- local brand SVG at a fixed size */}
        <img src="/brand/cupa-mark.svg" alt="" width={32} height={32} className="size-8" />
        <span className="font-display text-lg font-semibold tracking-[0.08em] text-brand">CUPA</span>
      </Link>
      <main id="main" className="flex-1">
        {children}
      </main>
      <LegalFooter />
    </div>
  );
}
