import { ContactLine, LegalPage, List } from "@/components/legal/legal-page";

export const metadata = {
  title: "Privacy Policy · CUPA",
  description: "What CUPA collects, why, who handles it, and the choices you have.",
};

const sections = [
  {
    id: "scope",
    title: "Who we are and what this covers",
    body: (
      <>
        <p>
          CUPA is a security and intelligence service for digital assets. It helps you inspect wallets, tokens and contracts and understand risk. This policy explains what personal information CUPA collects when you use the website and its API at usecupa.vercel.app, how it is used, and the choices you have.
        </p>
        <p>CUPA is the controller of the information described here.</p>
      </>
    ),
  },
  {
    id: "collect",
    title: "Information we collect",
    body: (
      <>
        <p>We collect only what the service needs.</p>
        <List
          items={[
            "Account details: your name and email address. If you sign up with a password, we store a one-way hash of it. We never store or see the password itself.",
            "Google sign-in: if you sign in with Google or link Google to your account, we receive your Google account identifier, your email address, whether Google has verified it, and your name. We do not receive access to your Gmail, Drive, contacts or any other Google data.",
            "Wallets: the public wallet addresses you add, the networks you choose, an optional label, and whether an address is watch-only or connected.",
            "Session and security data: a session record with its creation, expiry and last-used times, one-time links for email verification and password reset, and counters that limit repeated sign-in attempts. The counters are keyed by a hash of your IP address or email address, not the address itself.",
            "Technical logs: our servers and hosting providers record request metadata such as time, route, status and IP address, to run and protect the service. We remove passwords, tokens, cookies and secrets from our own logs.",
          ]}
        />
      </>
    ),
  },
  {
    id: "never",
    title: "What we never collect",
    body: (
      <>
        <p>CUPA never asks for, receives or stores your seed phrase, recovery phrase or private keys. If anyone asks you for them in CUPA&rsquo;s name, do not share them.</p>
        <p>CUPA does not sign, submit or execute transactions for you. Any transaction is approved and signed in your own wallet.</p>
      </>
    ),
  },
  {
    id: "use",
    title: "How we use information",
    body: (
      <List
        items={[
          "To create and secure your account, and to verify your email address.",
          "To let you add wallets and to show you information about them.",
          "To send account emails such as verification and password reset links, when email delivery is available.",
          "To detect abuse, limit repeated attempts and keep the service reliable.",
          "To meet legal obligations and to respond to requests you make.",
        ]}
      />
    ),
  },
  {
    id: "cookies",
    title: "Cookies and local storage",
    body: (
      <>
        <p>CUPA uses only the cookies it needs to work:</p>
        <List
          items={[
            "A session cookie that keeps you signed in. It is HttpOnly, so scripts on the page cannot read it, and it is marked Secure in production.",
            "A short-lived cookie used only while you sign in with Google. It expires within minutes.",
          ]}
        />
        <p>We do not use advertising or analytics cookies. We do not store passwords or session tokens in your browser&rsquo;s local storage.</p>
      </>
    ),
  },
  {
    id: "providers",
    title: "Who handles your information",
    body: (
      <>
        <p>We do not sell your information. We share it only with providers that help us run CUPA:</p>
        <List
          items={[
            "Hosting: Vercel serves the website and API.",
            "Database: a managed PostgreSQL provider stores account and wallet records.",
            "Google: handles sign-in if you choose it. Google's own privacy policy applies to your Google account.",
            "Blockchain data providers: to show wallet information, CUPA sends public wallet addresses and network identifiers to data providers. Blockchain data is public by design.",
            "Email delivery: when an email provider is in use, it receives your email address and the message we send.",
          ]}
        />
        <p>We may also disclose information when the law requires it or to protect the security of CUPA and its users.</p>
        <p>CUPA&rsquo;s use of information received from Google APIs follows the Google API Services User Data Policy, including its Limited Use requirements.</p>
      </>
    ),
  },
  {
    id: "retention",
    title: "How long we keep it",
    body: (
      <>
        <p>We keep your account and wallet records while your account exists. Some data is short-lived by design:</p>
        <List
          items={[
            "Sessions expire after 7 days unless a shorter period is set, and end when you sign out or reset your password.",
            "Email verification links expire after 24 hours, and password reset links after 30 minutes. Each works once.",
          ]}
        />
        <p>We are still defining fixed retention periods for the remaining data and will state them here when they are set. You can ask us to delete your data at any time (see Your choices).</p>
      </>
    ),
  },
  {
    id: "security",
    title: "How we protect it",
    body: (
      <List
        items={[
          "Passwords are hashed with Argon2id. Session, verification and reset tokens are stored only as hashes.",
          "Connections use HTTPS. Requests that change data are protected against cross-site request forgery.",
          "Sign-in and account endpoints are rate-limited.",
          "Each user can reach only their own wallets and records.",
        ]}
      />
    ),
  },
  {
    id: "choices",
    title: "Your choices and rights",
    body: (
      <>
        <p>You can sign out at any time, and you can link or unlink Google from Settings. Depending on where you live, you may also have the right to access, correct, export or delete your information, to object to or restrict some uses, and to complain to your local data protection authority.</p>
        <p>To use any of these rights, contact us. We may need to confirm that the request comes from the account owner.</p>
      </>
    ),
  },
  {
    id: "children",
    title: "Children",
    body: <p>CUPA is not intended for anyone under 18. We do not knowingly collect information from children. If you believe a child has given us information, contact us and we will delete it.</p>,
  },
  {
    id: "changes",
    title: "Changes to this policy",
    body: <p>We may update this policy as CUPA changes. The date at the top shows the latest version. If a change is material, we will tell you in the service or by email.</p>,
  },
  {
    id: "contact",
    title: "Contact",
    body: (
      <>
        <p>Questions about this policy or requests about your information:</p>
        <ContactLine />
      </>
    ),
  },
];

export default function Page() {
  return (
    <LegalPage
      title="Privacy Policy"
      intro="CUPA is built to help you protect your assets, so we collect as little as we can. This page lists exactly what we collect and why."
      sections={sections}
    />
  );
}
