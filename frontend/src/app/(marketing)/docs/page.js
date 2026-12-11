import Link from "next/link";
import { PageIntro, SideIndex } from "@/components/landing/page-shell";
import { SUPPORTED_NETWORKS } from "@/lib/networks";

export const metadata = {
  title: "Docs · CUPA",
  description: "How to use CUPA: adding wallets, the risk score, findings, approvals, transaction checks, the AI Investigator and alerts.",
};

const SECTIONS = [
  { id: "getting-started", label: "Getting started" },
  { id: "adding-wallets", label: "Adding wallets" },
  { id: "networks", label: "Networks" },
  { id: "risk-score", label: "Risk score" },
  { id: "findings", label: "Findings and checks" },
  { id: "approvals", label: "Approvals and revoking" },
  { id: "transactions", label: "Checking a transaction" },
  { id: "investigator", label: "AI Investigator" },
  { id: "alerts", label: "Alerts" },
  { id: "keys-and-data", label: "Your keys and data" },
];

// PRD section 8.1. The ranges are provisional until calibrated.
const BANDS = [
  { name: "Critical", range: "80 to 100", meaning: "Severe indicators that need attention now", tone: "bg-danger" },
  { name: "High", range: "60 to 79", meaning: "Significant risk indicators", tone: "bg-danger" },
  { name: "Medium", range: "35 to 59", meaning: "Concerns to review", tone: "bg-warning" },
  { name: "Low", range: "1 to 34", meaning: "Limited risk indicators", tone: "bg-info" },
  { name: "Informational", range: "0", meaning: "Completed checks found no risk indicators", tone: "bg-unavailable" },
];

// PRD section 8.3. Every item shown belongs to exactly one class.
const CLASSES = [
  { name: "Confirmed finding", shows: "The evidence, severity, confidence, source and time it was found." },
  { name: "Potential risk", shows: "The indirect evidence, why it is not confirmed, the source and the time." },
  { name: "Unavailable check", shows: "Which check could not run, why, and what that means for the result. It never counts as safe." },
];

function Section({ id, title, children }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-8 border-b border-[var(--landing-line)] pb-12 pt-2 last:border-b-0">
      <h2 id={`${id}-title`} className="text-[24px] font-semibold tracking-tight text-[var(--landing-ink)]">
        {title}
      </h2>
      <div className="mt-4 space-y-4 text-[15px] leading-relaxed text-[var(--landing-slate)]">{children}</div>
    </section>
  );
}

const linkClass = "font-medium text-brand-strong underline decoration-[var(--landing-line)] underline-offset-4 transition-colors hover:decoration-brand";

export default function DocsPage() {
  return (
    <>
      <PageIntro title="Docs">How to use CUPA, what its results mean and where its checks stop.</PageIntro>

      <div className="mx-auto grid max-w-[1200px] gap-10 px-4 py-14 sm:px-6 sm:py-20 lg:grid-cols-[220px_minmax(0,760px)] lg:gap-16">
        <SideIndex label="Docs" items={SECTIONS} />

        <div className="space-y-12">
          <Section id="getting-started" title="Getting started">
            <ol className="list-decimal space-y-2 pl-5 marker:text-brand">
              <li>Create an account with your email, or continue with Google.</li>
              <li>If you signed up with email, open the link CUPA sends you to verify it.</li>
              <li>Open Wallet Intelligence and add your first wallet.</li>
            </ol>
          </Section>

          <Section id="adding-wallets" title="Adding wallets">
            <p>
              <strong className="font-medium text-[var(--landing-ink)]">Connect</strong> a wallet you control with your browser wallet or WalletConnect. You sign a short message to prove the address is yours. It is not a transaction and moves nothing.
            </p>
            <p>
              <strong className="font-medium text-[var(--landing-ink)]">Watch</strong> any public address by pasting it. CUPA can read and monitor a watched address, but revoking an approval needs a wallet you connect and control.
            </p>
            <p>You can rename or remove a wallet from its page at any time.</p>
          </Section>

          <Section id="networks" title="Networks">
            <p>You can add wallets on these networks:</p>
            <ul className="grid gap-2 sm:grid-cols-2">
              {SUPPORTED_NETWORKS.map((n) => (
                <li key={n.id} className="rounded-lg border border-[var(--landing-line)] px-3 py-2 text-[var(--landing-ink)]">
                  {n.name} <span className="text-[13px] text-[var(--landing-slate)]">· {n.ecosystem === "evm" ? "EVM" : "Solana"}</span>
                </li>
              ))}
            </ul>
          </Section>

          <Section id="risk-score" title="Risk score">
            <p>Each wallet gets a score from 0 to 100 on each network. A higher score means more assessed risk. The score comes from CUPA&apos;s deterministic checks, never from the AI.</p>
            <div className="overflow-hidden rounded-xl border border-[var(--landing-line)]">
              <table className="w-full text-left text-[14px]">
                <thead className="bg-[#f6f7ff] text-[13px] text-[var(--landing-ink)]">
                  <tr>
                    <th scope="col" className="px-4 py-2.5 font-medium">Band</th>
                    <th scope="col" className="px-4 py-2.5 font-medium">Score</th>
                    <th scope="col" className="hidden px-4 py-2.5 font-medium sm:table-cell">Meaning</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--landing-line)]">
                  {BANDS.map((b) => (
                    <tr key={b.name}>
                      <td className="px-4 py-2.5 text-[var(--landing-ink)]">
                        <span className="flex items-center gap-2">
                          <span className={`size-2 rounded-full ${b.tone}`} />
                          {b.name}
                        </span>
                      </td>
                      <td className="num px-4 py-2.5">{b.range}</td>
                      <td className="hidden px-4 py-2.5 sm:table-cell">{b.meaning}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p>Every score shows its scoring version and when it was assessed. The ranges are provisional and may change once they are calibrated.</p>
            <p>A score of 0 means the checks that completed found nothing. It is not a promise of safety, so the checks that could not run are shown beside it.</p>
          </Section>

          <Section id="findings" title="Findings and checks">
            <p>Everything CUPA shows you is one of three kinds:</p>
            <dl className="space-y-3">
              {CLASSES.map((c) => (
                <div key={c.name} className="rounded-xl border border-[var(--landing-line)] p-4">
                  <dt className="font-medium text-[var(--landing-ink)]">{c.name}</dt>
                  <dd className="mt-1 text-[14px]">{c.shows}</dd>
                </div>
              ))}
            </dl>
            <p>A wallet&apos;s checks cover address reputation, token approvals and the tokens it holds, plus token delegates and mint authorities on Solana. When some checks run and others do not, the wallet shows as partly checked. If a wallet holds many tokens, some may wait for a later run, and CUPA says how many.</p>
          </Section>

          <Section id="approvals" title="Approvals and revoking">
            <p>Approval Guardian lists the ERC-20 approvals and Solana token account delegates your wallets have granted, read on-chain. Each shows the token, who can spend it and how much, including unlimited approvals.</p>
            <p>To revoke one, CUPA prepares the transaction and shows what it will do. You approve and sign it in your own wallet. Afterwards CUPA reads the chain to check the result and records it in Wallet Guardian.</p>
          </Section>

          <Section id="transactions" title="Checking a transaction">
            <p>In Safe Trade Engine, paste an EVM call (the contract, data and value) or a Solana transaction as the site passes it to your wallet. CUPA decodes it and checks the contracts and tokens involved.</p>
            <p>Where a provider can simulate on that network, add your wallet address to see the expected asset changes. When a simulation cannot run, CUPA says why. A report is not a guarantee, and CUPA never signs or sends the transaction.</p>
          </Section>

          <Section id="investigator" title="AI Investigator">
            <p>Ask about your wallets in plain words, such as why a score is High or which approvals to review. The Investigator reads your CUPA record, meaning your wallets, checks and findings, and answers from it.</p>
            <p>It explains the evidence. It does not set the score and cannot sign anything. You can download an investigation as a PDF report.</p>
          </Section>

          <Section id="alerts" title="Alerts">
            <p>CUPA keeps checking your wallets in the background. When a finding opens, gets worse or is resolved, you get an alert in the app.</p>
            <p>Email and Telegram alerts stay off until you turn them on in Notifications. Each channel has its own minimum severity.</p>
          </Section>

          <Section id="keys-and-data" title="Your keys and data">
            <p>CUPA never asks for, receives or stores your seed phrase, recovery phrase or private keys. If anyone asks for them in CUPA&apos;s name, do not share them.</p>
            <p>CUPA does not sign, submit or execute transactions. Every transaction is approved and signed in your own wallet.</p>
            <p>
              Read the{" "}
              <Link href="/privacy" className={linkClass}>
                Privacy policy
              </Link>{" "}
              for what CUPA collects and who it shares it with.
            </p>
          </Section>
        </div>
      </div>
    </>
  );
}
