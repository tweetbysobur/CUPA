# CUPA Roadmap and Completion Status

The one authoritative roadmap. It replaces phase lists scattered across the PRD, the README and implementation notes. Status as of 8 December 2026, branch `phase5-11-implementation` (not released). Production `main` is at `c96bf44`.

Status values:

- Verified: built, covered by automated tests, and checked against real provider or chain data.
- Built, not live-verified: built and tested with recorded or fake data only.
- Partial: some of the scope is built.
- Deferred or Missing: not built.

Code existing is never enough for Verified.

## 1. Phases

| # | Phase | Status | What exists | What is missing |
|---|---|---|---|---|
| 1 | User Access | Partial | Email and password (Argon2id), Google OpenID Connect, server sessions, CSRF, rate limits, verified email required for wallet features. In production since run #3. | No email provider (D-7), so a password account cannot verify its email in production. Only Google accounts are usable there. |
| 2 | Wallet Intelligence | Verified (EVM and Solana) | Watch-only wallets on 5 EVM networks and Solana. Balances, valuation, token transfers, DEX trades (CoinGecko), native transfers (Alchemy), pagination. Solana token accounts and mint authorities read on-chain (S1). | Portfolio Intelligence and Token and Contract Intelligence pages (marked Soon). |
| 3 | Provider Integrations | Verified | CoinGecko, Alchemy (EVM and Solana RPC), GoPlus. Every failure is an unavailable result with a reason. | Simulation provider (D-11). Slither (D-6). WalletConnect (D-1). Retry values per provider (V-7). |
| 4 | Continuous Monitoring | Verified | Polling worker, checkpoints, append-only events, honest statuses. Solana token account delegates monitored (S2). Off by default. | Push or webhook monitoring (D-18, D-22). Production worker hosting not confirmed. |
| 5 | Threat Detection | Verified | Deterministic checks: address reputation, approval spender risk, held token security (EVM). Solana: token account delegates and mint authorities as confirmed findings (S1). | Solana address reputation (no provider). Contract analysis (Slither). |
| 6 | Risk Assessment | Verified | Deterministic scoring `v1-provisional`, no assessment when nothing completed, unavailable checks shown. | Scoring thresholds are provisional (D-23). |
| 7 | AI Security Investigator | Deferred | Nothing. No model is called anywhere. | Everything. Waits on D-4 and D-5. |
| 8 | Autonomous Response Engine (Approval Guardian, Wallet Guardian, Safe Trade) | Partial, not live-verified for sent transactions | User-approved protective actions only, never autonomous. EVM `approve(spender, 0)`: built, browser-tested with a test key signing the ownership message, verifier tested with recorded receipts, not sent on-chain. Solana SPL Revoke (S3): built, verification and UI tested, live transaction not sent. Safe Trade: EVM calldata and Solana legacy and v0 transactions decoded (S4), with on-chain lookup table resolution. | Simulation. Solana Revoke sent from a real wallet. Any automatic response (out of scope by the security model). |
| 9 | Threat Centre | Verified | Open and resolved findings across wallets, worst first, with target type (fixed 8 December). | None for this release. |
| 10 | Notifications | Partial | In-app notifications on finding open, escalate and resolve, with preferences. | Email (D-7) and Telegram (D-8). |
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

| ID | Subject | Evidence | Proposal | Needs your approval |
|---|---|---|---|---|
| D-1 | Supported Solana wallets | Wallet Standard discovery built with no dependency. Tested in a browser with a Wallet Standard test wallet signing with a real ed25519 key. Not tested with Phantom, Solflare or Backpack. | Any Wallet Standard wallet that supports `solana:mainnet`, `solana:signMessage` and `solana:signAndSendTransaction`. | Yes |
| D-2 | Solana RPC provider | Alchemy Solana mainnet used for token accounts, mints, transactions, blocks, lookup tables, blockhash. All verified live. | Alchemy, the same key as EVM. | Yes |
| D-4 | AI Security Investigator model | No model integrated. | Keep Phase 7 deferred. | Yes, to keep it deferred or to choose a model |
| D-16 | Solana protective actions | SPL Revoke built. A CUPA-built Revoke passed mainnet simulation. Verifier tested. | SPL Token and Token-2022 delegate revocation only. No authority change, no account close. | Yes |
| D-7 | Email provider | None. | Choose one. Blocks password accounts in production. | Yes |

No decision was changed in the PRD. API_INTEGRATION.md 14 records D-1 and D-16 as proposed.

## 3. Verification record (8 December 2026)

Automated, local, fake or recorded data:

- Backend unit: 215 of 215.
- Backend database (local PostgreSQL 16, real roles and grants): auth 16, job-queue 9, monitoring 14, protection 12, security 17, wallets 18. All pass.
- Frontend unit: 13 of 13. Frontend lint and production build pass. The backend has no lint configuration.

Browser, local API and worker, real providers:

- EVM end-to-end (fresh account): 36 of 36.
- Monitoring: 13 of 13. Security, Threat Centre, Notifications: 13 of 13. Approval Guardian, Wallet Guardian, Safe Trade (EVM): 15 of 15.
- Solana wallet (Wallet Standard test wallet, real key, real API): 15 of 15. Covers discovery, rejected signature, wrong account, ownership proof, unknown challenge, Guardian, disconnect, phone layouts.
- Solana live script: findings on two mainnet wallets, Threat Centre, notifications, Guardian delegate read, watch-only revoke refused, bad signature refused, Safe Trade on 3 mainnet transactions, monitoring on and off.
- Authorization: another user's wallet returns 404 on read, Guardian, security, challenge and monitoring. A request without the CSRF token returns 403. Unknown body fields return 400.

Not verified:

- A Solana Revoke or an EVM revocation signed and sent from a real wallet, then verified on-chain. Needs a funded disposable wallet. You chose to skip the Solana one.
- Phantom, Solflare and Backpack themselves.
- The production worker daemon.

## 4. Release checklist

Blockers:

1. Decide D-1, D-2, D-16 and D-4 (section 2).
2. Choose an email provider (D-7), or accept Google-only sign-in for release.
3. Confirm the worker daemon runs in production. Assessments, monitoring, notifications and action verification all depend on it.
4. Apply migrations `000002` to `000006` and the three grant scripts to production, in the order in DEPLOYMENT.md, with your approval.
5. Run one EVM revocation and one Solana Revoke end to end from real wallet extensions, with funded disposable wallets.
6. Merge `phase5-11-implementation` to `main`, then check production.

Should do before release:

- Backend lint configuration.
- Retry values per provider (V-7).
- Retention and pruning (D-10).
- DATABASE_SCHEMA.md 20.4 checks V-3 (PostgreSQL 15) and V-10 (Neon).
