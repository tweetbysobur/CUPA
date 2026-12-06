import { ContactLine, LegalPage, List } from "@/components/legal/legal-page";

export const metadata = {
  title: "Terms of Service · CUPA",
  description: "The terms for using CUPA.",
};

const sections = [
  {
    id: "agreement",
    title: "Agreement",
    body: (
      <p>
        These terms govern your use of CUPA at usecupa.vercel.app, including its website and API. By creating an account or using the service you agree to them. If you do not agree, do not use CUPA. Our Privacy Policy explains how we handle your information.
      </p>
    ),
  },
  {
    id: "service",
    title: "What CUPA does",
    body: (
      <>
        <p>CUPA provides security and intelligence information about wallets, tokens, contracts and transactions, and lets you watch public wallet addresses.</p>
        <p>CUPA does not hold your funds, does not sign or submit transactions, and does not trade for you. Every transaction is reviewed and signed by you in your own wallet.</p>
        <p>Some features are not available yet. Features marked as unavailable or &ldquo;Soon&rdquo; are not part of the service.</p>
      </>
    ),
  },
  {
    id: "information",
    title: "Information, not advice",
    body: (
      <>
        <p>CUPA&rsquo;s results are informational. They are not financial, investment, legal or tax advice, and they are not a guarantee that a wallet, token, contract or transaction is safe.</p>
        <p>A check can be incomplete or unavailable, for example when a data provider is down. When CUPA cannot complete a check, it says so. A missing finding does not mean something is safe. You are responsible for your own decisions.</p>
      </>
    ),
  },
  {
    id: "account",
    title: "Your account",
    body: (
      <List
        items={[
          "You must be at least 18 and able to enter a binding agreement.",
          "Give accurate information and keep your sign-in details secure. You are responsible for activity under your account.",
          "A verified email address is required to add or monitor wallets.",
          "Tell us promptly if you think someone else has accessed your account.",
        ]}
      />
    ),
  },
  {
    id: "keys",
    title: "Seed phrases and private keys",
    body: <p>Never share your seed phrase or private keys with CUPA or with anyone claiming to act for CUPA. CUPA will never ask for them. If you receive such a request, treat it as a scam.</p>,
  },
  {
    id: "use",
    title: "Acceptable use",
    body: (
      <>
        <p>You agree not to:</p>
        <List
          items={[
            "Break the law or use CUPA to harm others.",
            "Attempt to access accounts, wallets or data that are not yours.",
            "Probe, overload or disrupt the service, or bypass its rate limits or security controls.",
            "Scrape or resell CUPA's output at scale without our written permission.",
            "Use CUPA to plan or carry out fraud, theft or sanctions evasion.",
          ]}
        />
      </>
    ),
  },
  {
    id: "third-party",
    title: "Third-party services and data",
    body: <p>CUPA relies on third-party providers for sign-in, hosting and blockchain data. We do not control them. Their data can be delayed, incomplete or wrong, and their services can fail. CUPA shows the freshness and source of data where it can.</p>,
  },
  {
    id: "availability",
    title: "Availability and changes",
    body: <p>We work to keep CUPA available, but we do not promise uninterrupted service. We may change, suspend or remove features. We may update these terms. The date at the top shows the latest version, and continued use after a change means you accept it.</p>,
  },
  {
    id: "termination",
    title: "Suspension and termination",
    body: <p>You can stop using CUPA at any time and ask us to delete your account. We may suspend or close an account that breaks these terms or puts the service or other users at risk.</p>,
  },
  {
    id: "disclaimer",
    title: "Disclaimers",
    body: <p>CUPA is provided as is and as available, without warranties of any kind, to the fullest extent the law allows. This includes warranties of accuracy, completeness, fitness for a particular purpose and non-infringement.</p>,
  },
  {
    id: "liability",
    title: "Limitation of liability",
    body: <p>To the fullest extent the law allows, CUPA and its operators are not liable for indirect, incidental or consequential losses, or for loss of funds, profits or data arising from your use of CUPA or your reliance on its results. Nothing in these terms limits liability that cannot be limited by law.</p>,
  },
  {
    id: "contact",
    title: "Contact",
    body: (
      <>
        <p>Questions about these terms:</p>
        <ContactLine />
      </>
    ),
  },
];

export default function Page() {
  return (
    <LegalPage
      title="Terms of Service"
      intro="These terms explain what CUPA is, what it is not, and what we expect from you."
      sections={sections}
    />
  );
}
