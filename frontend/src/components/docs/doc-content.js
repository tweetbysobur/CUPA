import Link from "next/link";
import { SUPPORTED_NETWORKS } from "@/lib/networks";

// The body of each Docs page that is not a feature page. Feature pages are built from FEATURES, plus the
// extra detail in FEATURE_DETAILS below. Every line describes the app as it is today.

export const linkClass = "font-medium text-brand-strong underline decoration-[var(--landing-line)] underline-offset-4 transition-colors hover:decoration-brand";

export function H2({ children }) {
  return <h2 className="pt-4 text-[20px] font-semibold tracking-tight text-[var(--landing-ink)]">{children}</h2>;
}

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

function GettingStarted() {
  return (
    <>
      <ol className="list-decimal space-y-2 pl-5 marker:text-brand">
        <li>
          <Link href="/sign-up" className={linkClass}>
            Create an account
          </Link>{" "}
          with Google, a Solana wallet or an EVM wallet.
        </li>
        <li>Open Wallet Intelligence and add your first wallet.</li>
        <li>Read its risk score and findings, then review its approvals in Approval Guardian.</li>
      </ol>
      <p>
        Next, read{" "}
        <Link href="/docs/adding-wallets" className={linkClass}>
          Adding wallets
        </Link>{" "}
        to choose between connecting and watching.
      </p>
    </>
  );
}

function AddingWallets() {
  return (
    <>
      <H2>Connect a wallet you control</H2>
      <p>Use your browser wallet or WalletConnect. You sign a short message to prove the address is yours. It is not a transaction and moves nothing.</p>
      <H2>Watch a public address</H2>
      <p>Paste any public address. CUPA can read and monitor a watched address, but revoking an approval needs a wallet you connect and control.</p>
      <H2>Change or remove a wallet</H2>
      <p>You can rename or remove a wallet from its page at any time.</p>
    </>
  );
}

function Networks() {
  return (
    <>
      <p>You can add wallets on these networks:</p>
      <ul className="grid gap-2 sm:grid-cols-2">
        {SUPPORTED_NETWORKS.map((n) => (
          <li key={n.id} className="rounded-xl border border-[var(--landing-line)] bg-surface px-4 py-3 text-[var(--landing-ink)]">
            {n.name} <span className="text-[13px] text-[var(--landing-slate)]">· {n.ecosystem === "evm" ? "EVM" : "Solana"}</span>
          </li>
        ))}
      </ul>
      <p>Each wallet is scored on each network it is added on. Some checks, such as token delegates and mint authorities, only apply on Solana.</p>
      <p>When CUPA adds a new EVM network, a wallet that already watches every EVM network gets it the next time you open your wallets, in the app or on Telegram, with background monitoring set the same as its other networks. A wallet you narrowed to some networks stays as you left it.</p>
      <p>On Monad, CUPA reads balances, native MON transfers, address reputation and token approvals. Token transfers and DEX trades are not available there yet, so activity on Monad is always shown as incomplete.</p>
    </>
  );
}

function RiskScore() {
  return (
    <>
      <p>Each wallet gets a score from 0 to 100 on each network. A higher score means more assessed risk. The score comes from CUPA&apos;s deterministic checks, never from the AI.</p>
      <div className="overflow-hidden rounded-xl border border-[var(--landing-line)] bg-surface">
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
      <H2>A score of 0</H2>
      <p>A score of 0 means the checks that completed found nothing. It is not a promise of safety, so the checks that could not run are shown beside it.</p>
    </>
  );
}

function FindingsAndChecks() {
  return (
    <>
      <p>Everything CUPA shows you is one of three kinds:</p>
      <dl className="space-y-3">
        {CLASSES.map((c) => (
          <div key={c.name} className="rounded-xl border border-[var(--landing-line)] bg-surface p-4">
            <dt className="font-medium text-[var(--landing-ink)]">{c.name}</dt>
            <dd className="mt-1 text-[14px]">{c.shows}</dd>
          </div>
        ))}
      </dl>
      <H2>What a wallet&apos;s checks cover</H2>
      <p>On Solana, token delegates and mint authorities. On EVM networks, address reputation and token approvals. On both, the tokens it holds.</p>
      <H2>When only some checks run</H2>
      <p>The wallet shows as partly checked. If a wallet holds many tokens, some may wait for a later run, and CUPA says how many.</p>
    </>
  );
}

function AccountAndSignIn() {
  return (
    <>
      <H2>Signing up</H2>
      <p>Sign up with Google, a Solana wallet or an EVM wallet. With Google, CUPA receives your Google account identifier, email address and name. It gets no access to your Gmail, Drive or contacts.</p>
      <p>With a wallet, you sign one message that names CUPA and expires after 10 minutes. It sends no transaction and costs no fee. CUPA stores the wallet address and nothing else from the wallet.</p>
      <H2>One account per identity</H2>
      <p>A Google account or a wallet opens only one CUPA account. To use both, sign in with one and link the other in Settings. A sign-in wallet is separate from the wallets you watch, and an account opened with a wallet has no email, so its alerts go to Telegram and the in-app inbox.</p>
      <p>Email and password sign-in is off for now. If you made an account with a password, continue with Google using the same email to open it.</p>
      <H2>Sessions</H2>
      <p>A session lasts up to 7 days. It ends when you sign out. You can link or unlink Google and wallets in Settings, as long as one way to sign in stays.</p>
    </>
  );
}

function KeysAndData() {
  return (
    <>
      <H2>Your keys</H2>
      <p>CUPA never asks for, receives or stores your seed phrase, recovery phrase or private keys. If anyone asks for them in CUPA&apos;s name, do not share them.</p>
      <H2>Transactions</H2>
      <p>CUPA does not sign, submit or execute transactions. Every transaction is approved and signed in your own wallet.</p>
      <H2>Your data</H2>
      <p>CUPA does not sell your information and uses no advertising or analytics cookies. To show wallet information, it sends public wallet addresses and network names to blockchain data providers.</p>
      <p>
        Read the{" "}
        <Link href="/privacy" className={linkClass}>
          Privacy policy
        </Link>{" "}
        for everything CUPA collects, who handles it and your choices.
      </p>
    </>
  );
}

const PROVIDERS = [
  { name: "CoinGecko", use: "Balances, token holdings and USD prices on every network. Token transfers and DEX trades on every network except Monad. Also token market data in Token lookup." },
  { name: "Alchemy", use: "Native coin transfers on EVM networks, Solana RPC (SOL balance changes, token delegates and mint authority) and transaction simulation in Safe Trade." },
  { name: "GoPlus", use: "Address reputation, token security flags and EVM token approvals. Its flags are shown as external evidence, never as a CUPA finding on their own." },
  { name: "Sourcify", use: "Verified contract source code for contract analysis." },
  { name: "Neon", use: "The Postgres database that stores your account, wallets, findings and alerts." },
  { name: "Vercel", use: "Hosts the CUPA app, its API and the background worker that runs checks." },
  { name: "Google", use: "Sign-in with Google. CUPA gets your account identifier, email and name, and nothing from Gmail or Drive." },
  { name: "Reown (WalletConnect)", use: "Connects an EVM wallet on your phone or another device so you can sign in or sign a revoke there." },
  { name: "Telegram", use: "Delivers alerts and runs the CUPA bot in a chat you link." },
  { name: "A language model", use: "Writes the AI Investigator's answer from facts CUPA's own checks return. It is never the source of a fact or a score." },
];

function DataProviders() {
  return (
    <>
      <p>CUPA reads public blockchain data from outside providers and checks it with its own rules. Each one does a single job:</p>
      <dl className="space-y-3">
        {PROVIDERS.map((p) => (
          <div key={p.name} className="rounded-xl border border-[var(--landing-line)] bg-surface p-4">
            <dt className="font-medium text-[var(--landing-ink)]">{p.name}</dt>
            <dd className="mt-1 text-[14px]">{p.use}</dd>
          </div>
        ))}
      </dl>
      <H2>When a provider fails</H2>
      <p>The check it serves shows as unavailable, with the reason. An unavailable check is never counted as clean, and CUPA tries again on the next run or when you press Check now.</p>
      <H2>What providers receive</H2>
      <p>Public wallet addresses, token and contract addresses, and network names. Never your keys, and never your email, except Google at sign-in.</p>
    </>
  );
}

export const DOC_CONTENT = {
  "getting-started": GettingStarted,
  "adding-wallets": AddingWallets,
  networks: Networks,
  "risk-score": RiskScore,
  "findings-and-checks": FindingsAndChecks,
  "data-providers": DataProviders,
  "account-and-sign-in": AccountAndSignIn,
  "keys-and-data": KeysAndData,
};

// Extra detail for some feature pages, after the steps.
export const FEATURE_DETAILS = {
  "approval-guardian": (
    <>
      <H2>Revoking an approval</H2>
      <p>CUPA prepares the transaction and shows what it will do. You approve and sign it in your own wallet. Afterwards CUPA reads the chain to check the result and records it in Wallet Guardian.</p>
    </>
  ),
  "safe-trade-engine": (
    <>
      <H2>What to paste</H2>
      <p>For Solana, paste the transaction as the site passes it to your wallet. For an EVM network, paste the contract, data and value of the call.</p>
      <p>When a simulation cannot run, CUPA says why.</p>
    </>
  ),
  "ai-security-investigator": (
    <>
      <H2>Good questions to ask</H2>
      <ul className="list-disc space-y-2 pl-5 marker:text-brand">
        <li>Why is this wallet&apos;s score High?</li>
        <li>Which approvals should I review first?</li>
      </ul>
    </>
  ),
  notifications: (
    <>
      <H2>Choosing what reaches you</H2>
      <p>In Notifications, turn on Telegram and set the lowest severity it should send: press Link Telegram, open the CUPA bot and press Start, then turn Telegram alerts on. Email alerts are coming soon and are not sent yet.</p>
      <H2>Live wallet activity</H2>
      <p>Turn on monitoring for a wallet and CUPA looks about every 5 minutes. Each time the wallet receives, sends or swaps, or grants or removes an approval, you get an alert in Notifications and, when it is on, in Telegram.</p>
      <p>Each new transfer or swap gets a quick check: the token received or bought is checked with GoPlus for scam flags such as a honeypot, and on EVM networks the other address is checked for reports such as phishing. A high result marks the alert as risky. These are reports from GoPlus, which CUPA has not confirmed itself. When a check cannot run, the alert says so.</p>
      <p>The Wallet activity switch in Notifications turns off routine activity alerts. Risky transactions still alert you.</p>
      <p>An alert about one approval or token delegate has a Revoke in Approval Guardian button, in Telegram and in Notifications. It opens Approval Guardian on that wallet and that approval, read on-chain again. If it is already zero or no longer listed, the page says so. A watch-only wallet must be connected first. A risky transaction has a Check approvals button for the same wallet. The button only opens the page: you still press Revoke and approve the transaction in your own wallet.</p>
      <H2>Using the Telegram bot</H2>
      <p>Once your chat is linked, the CUPA bot reads your account the same way the app does. Send it a command:</p>
      <ul className="list-disc space-y-2 pl-5 marker:text-brand">
        <li>/wallets shows your saved wallets with the score on each network.</li>
        <li>/portfolio shows your total value and largest holdings, read live.</li>
        <li>/approvals and a wallet number lists its approvals or token delegates, with a Revoke button under each that opens it in Approval Guardian. You sign the revoke in your own wallet.</li>
        <li>/check and a wallet number runs its security checks now. /add and an address starts watching it on every network CUPA has for that address, with live monitoring on. Name a network, such as /add 0x… base, to watch it on that one only.</li>
        <li>/monitor and a wallet number turns live activity alerts on for it. Add off to stop them.</li>
        <li>/findings lists open findings, worst first.</li>
        <li>/alerts shows your latest alerts. /alerts_on and /alerts_off start and stop alerts in that chat.</li>
        <li>/ask and a question asks the AI Investigator. The answer arrives in the chat, /answer shows it again and /report sends it as a PDF.</li>
        <li>/scan and an address or transaction hash runs the quick scan. It works in any chat, linked or not, with the same limits as the scan on the home page.</li>
      </ul>
      <p>The bot only works in a private chat. It never asks for your seed phrase, private keys or password.</p>
    </>
  ),
};
