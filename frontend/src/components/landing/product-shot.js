import { NetworkMark } from "@/components/landing/network-mark";

// A picture of the app, drawn with the app's own tokens: the wallet security view beside the AI Investigator.
// Every value is example content and the window says so. The figures agree with each other: one confirmed
// high finding puts the score in the High band (60 to 79, PRD 8.1), and the Investigator's answer cites the
// same findings and the same unavailable check.
// On load the window rises in, a scan line passes over the wallet, each check settles from "Checking" to its
// result, the ring fills to the score and the findings follow. Classes live in landing.css; with reduced
// motion every element simply shows its final state.
const COVERAGE = [
  { label: "Token account delegates", state: "Checked", tone: "bg-success", at: 850 },
  { label: "Mint authorities", state: "Checked", tone: "bg-success", at: 1050 },
  { label: "Held token risk reports", state: "Partly checked", tone: "bg-unavailable", at: 1250 },
];

const FINDINGS = [
  { title: "Token with a permanent delegate", meta: "High · Confirmed finding", note: "Another address can move any holder's balance of this token, yours included.", tone: "bg-danger", at: 1500 },
  { title: "Delegate on your USDC account", meta: "Medium · Potential risk", note: "Another address can transfer your whole USDC balance. Revoke it in your wallet.", tone: "bg-warning", at: 1620 },
  { title: "One held token not checked", meta: "Unavailable check", note: "Not part of this score. Risks in it may exist.", tone: "bg-unavailable", at: 1740 },
];

function Dot({ tone }) {
  return <span className={`mt-1.5 size-2 shrink-0 rounded-full ${tone}`} />;
}

function Score() {
  // 64 of 100 on the ring.
  return (
    <svg viewBox="0 0 42 42" className="size-[72px] shrink-0 -rotate-90" aria-hidden="true">
      <circle cx="21" cy="21" r="15.915" fill="none" stroke="var(--surface-elevated)" strokeWidth="4" />
      <circle className="lp-ring" style={{ animationDelay: "1250ms" }} cx="21" cy="21" r="15.915" fill="none" stroke="var(--danger)" strokeWidth="4" strokeLinecap="round" strokeDasharray="64 100" />
    </svg>
  );
}

function SecurityView() {
  return (
    <div className="relative min-w-0 overflow-hidden p-5 sm:p-6">
      <div className="lp-scan" style={{ animationDelay: "650ms" }} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-display text-[17px] font-semibold tracking-tight">Example wallet</p>
          <p className="mt-0.5 flex items-center gap-1.5 text-[12px] text-fg-3">
            <NetworkMark id="solana-mainnet" className="size-3.5 text-fg-2" /> Solana · Watch-only
          </p>
        </div>
        <p className="text-[12px] text-fg-3">Scoring v1-provisional</p>
      </div>

      <div className="mt-5 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <div className="flex items-center gap-4 rounded-2xl border border-border-soft bg-surface-2 p-4">
          <Score />
          <div>
            <p className="text-[12px] text-fg-3">Risk score</p>
            <p className="num mt-0.5 text-[30px] font-semibold leading-none tracking-tight">
              <span className="lp-count" style={{ animationDelay: "1250ms" }} />
            </p>
            <p className="lp-in mt-1.5 flex items-center gap-1.5 text-[13px] font-medium text-danger" style={{ animationDelay: "2050ms" }}>
              <span className="size-2 rounded-full bg-danger" /> High
            </p>
          </div>
        </div>
        <ul className="divide-y divide-border-soft rounded-2xl border border-border-soft px-4">
          {COVERAGE.map((c) => (
            <li key={c.label} className="flex items-center justify-between gap-3 py-2.5 text-[13px]">
              <span className="text-fg-2">{c.label}</span>
              <span className="grid justify-items-end">
                <span className="lp-checking col-start-1 row-start-1 flex items-center gap-1.5 text-fg-3" style={{ animationDelay: `${c.at}ms` }}>
                  <span className="size-1.5 rounded-full bg-brand" /> Checking
                </span>
                <span className="lp-in col-start-1 row-start-1 flex items-center gap-1.5 text-fg" style={{ animationDelay: `${c.at}ms` }}>
                  <span className={`size-1.5 rounded-full ${c.tone}`} /> {c.state}
                </span>
              </span>
            </li>
          ))}
        </ul>
      </div>

      <div className="mt-5">
        <p className="font-display text-[14px] font-semibold">Findings</p>
        <ul className="mt-2 divide-y divide-border-soft">
          {FINDINGS.map((f) => (
            <li key={f.title} className="lp-rise flex gap-3 py-3" style={{ "--lp-rise": "6px", animationDelay: `${f.at}ms` }}>
              <Dot tone={f.tone} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <p className="text-[13px] font-medium">{f.title}</p>
                  <p className="text-[12px] text-fg-3">{f.meta}</p>
                </div>
                <p className="mt-0.5 text-[12px] text-fg-2">{f.note}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function InvestigatorView() {
  return (
    <div className="flex min-w-0 flex-col bg-surface-2/60 p-5">
      <div className="flex items-center justify-between gap-3">
        <p className="flex items-center gap-2 font-display text-[14px] font-semibold">
          {/* eslint-disable-next-line @next/next/no-img-element -- local brand SVG at a fixed size */}
          <img src="/brand/cupa-mark.svg" alt="" width={20} height={20} className="size-5" />
          AI Investigator
        </p>
        <span className="inline-flex h-7 items-center rounded-md border border-border bg-surface px-2.5 text-[12px] text-fg-2">PDF report</span>
      </div>

      <div className="mt-5 flex-1 space-y-4">
        <p className="lp-rise ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-brand px-3.5 py-2 text-[13px] text-on-brand" style={{ "--lp-rise": "6px", animationDelay: "1900ms" }}>
          Why is my Solana score High?
        </p>
        <div className="lp-rise rounded-2xl rounded-bl-md border border-border-soft bg-surface p-3.5 text-[13px] leading-relaxed text-fg" style={{ "--lp-rise": "6px", animationDelay: "2250ms" }}>
          <p>Most of the score comes from one confirmed finding: a token you hold has a permanent delegate, so another address can move your balance of it.</p>
          <p className="mt-2">Moving out of that token removes that part. One held token could not be checked, so the score does not include it.</p>
        </div>
      </div>

      <div className="mt-5 rounded-xl border border-border bg-surface px-3.5 py-3 text-[13px] text-fg-3">Ask about your wallets</div>
      <p className="mt-2 text-center text-[11px] text-fg-3">Answers come from your CUPA record. CUPA never signs for you.</p>
    </div>
  );
}

export function ProductShot() {
  return (
    <div
      id="product"
      className="lp-frame relative mx-auto mt-12 max-w-[1200px] scroll-mt-6 overflow-hidden rounded-[24px] px-3 pt-10 sm:mt-16 sm:rounded-[28px] sm:px-10 sm:pt-16 lg:px-20"
      style={{ background: "linear-gradient(160deg, #4148c8 0%, #5158dc 38%, #6c74ea 68%, #8fc9f4 100%)", animationDelay: "200ms" }}
    >
      {/* The logo's ring, large and faint, behind the window. */}
      {/* eslint-disable-next-line @next/next/no-img-element -- decorative brand mark */}
      <img src="/brand/cupa-mark.svg" alt="" aria-hidden="true" className="pointer-events-none absolute -left-40 -top-40 size-[560px] opacity-[0.10] brightness-0 invert" />

      <p className="sr-only">
        Example of the CUPA app: a wallet with a High risk score of 64, its checks and findings, and the AI Investigator explaining the score.
      </p>

      <div aria-hidden="true" className="relative rounded-t-[18px] border border-b-0 border-white/35 bg-white/15 p-2 pb-0 sm:p-3 sm:pb-0">
        <div className="overflow-hidden rounded-t-[12px] bg-surface text-left text-fg shadow-[0_30px_80px_-30px_rgba(43,49,144,0.55)]" style={{ "--text-primary": "var(--landing-ink)" }}>
          <div className="flex h-11 items-center justify-between gap-3 border-b border-border-soft px-4">
            <div className="flex items-center gap-2 text-[12px] text-fg-3">
              <span className="font-display text-[12px] font-semibold tracking-[0.08em] text-brand">CUPA</span>
              <span>/</span>
              <span className="text-fg-2">Wallet Intelligence</span>
            </div>
            <span className="text-[12px] text-fg-3">Example data</span>
          </div>
          <div className="grid md:grid-cols-[minmax(0,1fr)_340px] md:divide-x md:divide-border-soft lg:grid-cols-[minmax(0,1fr)_380px]">
            <SecurityView />
            <div className="hidden md:flex">
              <InvestigatorView />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
