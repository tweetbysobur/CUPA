# CUPA

CUPA checks a crypto wallet or token for danger before you lose money. It is built Solana first, and it also covers Ethereum, Base, Arbitrum One, BNB Smart Chain and Polygon PoS.

CUPA never holds keys. It never signs or sends anything. You approve and sign every protective action in your own wallet.

Live app: https://usecupa.vercel.app

## Try it in 5 minutes (for judges)

You do not need to install anything.

1. Free scan, no account. Open the live app and paste an address in the scan box on the home page. Try the USDC token on Solana: `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`. CUPA reads the mint on-chain and adds the GoPlus report. You see a plain verdict and the evidence behind it. Nothing is saved. Scans are limited to 10 an hour per visitor.
2. Sign in. Use Google, a Solana wallet (Phantom, Solflare, Backpack) or an EVM wallet. A wallet signs one message and never a transaction. Email and password sign-in is switched off.
   A short product tour opens on your first visit. Replay it any time with Take the tour in the sidebar.
3. Add a wallet watch-only. Go to Wallets and paste any public address. CUPA reads balances, prices and activity. It never asks for a seed phrase or a private key.
4. Look at the results. Overview shows value and open findings. Portfolio shows holdings and concentration. Threat Centre lists findings worst first, each with its evidence, source and time.
5. Look up a token. Open Tokens and contracts and paste a Solana mint. You get security data, on-chain reads, price and market cap.
6. Ask the Investigator. Open AI Security Investigator and ask, for example, "What is the market cap of USDC on Solana?" or "Why is my Solana score High?". It runs read-only checks and writes a report with its evidence. You can download it as a PDF.
7. Check a transaction. Open Safe Trade and paste a transaction before you sign it. CUPA decodes it, checks the addresses and shows a simulation result.
8. Revoke a risky approval. Open Approval Guardian. For an active approval or delegate, Revoke prepares the transaction. You sign it in your own wallet, and CUPA then verifies the result on-chain. This step needs a connected wallet with a real approval, so it can only be tried on your own wallet.

Real data only. If a provider has no data, CUPA says so and shows no number. Missing data is never shown as safe.

## Where the data comes from

CoinGecko is the primary data source. Alchemy and GoPlus fill the gaps. Solana is the first network everywhere.

- CoinGecko (primary): balances, token prices, market cap and rank, activity and DEX trades, on all seven networks (on Monad, balances and prices only).
- Alchemy (secondary): Solana token accounts, delegates, mint authorities, transaction lookup and simulation. EVM allowances and simulation.
- GoPlus (secondary): token security signals on Solana and EVM, plus EVM approvals and address reputation.

A language model writes the Investigator report. It does not decide what counts as a finding. The deterministic checks do.

## What it does

- Wallet intelligence. Add wallets watch-only. See balances, transfers and trades on Solana, Ethereum, Base, Arbitrum One, BNB Smart Chain and Polygon PoS. Solana comes first everywhere in the app.
- Free scan. Paste any Solana or EVM address on the home page, no account needed. Solana shows token delegates and risky tokens read on-chain. EVM shows GoPlus risk flags and approvals. Limited to 10 scans an hour per visitor and 300 an hour in total. Nothing is saved.
- Portfolio intelligence. Combined and per-wallet holdings, concentration, and daily balance history.
- Token and contract intelligence. Security data, on-chain reads and market data for EVM and Solana tokens.
- Threat detection. Address reputation, token approvals, held-token risk, Solana delegates and mint authorities. Every finding shows its evidence, source and time.
- Threat Centre. Open and resolved findings across all your wallets, worst first.
- Continuous monitoring. A background worker polls your wallets and records new activity.
- Notifications. In the app and on Telegram. Email alerts are coming soon: they wait for an email provider.
- Live activity alerts. With monitoring on, each send, receive, swap and approval of a wallet becomes an alert in Notifications and Telegram. The token received or bought and, on EVM, the other address are checked with GoPlus; a high result marks the alert as risky.
- Telegram bot. Link a chat in Settings, then use /scan, /wallets, /portfolio, /findings, /approvals, /check, /add, /monitor, /alerts, /alerts_on, /alerts_off, /ask, /answer, /report and /help. Replies lead with the verdict in bold.
- AI Security Investigator. Ask a question in plain language. A language model plans the checks, calls read-only tools and writes an evidence report. It never replaces the deterministic checks.
- Approval Guardian. Prepare an approve(0) revoke for an EVM token approval or an SPL Revoke on Solana. You sign it.
- Safe Trade. Decode a transaction before you sign. See address and token checks and a simulation result next to the evidence.
- Clear results. Wallet Security, Safe Trade and Token lookup open with a plain verdict, what it means, the counts and the next step.
- Accounts. Sign up and sign in with Google, a Solana wallet or an EVM wallet. A wallet signs one message, never a transaction. One identity opens one account, and a wallet can be linked to a Google account later in Settings. Email and password sign-in is switched off.

## Principles

1. Findings rest on evidence you can inspect.
2. Missing data is never shown as proof of safety.
3. A language model explains and orchestrates. It does not decide what is a finding.
4. The product never shows data it cannot back. Unfinished features are marked unavailable.
5. You keep control of every transaction.

## How it is built

- Frontend: Next.js and JavaScript, in `frontend/`.
- API: Node.js and Express, in `backend/`.
- Worker: the same backend codebase, started from `backend/src/worker.js`. It runs scheduled and queued jobs.
- Database: PostgreSQL with Prisma. Separate database roles for the API, the worker, migrations and retention.
- Hosting: Vercel for the app, API and worker. Neon for PostgreSQL.
- Wallets: the Wallet Standard for Solana (Phantom, Solflare, Backpack), injected EVM wallets, and Reown AppKit for WalletConnect. The same wallets sign in to CUPA by signing a message.

Details: `ARCHITECTURE.md`.

## Repository map

- `PRD.md`: product requirements and the source of truth for scope.
- `ARCHITECTURE.md`: components and data flow.
- `SECURITY_MODEL.md`: threat model and controls.
- `AGENT_SPECIFICATION.md`: Investigator rules and tools.
- `API_INTEGRATION.md` and `EXTERNAL_DEPENDENCIES.md`: providers and what each one needs.
- `DATABASE_SCHEMA.md`: tables, roles and grants.
- `DEPLOYMENT.md`: release order, environment variables and runbooks.
- `RELEASE_READINESS.md`: verification record and release checklists.
- `ROADMAP.md`: status of every capability and what is still open.
- `D23_SCORING_AUDIT.md`: audit of the risk scoring.
- `AGENTS.md`: rules for contributors and coding agents.

## Run it locally

You need Node.js 22 and PostgreSQL 16.

Backend:

    cd backend
    npm install
    cp .env.example .env
    npm run migrate:deploy
    npm run dev
    npm run worker

Frontend:

    cd frontend
    npm install
    npm run dev

Fill `backend/.env` from `.env.example`. Provider keys are optional locally. A missing key marks that check unavailable.

## Tests

    cd backend && npm test
    cd backend && npm run test:db
    cd frontend && npm test
    cd frontend && npm run lint
    cd frontend && npm run build

Database tests need a separate local database. See `backend/README.md`.

## Status

Released to production on 10 December 2026 and updated on 11 and 12 December. Production runs 18 database migrations. The full capability list and open items are in `ROADMAP.md`.

Live since the release:
- Solana first across the app, the free scan, and the Telegram bot commands.
- Google and wallet sign-in. Email and password sign-in is hidden, and its code is kept.
- Page not found and error pages, and a sign-in prompt on app pages for signed-out visitors.
- Clear check results, and redesigned Notifications, Settings and Account activity pages.

Open items:
- The Investigator is configured on the worker and waits for its first production run.
- WalletConnect needs the production domain on the Reown allow-list and a test with a real mobile wallet.
- On a phone, a Solana wallet works inside the wallet app's own browser. Watch-only works everywhere.
- The Slither contract analysis image needs deployment.
- EVM asset-change simulation needs a provider decision.
- Email alerts and email sign-in need an email provider and a verified sending domain.

## Security

Report a vulnerability privately to the repository owner. Do not open a public issue for it. Never commit keys, tokens or connection strings.

## Keeping this file current

Update this README in the same change that alters a capability, a command or the release status. `ROADMAP.md` holds the detailed status. This file carries the summary.
