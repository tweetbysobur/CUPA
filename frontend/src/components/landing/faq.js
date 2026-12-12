import Link from "next/link";
import { Icon } from "@/components/ui/icon";
import { SUPPORTED_NETWORKS } from "@/lib/networks";

const link = "font-medium text-brand-strong underline decoration-[var(--landing-line)] underline-offset-4 transition-colors hover:decoration-brand";
const networkNames = SUPPORTED_NETWORKS.map((n) => n.name);

// Questions a first-time visitor asks, answered from how CUPA works today. Nothing about prices or plans.
const QUESTIONS = [
  {
    q: "What is CUPA?",
    a: <p>A security and intelligence service for crypto wallets. It shows what a wallet holds, what it has approved and what risk CUPA&apos;s checks found, and explains the evidence in plain words.</p>,
  },
  {
    q: "Do I need an account?",
    a: <p>Not to scan an address. The quick scan above checks one wallet, token, contract or transaction on one network and saves nothing. An account adds every network, the risk score, background alerts and the AI Investigator for the addresses you add.</p>,
  },
  {
    q: "What is the difference between connecting and watching a wallet?",
    a: <p>Connecting is for a wallet you control and lets you act on it, such as revoking an approval. Watching works for any public address, which CUPA can read and monitor but not act on.</p>,
  },
  {
    q: "Which networks does CUPA support?",
    a: (
      <p>
        {networkNames.slice(0, -1).join(", ")} and {networkNames.at(-1)}.
      </p>
    ),
  },
  {
    q: "How is the risk score worked out?",
    a: (
      <p>
        CUPA&apos;s deterministic checks set a score from 0 to 100 for each network. The AI never sets it. The bands are provisional until calibrated, and each score shows its scoring version.{" "}
        <Link href="/docs/risk-score" className={link}>
          Risk score in Docs
        </Link>
      </p>
    ),
  },
  {
    q: "Does a score of 0 mean my wallet is safe?",
    a: <p>No. It means the checks that completed found no risk indicators. Any check that could not run is listed beside the score.</p>,
  },
  {
    q: "Can I check a token or a transaction before I use it?",
    a: <p>Yes. Look up a token or contract by its address and network in Token and Contract Intelligence, or paste a transaction into Safe Trade Engine before you sign it in your wallet.</p>,
  },
  {
    q: "Where does the AI Investigator get its answers?",
    a: <p>From your CUPA record: your wallets, their checks and findings. You can download an investigation as a PDF report.</p>,
  },
  {
    q: "How do alerts reach me?",
    a: <p>In the app, whenever a finding opens, gets worse or is resolved on an address you added. Telegram alerts stay off until you turn them on in Notifications. Email alerts are coming soon. Once linked, the CUPA bot on Telegram can also show your wallets, portfolio, findings and approvals, run checks, watch a new address and answer Investigator questions.</p>,
  },
  {
    q: "What if my wallet holds a lot of tokens?",
    a: <p>CUPA checks a set number of tokens per run. The rest wait for a later run, and the wallet says how many were not checked yet.</p>,
  },
  {
    q: "How do I sign up?",
    a: <p>With Google, a Solana wallet or an EVM wallet. A wallet signs one message to prove it is yours. It sends nothing and costs no fee. Each way opens its own account, and you can link a wallet to a Google account later in Settings.</p>,
  },
  {
    q: "Can I remove a wallet or my data?",
    a: (
      <p>
        You can remove a wallet from its page at any time. The{" "}
        <Link href="/privacy" className={link}>
          Privacy policy
        </Link>{" "}
        explains your other choices, including asking for your data to be deleted.
      </p>
    ),
  },
];

export function Faq() {
  return (
    <section id="faq" aria-labelledby="faq-title" className="landing-band scroll-mt-6 border-t border-[var(--landing-line)] px-4 py-20 sm:px-6 sm:py-28">
      <div className="mx-auto grid max-w-[1200px] gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] lg:gap-16">
        <div>
          <h2 id="faq-title" className="font-display text-[32px] font-semibold leading-[1.1] tracking-[-0.03em] text-[var(--landing-ink)] sm:text-[44px]">
            Questions, answered
          </h2>
          <p className="mt-4 max-w-[380px] text-[16px] leading-relaxed text-[var(--landing-slate)] sm:text-[17px]">Anything else is covered step by step in the docs.</p>
          <Link href="/docs" className="mt-6 inline-flex h-11 w-fit items-center gap-1.5 rounded-md border border-[var(--landing-line)] bg-surface px-5 text-[15px] font-medium text-brand-strong transition-colors hover:bg-brand-soft">
            Read the docs <Icon name="chevron" className="size-4" />
          </Link>
        </div>

        <div className="divide-y divide-[var(--landing-line)] rounded-2xl border border-[var(--landing-line)] bg-surface">
          {QUESTIONS.map(({ q, a }) => (
            <details key={q} className="group px-5 sm:px-6">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 text-[16px] font-medium text-[var(--landing-ink)] transition-colors hover:text-brand [&::-webkit-details-marker]:hidden">
                {q}
                <Icon name="plus" className="size-5 shrink-0 text-brand transition-transform duration-200 group-open:rotate-45 motion-reduce:transition-none" />
              </summary>
              <div className="pb-5 text-[15px] leading-relaxed text-[var(--landing-slate)]">{a}</div>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
