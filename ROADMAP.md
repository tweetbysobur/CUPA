# CUPA Roadmap and Completion Status

The one authoritative roadmap. It replaces phase lists scattered across the PRD, the README and implementation notes. The phase table below was written on 8 December 2026. Later changes are recorded in the dated sections at the end; the newest is section 8 (12 December 2026).

Status values:

- Verified: built, covered by automated tests, and checked against real provider or chain data.
- Built, not live-verified: built and tested with recorded or fake data only.
- Partial: some of the scope is built.
- Deferred or Missing: not built.

Code existing is never enough for Verified.

## 1. Phases

| # | Phase | Status | What exists | What is missing |
|---|---|---|---|---|
| 1 | User Access | Verified for Google and wallet sign-in | Google OpenID Connect, wallet sign-in with a Solana or EVM wallet (12 December), server sessions, CSRF, rate limits. Email and password (Argon2id) built and switched off in production. | No email provider (D-7), so email and password stays off. Wallet sign-in not yet tried by a real user with a real wallet. |
| 2 | Wallet Intelligence, Portfolio Intelligence, Token and Contract Intelligence | Verified locally with real providers (EVM and Solana) | Watch-only wallets on 5 EVM networks and Solana. Balances, valuation, token transfers, DEX trades (CoinGecko), native transfers (Alchemy), pagination. Solana token accounts and mint authorities read on-chain (S1). Portfolio Intelligence (9 December): combined and per-wallet valued holdings, breakdowns by network and wallet, concentration insights. Token and Contract Intelligence (9 December): lookup of any token or contract with GoPlus evidence plus an on-chain read (proxy, EIP-7702, Solana mint authorities), every row naming its source. | Balance history and changes (needs stored snapshots). Market price of a token that is not held. |
| 3 | Provider Integrations | Verified | CoinGecko, Alchemy (EVM and Solana RPC), GoPlus. Every failure is an unavailable result with a reason. | Simulation provider (D-11). Slither (D-6). Retry values per provider (V-7). |
| 4 | Continuous Monitoring | Verified | Polling worker, checkpoints, append-only events, honest statuses. Solana token account delegates monitored (S2). Off by default. | Push or webhook monitoring (D-18, D-22). Production worker hosting not confirmed. |
| 5 | Threat Detection | Verified | Deterministic checks: address reputation, approval spender risk, held token security (EVM). Solana: token account delegates and mint authorities as confirmed findings (S1). | Solana address reputation (no provider). Contract analysis (Slither). |
| 6 | Risk Assessment | Verified, under audit | Deterministic scoring `v1-provisional`, no assessment when nothing completed, unavailable checks shown. | Scoring thresholds are provisional. Audit done 9 December 2026. All 13 decisions approved as D-19 (D23_SCORING_AUDIT.md section K). Scoring v2-provisional implemented and tested locally, not activated in production. Not complete (calibration-owner labels and approval, coverage distribution, production activation open). Local gaps closed. D-23 stays alert relevance. |
| 7 | AI Security Investigator | In scope, built, not live-verified with a real model | See section 5, capability 6. | Model access needs your configuration. |
| 8 | Autonomous Response Engine (Approval Guardian, Wallet Guardian, Safe Trade) | Partial, not live-verified for sent transactions | User-approved protective actions only, never autonomous. EVM `approve(spender, 0)`: built, browser-tested with a test key signing the ownership message, verifier tested with recorded receipts, not sent on-chain. Solana SPL Revoke (S3): built, verification and UI tested, live transaction not sent. Safe Trade: EVM calldata and Solana legacy and v0 transactions decoded (S4), with on-chain lookup table resolution. | Simulation. Solana Revoke sent from a real wallet. Any automatic response (out of scope by the security model). |
| 9 | Threat Centre | Verified | Open and resolved findings across wallets, worst first, with target type (fixed 8 December). | None for this release. |
| 10 | Notifications | Partial | In-app notifications on finding open, escalate and resolve, with preferences. Telegram live since 11 December. | Email (D-7). No finding alert sent to Telegram yet, because no finding has opened. |
| 11 | Production Readiness | Partial | Migrations and grants scripted, role separation, runbook in DEPLOYMENT.md, rollback section. | See section 5. |

Solana work by phase:

| Step | Scope | Phase | Status |
|---|---|---|---|
| S1 | Token accounts, delegates, mint authorities, v1 transaction fix | 2, 5 | Verified on mainnet |
| S2 | Delegate monitoring | 4 | Verified on mainnet (baseline event recorded) |
| S3 | Ownership proof and SPL Revoke | 8 | Ownership proof verified in a browser with a Wallet Standard test wallet and a real key. Revoke built and tested, not sent on-chain. |
| S4 | Safe Trade decoder | 8 | Verified on 3 real mainnet transactions |
| S5 | Frontend, labels, Guardian, Safe Trade input | 2, 8, 9, 10 | Verified in browser suites |
| S6 | Corrections: target type, coverage text, post-revoke state read | 5, 8, 9 | Built and tested |
| S7 | End-to-end and security audit | 11 | Done, results in section 4 |

## 2. Decisions

Recorded in PRD.md section 18 (version 1.3) on 8 December 2026.

| ID | Decision | Limitation | Status |
|---|---|---|---|
| D-1 (Solana) | Approved: any Wallet Standard wallet with `solana:mainnet`, `solana:signMessage`, `solana:signAndSendTransaction`. | Phantom, Solflare and Backpack stay unverified until each is tested with its real extension. | Built, tested with a Wallet Standard test wallet only |
| D-2 | Approved: Alchemy for EVM and Solana RPC, CoinGecko for indexed wallet data, polling for monitoring. | Polling delay, no push monitoring. | Built, verified live |
| D-16 | Approved: SPL Token and Token-2022 delegate revocation only. | No issuer authority or permanent delegate changes. These stay findings with no action. | Built, not sent on-chain |
| D-4 | Reversed 9 December: AI Security Investigator in scope. FR-012 in the initial release. | Model provider is user-supplied configuration. | Built, mock model only |
| D-7 | Accepted: Google-only sign-in for release. | Password accounts cannot verify email in production. Must be disclosed upfront on sign-up. | Google live. Disclosure shown only after sign-up today. |

Approved 9 December: build Portfolio Intelligence and Token and Contract Intelligence before release. FR-005 and FR-006 stay Must. Balance history and market data for unheld tokens are built and in the initial release scope (RELEASE_READINESS.md sections 13 and 14). D-10 is decided for balance snapshots only (90 days). Still open: D-6, D-11, D-23, D-10 for other data classes, and whether to store partial snapshots for wallets with more than 500 holdings.

## 3. Verification record (8 December 2026)

Automated, local, fake or recorded data:

- Backend unit: 215 of 215.
- Backend database (local PostgreSQL 16, real roles and grants): auth 16, job-queue 9, monitoring 14, protection 12, security 17, wallets 18. All pass.
- Frontend unit: 13 of 13. Frontend lint and production build pass. The backend has no lint configuration.

Browser, local API and worker, real providers:

- EVM end-to-end (fresh account): 36 of 36.
- Monitoring: 13 of 13. Security, Threat Centre, Notifications: 13 of 13. Approval Guardian, Wallet Guardian, Safe Trade (EVM): 15 of 15.
- Solana wallet (Wallet Standard test wallet, real key, real API): 15 of 15. Covers discovery, rejected signature, wrong account, ownership proof, unknown challenge, Guardian, disconnect, phone layouts.
- Portfolio Intelligence and Token and Contract Intelligence, 9 December: backend unit 250 of 250 including 28 new, database 4 new (cupa_api role, other user's wallet is a 404), frontend 18 of 18, browser 40 of 40 against the local API with real CoinGecko, Alchemy and GoPlus. Live checks: a 7-wallet, 15-network portfolio, USDC on Ethereum read as an upgradeable proxy through the OpenZeppelin slot, Solana USDC mint freeze authority, and an EIP-7702 account that is not a token contract. Re-run on the same day: EVM end-to-end 36 of 36, security 13 of 13, Guardian 15 of 15.
- Solana live script: findings on two mainnet wallets, Threat Centre, notifications, Guardian delegate read, watch-only revoke refused, bad signature refused, Safe Trade on 3 mainnet transactions, monitoring on and off.
- Authorization: another user's wallet returns 404 on read, Guardian, security, challenge and monitoring. A request without the CSRF token returns 403. Unknown body fields return 400.

Not verified:

- A Solana Revoke or an EVM revocation signed and sent from a real wallet, then verified on-chain. Needs a funded disposable wallet. You chose to skip the Solana one.
- Phantom, Solflare and Backpack themselves.
- The production worker daemon.

## 4a. Direction (9 December 2026)

Every agreed capability is completed before branding, visual design system and UI/UX work starts. Phase 7 is no longer deferred. No push, merge, deploy, production database change or real transaction without your approval.

## 5. Completion matrix (26 capabilities)

Status keys: Done (verified locally with evidence), Partial, Gap (not built), Blocked (needs your configuration).

| # | Capability | Status | Exists | Genuine gap |
|---|---|---|---|---|
| 1 | Wallet Intelligence | Done | Watch-only wallets on 5 EVM networks and Solana, balances, transfers, trades | None |
| 2 | Portfolio Intelligence | Done | Combined and per-wallet holdings, concentration, balance history (daily snapshots, 90 days, balance and price effect) | Wallets with no native balance row get no snapshot. Wallets over 500 holdings get PARTIAL top-500 snapshots, never used for portfolio totals. History accumulates over time |
| 3 | Token and Contract Intelligence | Done | GoPlus plus on-chain read, EVM and Solana, CoinGecko market price and cap on all six networks | Coin market cap is whole coin, not per chain |
| 4 | Threat Detection | Partial | Address reputation, approvals, held tokens, Solana delegates and mint authorities | Solana address reputation, Slither |
| 5 | Risk Assessment | Partial, audited | Scoring v1-provisional | Thresholds provisional. D-19 scoring v2 implemented and tested locally (D23_SCORING_AUDIT.md). Production activation is a separate approval. Not complete |
| 6 | AI Security Investigator | Partial, built and verified with a mock model | Tool registry (6 read-only tools), deterministic entity extraction, secret refusal, provider-independent model adapters (Anthropic and OpenAI-compatible), output guard, evidence report, history, follow-ups, job, API, page. RELEASE_READINESS.md section 8. | Live model evidence (Blocked on your provider, model and key). Transaction hash lookup tool. |
| 7 | Approval Guardian | Partial | EVM approvals revoke flow | Live send not verified |
| 8 | Wallet Guardian | Partial | Combined guardian view and Solana delegates | Live send not verified |
| 9 | Safe Trade Engine | Done for decoding and checks, simulation partial | EVM and Solana decoding, address and token checks, simulation (capability 12) | EVM asset changes |
| 10 | Autonomous Response Engine | Partial | User-approved protective actions with lifecycle | Live lifecycle evidence |
| 11 | EVM and Solana protective actions | Partial | approve(0) and SPL Revoke | Live broadcast and confirmation evidence |
| 12 | Transaction simulation | Partial, verified live | Alchemy adapter. Solana: `simulateTransaction` (success, error, logs, compute units). EVM: asset change simulation with a plain `eth_call` fallback (success or revert message, no asset changes). Safe Trade shows the result apart from the evidence. Verified against real Alchemy on 5 EVM networks and Solana. | EVM asset changes: the configured key got an Alchemy internal error from `alchemy_simulateAssetChanges` on every network. Confirm the plan or choose another provider (EXTERNAL_DEPENDENCIES.md). |
| 13 | WalletConnect | Live, not tested with a real wallet | Reown AppKit as the WalletConnect option for EVM wallets next to the injected wallet, for ownership proof and for EVM wallet sign-in. The wallet list opens in production (checked 12 December). Solana stays on the Wallet Standard. | Add the production domain to the Reown dashboard allow-list. Test with a real mobile wallet. |
| 14 | Slither contract analysis | Built. Production image built and run locally | Sourcify source fetch, Slither runner and parser, job, API, token page panel. Results are Potential risks | Deploy the new image. Production reports slither_not_installed until then. Compilers download at run time, so the worker needs outbound HTTPS |
| 15 | Solana address reputation | Blocked | Nothing | No reliable provider chosen. Research in EXTERNAL_DEPENDENCIES.md |
| 16 | Continuous Monitoring | Partial | Polling worker, off by default | Production worker unconfirmed |
| 17 | Threat Centre | Done | Open and resolved findings | None |
| 18 | In-app Notifications | Done | Events and preferences | None |
| 19 | Email Notifications | Built, unverified live | Resend and Postmark adapters, opt-in channel, delivery log with retries, settings UI | Provider, API key and sender from you. No real email sent |
| 20 | Telegram Notifications | Live | Bot API sender, single-use link code, webhook with secret, delivery log, settings UI, bot commands (/wallets, /findings, /alerts, /alerts_on, /alerts_off, /ask, /answer, /report, /scan, /help). Owner chat linked 11 December | BotFather command menu kept in step with `BOT_COMMANDS` by the owner |
| 21 | User Access and Authentication | Partial | Google, Solana and EVM wallet sign-in, linking in Settings, sessions. Password built, off | Email verification needs an email provider and a verified sending domain |
| 22 | Provider Integrations | Partial | CoinGecko, Alchemy, GoPlus | Retry values (V-7) |
| 23 | Risk scoring and configuration | Partial | Versioned scoring tables | Review of thresholds |
| 24 | Retention and pruning | Built for operational data. D-10 set for balance snapshots (90 days), monitoring events (90 days), audit (365 days), other periods not set | `scripts/retention.js` as `cupa_retention`, dry run by default, one `RETENTION_*_DAYS` per class, grants for 7 operational tables only. DB tests with the real role. | D-10 periods (your decision). Audit history is kept 365 days and monitoring events 90 days, both trigger enforced. Findings, evidence and protective action records stay untouched until D-10 defines them. |
| 25 | Production worker reliability | Partial | Queue, backoff, dedup, `GET /api/health/worker` (running, behind, stalled, unconfirmed, unknown) read from the job table, shown in System Health | Evidence that the daemon runs in production. |
| 26 | Security controls and audit history | Built locally | CSRF, rate limits, append-only events. Account audit history: `audit_log` with a database guard, 32 event types, `GET /v1/account/audit`, Settings page, 365 day retention by `cupa_retention` | Production migration and grants. Audit recording is best effort |

Exact configuration needed from you: EXTERNAL_DEPENDENCIES.md.

## 4. Release checklist

Evidence, plans and the completion gate: RELEASE_READINESS.md.

Blockers:

1. Decisions D-1, D-2, D-16, D-4, D-7: done (section 2).
2. Confirm the worker daemon runs in production. The image is built and pushed with each deployment. No runtime evidence yet. Procedure in RELEASE_READINESS.md section 1.
3. Apply the 14 outstanding migrations (through `20261209000007`) and the grants scripts to production with your approval. The exact order is in DEPLOYMENT.md, "Production database recovery and release runbook". Rehearsed locally on 8 December, fresh and upgrade path. Checklist in section 2 there.
4. Run one EVM revocation and one Solana Revoke from real wallet extensions with funded disposable wallets. Plans in sections 3 and 4 there.
5. Portfolio Intelligence and Token and Contract Intelligence: built and verified locally (RELEASE_READINESS.md section 7). Balance history and market data for unheld tokens were then approved and built (RELEASE_READINESS.md sections 13 and 14).
6. Google-only notice on the sign-up page before account creation: done.
7. Merge `phase5-11-implementation` to `main`, then run the smoke test (section 5 there).

Should do before release:

- Backend lint configuration.
- Retry values per provider (V-7).
- Retention and pruning (D-10).
- DATABASE_SCHEMA.md 20.4 checks V-3 (PostgreSQL 15) and V-10 (Neon).

## 6. Status update (10 December 2026)

Superseded by section 7 below. Earlier in the day the branch `phase5-11-implementation` was pushed and Production `main` was still at `c96bf44`.

Verified locally on 10 December: backend unit 399, backend DB 176, frontend 50, lint, build, Solana wallet UI 15 of 15, WalletConnect UI 43 of 43 (the first two runs hit relay and compile timeouts in the sandbox), a click-through of 12 app routes at desktop and phone width with no page errors, and live investigations of a token contract and of wallet approvals with the paid DeepSeek model through FortyTwo.

Defect found by the live run and fixed in `05d5b95`: the Investigator `wallet_approvals` tool crashed in the worker because the worker role may only SELECT from `approval`. The tool now reads without storing.

Still open, all external: Preview database and real-wallet checks, email and Telegram providers, Neon 18.7 migration run, Slither image deploy, EVM asset-change simulation provider decision.

## 7. Release record (10 December 2026)

- Neon snapshot `pre-release-dec10` taken from production before any change.
- Production database migrated to 17 of 17 (none failed, none rolled back). The owner grant `GRANT cupa_event_writer TO cupa_migrate` ran first. Grants files applied. Worker role can SELECT `approval`, API role can INSERT it, worker role cannot.
- Preview verified on a Neon branch copy: API starts, database up, signed-out routes return 401. It needed `API_DATABASE_URL`, `SESSION_SECRET` and `APP_URL` set for the branch.
- `main` fast-forwarded from `c96bf44` to `a2f4e5b`. Production deploy READY. Ready check, worker health (running, 0 overdue, 0 failed) and sign-in all pass. No error logs in the first 10 minutes.
- Scoring: since 11 December 2026 v1-provisional runs the v2 behaviour (owner decision). No separate v2.

Still open: signed-in click-through on production, Investigator variables on the worker, Telegram bot and webhook, Reown project ID in Vercel production and a real-wallet test, Slither image deploy, EVM simulation provider decision.

## 8. Status update (12 December 2026)

Released to production on 11 and 12 December, each merged to `main` on the owner's word and checked live:

- Solana first: Solana leads every network list, scan and form. Then the EVM networks.
- Free public scan on the home page (`GET /api/v1/scan/:networkId/:address`): Solana delegates and risky tokens read on-chain, EVM risk flags and approvals from GoPlus with one retry. 10 an hour per visitor, 300 an hour in total. Nothing saved.
- Telegram bot commands, including /scan for any chat.
- Page not found and error pages. Unknown addresses return 404 for everyone.
- A sign-in prompt on app pages for signed-out visitors, in place of a redirect.
- Sign-in: Google and wallet sign-in (Solana or EVM). Email and password hidden, code kept. Migration `20261212000000_wallet_sign_in` applied to production after a restore point (`pre-wallet-sign-in-2026-12-12`). Production runs 18 of 18 migrations.
- Clear results on Wallet Security, Safe Trade and Token lookup: a verdict, what it means, counts and next steps.
- Redesigned Notifications, Settings and Account activity.

Audit on 12 December: the home page, both scans (Solana and Ethereum), sign-in and sign-up, the EVM wallet picker, Google sign-in redirect, the signed-out prompt and Page not found all work in production. The worker is running with 0 overdue and 0 failed jobs, and every job of the last three days succeeded. No server errors in production logs. One bug found and fixed on branch `audit-dec12`: the wallet buttons stayed disabled after the wallet window was closed or a prompt was declined.

Still open:

- Investigator: configured, no production run yet.
- WalletConnect: production domain on the Reown allow-list and a real mobile wallet test.
- Solana wallets on phones work only inside the wallet app's own browser.
- Slither image deploy, EVM asset-change simulation provider, email provider.
- Retention of expired wallet sign-in challenges (needs a grant).
- The `network.support_status` column still reads `planned` for all six networks. Nothing in the app shows it.
