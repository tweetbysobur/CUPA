import Link from "next/link";
import { LegalFooter } from "@/components/legal/legal-page";

export default function LegalLayout({ children }) {
  return (
    <div className="mx-auto flex min-h-screen w-full max-w-3xl flex-col px-5 py-10 sm:py-14">
      <Link href="/" className="mb-10 w-fit rounded font-mono text-sm font-semibold tracking-[0.2em] text-fg">
        CUPA
      </Link>
      <main id="main" className="flex-1">
        {children}
      </main>
      <LegalFooter />
    </div>
  );
}
