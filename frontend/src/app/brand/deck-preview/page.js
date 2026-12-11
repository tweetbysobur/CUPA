"use client";

// Temporary design check for the card deck, with example figures. Removed right after the check.
import { AnimatePresence, LayoutGroup } from "motion/react";
import { useCallback, useState } from "react";
import { AppShell } from "@/components/app-shell";
import { DeckCard, DoorCard, Figure, Unfolded } from "@/components/overview/deck";
import { Status } from "@/components/ui/status";

const ORDER = ["portfolio", "attention", "threats", "wallets", "approvals", "investigations", "coverage", "health"];
const body = <p className="text-[13px] text-fg-2">Example content for a layout check.</p>;
const cards = Object.fromEntries(ORDER.map((id) => [id, { title: id, href: "/", body }]));

export default function DeckPreview() {
  const [open, setOpen] = useState(null);
  const unfold = useCallback((id) => setOpen({ origin: id, current: id, dir: 1 }), []);
  const sw = useCallback((s) => setOpen((o) => o && { ...o, current: ORDER[(ORDER.indexOf(o.current) + s + ORDER.length) % ORDER.length], dir: s }), []);
  const fold = useCallback(() => setOpen(null), []);
  const big = "num text-[30px] font-semibold leading-none tracking-tight text-fg";
  return (
    <AppShell>
      <header className="mb-4">
        <h1 className="text-[24px] font-semibold tracking-tight text-fg">Overview · Example</h1>
        <p className="mt-1 text-sm text-fg-3">Every part of CUPA as a card. Open one to see more, or go to its page.</p>
      </header>
      <LayoutGroup>
        <div data-fill className="relative flex-1 md:min-h-0">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:h-full lg:grid-cols-3 lg:grid-rows-[repeat(4,minmax(176px,1fr))] xl:grid-cols-4 xl:grid-rows-[repeat(3,minmax(184px,1fr))]">
            <DeckCard id="portfolio" title="Portfolio value · Example" href="/" onUnfold={unfold} brand className="sm:col-span-2" foot="Example figures." backdrop={<svg viewBox="0 0 200 200" aria-hidden="true" className="pointer-events-none absolute -bottom-24 -right-10 -z-10 size-72 opacity-50"><defs><linearGradient id="deck-ring" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#0AD5FD" /><stop offset="1" stopColor="#9472FF" /></linearGradient></defs><circle cx="100" cy="100" r="72" fill="none" stroke="url(#deck-ring)" strokeWidth="26" /></svg>}>
              <p className="text-[34px] font-semibold xl:text-[40px] leading-none tracking-tight"><Figure value={24816.4} format={{ style: "currency", currency: "USD" }} className="num" /></p>
              <p className="mt-3 text-[13px]"><span className="glass num rounded-md px-2 py-0.5 font-medium">▲ $312.08 (1.27%)</span> over 7 days</p>
              
            </DeckCard>
            <DeckCard id="attention" title="Needs attention" icon="alert" onUnfold={unfold}>
              <p className={big}><Figure value={2} /></p>
              <p className="mt-2.5 line-clamp-2 text-[13px] text-fg-2 lg:line-clamp-1 xl:line-clamp-2">2 critical or high findings open</p>
            </DeckCard>
            <DeckCard id="threats" title="Threat Centre" icon="threat" href="/" onUnfold={unfold} reading>
              <p className={big}>-</p>
              <p className="mt-2.5 text-[13px] text-fg-3">Reading findings</p>
            </DeckCard>
            <DeckCard id="wallets" title="Wallet Intelligence" icon="wallet" href="/" onUnfold={unfold}>
              <p className={big}><Figure value={3} /> <span className="text-sm font-normal text-fg-3">wallets</span></p>
              <p className="mt-2.5 line-clamp-2 text-[13px] text-fg-2 lg:line-clamp-1 xl:line-clamp-2">8 of 9 networks monitored</p>
            </DeckCard>
            <DeckCard id="approvals" title="Approval Guardian" icon="approval" href="/" onUnfold={unfold}>
              <p className={big}><Figure value={1} /> <span className="text-sm font-normal text-fg-3">risky</span></p>
              <p className="mt-2.5 line-clamp-2 text-[13px] text-fg-2 lg:line-clamp-1 xl:line-clamp-2">Flagged by completed approval checks.</p>
            </DeckCard>
            <DoorCard title="Wallet Guardian" icon="guardian" href="/">Protective actions you approved, and what CUPA verified on-chain afterwards.</DoorCard>
            <DeckCard id="investigations" title="AI Security Investigator" icon="investigator" href="/" onUnfold={unfold}>
              <p className={big}><Figure value={4} /> <span className="text-sm font-normal text-fg-3">asked</span></p>
              <p className="mt-2.5 line-clamp-2 text-[13px] text-fg-2 lg:line-clamp-1 xl:line-clamp-2">Is this USDC approval safe to keep?</p>
            </DeckCard>
            <DoorCard title="Token and Contract Intelligence" icon="contract" href="/">Look up a token or contract before you interact with it.</DoorCard>
            <DoorCard title="Safe Trade Engine" icon="trade" href="/">Check a transaction before you sign it.</DoorCard>
            <DeckCard id="coverage" title="Network coverage" icon="network" onUnfold={unfold}>
              <p className={big}><Figure value={4} /> <span className="text-sm font-normal text-fg-3">of 4</span></p>
              <p className="mt-2.5 line-clamp-2 text-[13px] text-fg-2 lg:line-clamp-1 xl:line-clamp-2">Networks read in full for your wallets</p>
            </DeckCard>
            <DeckCard id="health" title="System Health" icon="health" onUnfold={unfold}>
              <p className="text-lg font-semibold text-fg"><Status tone="success">Operational</Status></p>
              <p className="mt-2.5 line-clamp-2 text-[13px] text-fg-2 lg:line-clamp-1 xl:line-clamp-2">API and database, checked 09:40</p>
            </DeckCard>
          </div>
          <AnimatePresence>{open && <Unfolded key="u" origin={open.origin} current={open.current} dir={open.dir} order={ORDER} cards={cards} onSwitch={sw} onClose={fold} />}</AnimatePresence>
        </div>
      </LayoutGroup>
    </AppShell>
  );
}
