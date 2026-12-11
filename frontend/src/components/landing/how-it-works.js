import { Icon } from "@/components/ui/icon";

// Four steps from adding a wallet to acting on what CUPA found. A rail joins them on wide screens.
const STEPS = [
  {
    icon: "wallet",
    title: "Add a wallet",
    text: "Connect a wallet you control, or paste a public address to watch. Connecting asks you to sign a short message, never a transaction.",
  },
  {
    icon: "refresh",
    title: "CUPA runs its checks",
    text: "Token delegates and mint authorities on Solana, address reputation and token approvals on EVM, and the tokens you hold. A check that cannot run is shown as unavailable, never as safe.",
  },
  {
    icon: "threat",
    title: "Read your score",
    text: "A risk score from 0 to 100 for each network, with every finding marked confirmed or potential and the evidence behind it.",
  },
  {
    icon: "investigator",
    title: "Ask and act",
    text: "Ask the AI Investigator why, download a PDF report, and revoke a risky approval by signing in your own wallet.",
  },
];

export function HowItWorks() {
  return (
    <section id="how-it-works" aria-labelledby="how-title" className="scroll-mt-6 px-4 py-20 sm:px-6 sm:py-28">
      <div className="mx-auto max-w-[1200px]">
        <div className="max-w-[620px]">
          <h2 id="how-title" className="font-display text-[32px] font-semibold leading-[1.1] tracking-[-0.03em] text-[var(--landing-ink)] sm:text-[44px]">
            How CUPA works
          </h2>
          <p className="mt-4 text-[16px] leading-relaxed text-[var(--landing-slate)] sm:text-[17px]">
            From an address to a clear answer. CUPA&apos;s checks produce the evidence, and the AI only explains it.
          </p>
        </div>

        <ol className="relative mt-12 grid gap-4 sm:grid-cols-2 lg:mt-16 lg:grid-cols-4 lg:gap-5">
          {/* The rail behind the step markers, on wide screens. */}
          <span aria-hidden="true" className="absolute left-0 right-0 top-[27px] hidden h-px bg-[var(--landing-line)] lg:block" />
          {STEPS.map((s, i) => (
            <li key={s.title} className="lp-reveal relative flex flex-col rounded-2xl border border-[var(--landing-line)] bg-surface p-6">
              <span className="relative flex size-[30px] items-center justify-center rounded-full border border-[var(--landing-line)] bg-surface text-brand">
                <Icon name={s.icon} className="size-4" />
              </span>
              <p className="mt-5 text-[13px] font-medium text-brand">Step {i + 1}</p>
              <h3 className="mt-1 text-[18px] font-semibold tracking-tight text-[var(--landing-ink)]">{s.title}</h3>
              <p className="mt-2 text-[14px] leading-relaxed text-[var(--landing-slate)]">{s.text}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
