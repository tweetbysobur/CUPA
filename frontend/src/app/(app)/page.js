import Link from "next/link";
import { Overview } from "@/components/overview/overview";

export const metadata = { title: "Overview · CUPA" };

export default function OverviewPage() {
  return (
    <>
      <header className="mb-4 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-semibold tracking-tight text-fg">Overview</h1>
          <p className="mt-1 text-sm text-fg-3">Every part of CUPA as a card. Open one to see more, or go to its page.</p>
        </div>
        <Link href="/wallets" className="inline-flex min-h-9 items-center rounded-lg bg-brand px-3.5 text-[13px] font-medium text-on-brand hover:bg-brand-strong">
          Add a wallet
        </Link>
      </header>
      <Overview />
    </>
  );
}
