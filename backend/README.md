# CUPA backend

Backend foundation for CUPA: an Express API and a separate worker process backed by PostgreSQL. Product requirements live in the repository root (`PRD.md`, `ARCHITECTURE.md`, `SECURITY_MODEL.md`, `AGENT_SPECIFICATION.md`, `API_INTEGRATION.md`, `DATABASE_SCHEMA.md`). Those documents are the source of truth.

## Current status

Built:

- Express application with request IDs, structured JSON logging with secret redaction, security headers, configurable CORS, body size limits, one response envelope, a 404 handler, a central error handler and graceful shutdown.
- Environment validation at startup.
- Prisma client (one per process) and readiness checks against PostgreSQL.
- PostgreSQL job queue: the `job` table (DATABASE_SCHEMA.md 15) as a hand-written migration, plus enqueue with deduplication, claiming with `FOR UPDATE SKIP LOCKED`, retry with backoff, permanent failure, lock extension and abandoned-lock recovery. A separate worker process runs registered job types.
- Database role scripts and the `job` grants from DATABASE_SCHEMA.md 20.3.
- Authentication (D-9, amended 12 December 2026): Google sign-in (OAuth 2.0 Authorization Code with PKCE, ID token checked on the server) and wallet sign-in with a Solana or EVM wallet (`src/modules/auth/wallet-auth.js`). A wallet signs a plain-text message that names CUPA, its host, a nonce and an expiry; the challenge is single-use and lasts 10 minutes, and no signature is stored. One wallet opens one account, an account has at most one sign-in wallet per ecosystem, Google and wallet accounts are never merged by themselves, and the last sign-in method cannot be removed. Sign-in wallets live in `wallet_identity` and are separate from the wallets a user monitors. Email and password (Argon2id, email verification, password reset) is built and switched off in production, because no email provider is set up (`GET /api/v1/auth/methods` reports `password: false`). Server-side sessions in `user_session`, CSRF protection and Postgres-backed rate limits. Code in `src/modules/auth/`.
- Public scan (`src/modules/public-scan/`): `GET /api/v1/scan/:networkId/:address`, no account needed. Solana reads token accounts, delegates and mint authorities on-chain through Alchemy. EVM asks GoPlus for address risk flags and approvals. Limited to 10 scans an hour per visitor and 300 an hour in total (`public_scan_ip`, `public_scan_all`). Nothing is stored and no score is given.
- Wallet records (D-17): adding and monitoring wallets needs a verified account, which is a Google-verified email or a sign-in wallet. Code in `src/modules/wallets/`.
- Continuous Monitoring (Phase 4), in `src/modules/monitoring/`. The user turns monitoring on per wallet network; it starts off. The worker runs two job types: `monitoring.schedule` (self-renewing, one per slot, re-enqueued at worker start) and `monitoring.check` (one per wallet network, deduplicated). Each check polls native transfers (Alchemy), token transfers and DEX trades (CoinGecko) over a time window that overlaps the last checkpoint, and compares GoPlus approvals with the last snapshot. Unfinished pages resume from a saved cursor in the next run. New activity is stored in `monitoring_event` (append-only, unique per wallet network and dedup key, with provider, retrieval time and the normalised item as evidence). Every check writes a `monitoring_run`. Status follows DATABASE_SCHEMA.md 6.2: never `active` before a success, `degraded` when part of a run failed or is unfinished, `unavailable` when every provider failed, with backoff after repeated failures. Events are observations, never findings. Polling only: no webhooks or WebSockets.
- Threat Detection and Risk Assessment (Phases 5 and 6), in `src/modules/security/`. The worker job `security.assess` gathers address reputation, approvals, held tokens and on-chain allowances, runs three deterministic rule sets and stores each check as completed (with an outcome) or unavailable (with a reason). Findings rest only on completed checks and resolve only through a later completed check of the same target, never by absence. Scoring `v1-provisional` is deterministic, and no assessment is written when no check completed. Every provider-reported issue is a potential risk with an uncertainty note. Confirmed findings come only from on-chain reads: Solana delegates and mint authorities.
- Threat Centre (Phase 9): open and resolved findings across the user's wallets, worst first.
- Notifications (Phase 10), in `src/modules/notifications/`. Written inside the assessment transaction, one per finding change (opened, escalated, resolved), with per-user preferences. Delivered in the app and on Telegram. Email delivery is built and waits for an email provider; an account with no email cannot turn email alerts on.
- Activity alerts (`notifications/activity.js`). After a monitoring run stores new events, the worker groups them by transaction and writes one `activity` notification each: received, sent, swapped, approval or delegate added or removed. Baseline approvals and delegates are skipped. Up to 5 risk lookups a run: GoPlus token security on the token received or bought (`heldTokenSecurity`) and, on EVM, GoPlus address security on the other address (`walletAddressReputation`). High or critical makes the alert high; a lookup that could not run is said in the alert. At most 10 alerts a run plus one summary. The in-app `activity` setting mutes routine alerts, never risky ones. Telegram gets routine activity whatever its minimum severity. A failure here is logged and never fails the monitoring run. Needs migration `20261213000000_activity_alerts`.
- Telegram bot (`telegram.js`, `telegram-bot.js`). A single-use link code connects a chat to an account. Commands: /scan, /wallets, /portfolio, /findings, /approvals, /check, /add, /monitor, /alerts, /alerts_on, /alerts_off, /ask, /answer, /report and /help (`BOT_COMMANDS`). Wallet commands take the number from /wallets. Replies are sent in HTML mode: text is built plain with bold marks (`telegram-format.js`) and escaped at send time, so no provider value, label or question can become markup. /approvals never revokes: revoking stays in Approval Guardian, signed in the user's wallet. Approval alerts and /approvals carry an inline URL button that opens Approval Guardian at /guardian/<wallet>/<network>/<token>[/<spender>] (`guardian-link.js`); plain segments only, so the path survives sign-in. Buttons go out only for an https app URL on a public host, and a message Telegram refuses with buttons is sent again without them. /scan works in any chat, linked or not, with the public scan limits. The webhook checks Telegram's secret header, and messages from Telegram are untrusted input, never instructions. Keep the BotFather command menu in step with `BOT_COMMANDS`.
- Approval Guardian and protective actions (Phase 8), in `src/modules/protection/`. A watch-only EVM wallet becomes connected when its owner signs a one-time message in their browser wallet; CUPA recovers the signer and stores no signature. CUPA prepares an unsigned `approve(spender, 0)` only after reading the allowance on-chain, shows a preview, and the owner sends it from their own wallet. The worker job `protective.verify` compares the canonical intent (PO-3) and reads the receipt. The database enforces the lifecycle, eligibility, immutability, intent hashes (PO-4) and lifecycle events.
- Safe Trade (Phase 8), in `src/modules/safe-trade/`. Decodes a pasted transaction (approve, increaseAllowance, transfer, transferFrom, setApprovalForAll, plain transfers) and checks its addresses and token with GoPlus. Simulation is always reported as an unavailable check. Nothing is stored.
- Solana (mainnet only). Token accounts of both SPL Token and Token-2022 are read on-chain at finalized commitment, with each mint's authorities and extensions (`providers/solana-token.js`). Two deterministic checks give confirmed findings: `solana_token_delegate` (a delegate on a token account the wallet owns) and `solana_mint_authority` (freeze authority, permanent delegate, transfer hook, transfer fee, pausable). Monitoring records `delegate_observed` and `delegate_removed` from the same read. A connected Solana wallet proves ownership with an ed25519 signature over the challenge (Wallet Standard `solana:signMessage`, connector `wallet_standard`). Approval Guardian lists delegates, and CUPA prepares an unsigned SPL `Revoke` (`protection/solana.js`, action type `solana_delegate_revocation`), built with a fresh blockhash each time it is opened; the owner signs and sends it in their own wallet and the worker verifies it from the finalized transaction. Safe Trade decodes serialized legacy and v0 Solana transactions (`safe-trade/solana-decode.js`), resolving address lookup tables on-chain. GoPlus has no Solana address check and nothing is simulated, so both are listed as unavailable.

Providers: CoinGecko (balances, USD valuation, token transfers and DEX trades on all six networks), Alchemy (EVM and Solana RPC: native transfers, allowances, receipts, Solana token accounts, mints, lookup tables, simulation) and GoPlus (token security on all six networks, address security and approvals on the five EVM networks). Provider signals are evidence only: no adapter scores or decides findings. A missing key marks that check unavailable. Details in `API_INTEGRATION.md` and `EXTERNAL_DEPENDENCIES.md`.

Also built (details in the root `ROADMAP.md`): Portfolio Intelligence with daily balance snapshots (`src/modules/portfolio/`), Token and Contract Intelligence (`src/modules/token-intel/`), the AI Security Investigator (`src/modules/investigator/`, a model provider set by the owner, read-only tools, PDF report), Slither contract analysis (`src/modules/contract-analysis/`), account activity in `audit_log` (`src/modules/audit/`), and retention as the `cupa_retention` role (`src/modules/retention/`).

Job types registered on the worker: `monitoring.schedule`, `monitoring.check`, `security.assess`, `protective.verify`, `notification.deliver`, `investigation.run`, `contract.analyze`, `portfolio.snapshot` and `portfolio.snapshot.schedule`.

Not done yet:

- **Email delivery.** Resend and Postmark adapters are built. Production runs with `EMAIL_PROVIDER=none` (D-7), so no email is sent, email and password sign-in is off, and email alerts stay unavailable. A provider needs a verified sending domain.
- **Retention of sign-in challenges.** Expired `wallet_sign_in_challenge` rows are not pruned yet. Adding a retention class needs a DELETE grant to `cupa_retention`.
- **Retry values.** Retry and timeout values per provider are still open (API_INTEGRATION.md V-7).
- **Simulation.** EVM asset-change simulation needs a provider decision. Solana simulation and the EVM `eth_call` fallback work.
- **Asset table.** `approval` stores the token address instead of `asset_id` until an asset table exists (documented in the migration).

CUPA never signs, submits or executes transactions, and never stores private keys or seed phrases. Nothing in this backend can sign or submit a transaction.

## Requirements

- Node.js 20.12 or later. Tested with 22.23.
- PostgreSQL 15 or later. The schema's proposed minimum is 15. Tested locally with 16.15.
- npm.

## Install

```bash
cd backend
npm install
npx prisma generate
cp .env.example .env    # then edit .env; never commit it
```

## Environment

| Variable | Required | Default | Notes |
|---|---|---|---|
| `NODE_ENV` | no | `development` | `development`, `test` or `production`. Production hides error detail. |
| `PORT` | no | `3000` | |
| `DATABASE_URL` | API | | `cupa_api` runtime role. Never `cupa_migrate`. |
| `WORKER_DATABASE_URL` | worker | | `cupa_worker` runtime role. The worker reads only this and never falls back to `DATABASE_URL`. |
| `LOG_LEVEL` | no | `info` in production, `debug` otherwise | |
| `CORS_ORIGIN` | no | none | Comma-separated exact origins. `*` is rejected. Empty means no cross-origin access. |
| `DATABASE_READY_TIMEOUT_MS` | no | `2000` | Readiness check timeout |
| `SHUTDOWN_TIMEOUT_MS` | no | `10000` | After this, open connections are closed |
| `REQUEST_BODY_LIMIT` | no | `100kb` | |
| `WORKER_ID`, `WORKER_POLL_INTERVAL_MS`, `WORKER_LOCK_DURATION_MS` | no | pid, `2000`, `60000` | Worker only |
| `WORKER_CONCURRENCY` | no | `4` | Worker only. Jobs run at once in one worker process (1 to 16). |
| `MONITORING_INTERVAL_MS`, `MONITORING_OVERLAP_MS`, `MONITORING_SCHEDULE_INTERVAL_MS`, `MONITORING_MAX_PAGES_PER_RUN` | no | `300000`, `1800000`, `60000`, `5` | Worker only. Check interval per wallet network, how far each window reaches back before the last checkpoint (for late-indexed events), how often the scheduler runs, and pages per capability per run. |
| `APP_URL` | production | `http://localhost:3001` | Bare origin of the frontend. Used for email links, redirects after Google and the CSRF origin check. Must be https in production. |
| `SESSION_SECRET` | production | random per process | At least 32 characters. Keys the CSRF token and the sealed OAuth state cookie. A random dev value logs everyone out on restart. Rotating it in production invalidates CSRF tokens and in-flight Google sign-ins, not sessions. |
| `SESSION_TTL_HOURS` | no | `168` | Session lifetime, 1 to 720 |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` | no | none | Set all three or none. Without them Google sign-in is reported as unavailable. Redirect URI: `<APP_URL>/api/v1/auth/google/callback`. |
| `EMAIL_PROVIDER` | no | `none` | Only `none` exists until D-7 is decided |
| `EMAIL_FROM` | no | none | Sender address for when a provider exists |
| `CLIENT_IP_HEADER` | no | none | Header that carries the client IP for rate limits, for example `x-real-ip` on Vercel. Only set it behind a proxy that overwrites it. |
| `COINGECKO_API_KEY` | no | none | CoinGecko Pro API key, sent only in the `x-cg-pro-api-key` header. Without it, balance, transfer and trade checks are unavailable. Server-side only. |
| `COINGECKO_BASE_URL` | no | `https://pro-api.coingecko.com/api/v3` | Must be exactly this value. Any other host is refused at startup. |
| `ALCHEMY_API_KEY` | no | none | Alchemy API key. Enables native coin transfers. Sent only in the `Authorization: Bearer` header to the pinned `*.g.alchemy.com/v2` hosts. Without it, native transfer checks are unavailable. Server-side only. |
| `GOPLUS_APP_KEY`, `GOPLUS_APP_SECRET` | no | none | Optional GoPlus credentials, set together. Raise the rate limit through a short-lived access token. The secret only signs the token request and is never sent. Server-side only. |

Startup fails with a list of the invalid variables. The message names variables and never prints their values. The backend has no frontend-visible variables: every variable here is server-side.

## PostgreSQL setup (local)

These steps are manual. Run them yourself, and never against a shared or production database without review.

```bash
# 1. As an administrator: create the database and roles.
createdb cupa
psql -d cupa -f prisma/sql/roles.sql
psql -d postgres -c "ALTER DATABASE cupa OWNER TO cupa_migrate"
# Set passwords interactively (never in files):
psql -d cupa -c "\password cupa_migrate"   # repeat for cupa_api, cupa_worker

# 2. As cupa_migrate: apply migrations, then the grants.
DATABASE_URL="postgresql://cupa_migrate:...@localhost:5432/cupa" npx prisma migrate deploy
psql "postgresql://cupa_migrate:...@localhost:5432/cupa" -f prisma/sql/grants_job.sql
psql "postgresql://cupa_migrate:...@localhost:5432/cupa" -f prisma/sql/grants_wallet.sql
psql "postgresql://cupa_migrate:...@localhost:5432/cupa" -f prisma/sql/grants_auth.sql
psql "postgresql://cupa_migrate:...@localhost:5432/cupa" -f prisma/sql/grants_wallet_sign_in.sql
psql "postgresql://cupa_migrate:...@localhost:5432/cupa" -f prisma/sql/grants_monitoring.sql
psql "postgresql://cupa_migrate:...@localhost:5432/cupa" -f prisma/sql/grants_security.sql
psql "postgresql://cupa_migrate:...@localhost:5432/cupa" -f prisma/sql/grants_notifications.sql
psql "postgresql://cupa_migrate:...@localhost:5432/cupa" -f prisma/sql/grants_protective_actions.sql
```

See `prisma/sql/README.md` for what each script does. `roles.sql` makes `cupa_migrate` a member of `cupa_event_writer`, which the protective_actions migration needs to hand the event-writing trigger functions to that role (DATABASE_SCHEMA.md 20.2).

## Migration workflow

- Migrations are hand-written SQL in `prisma/migrations/<timestamp>_<name>/migration.sql`. They include the check constraints, partial indexes, triggers and grants that Prisma cannot express.
- `prisma/schema.prisma` mirrors the SQL so Prisma Client has types. After editing it, compare `npx prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma --shadow-database-url <url> --script` with the SQL (V-10). For the `job`, `wallet_intelligence` and `authentication` migrations it reports an empty migration: Prisma neither drops nor recreates the hand-written checks and partial indexes. Any other output must be explained before merging.
- V-10 result on the Phase 5 to 11 branch (local PostgreSQL 16, 8 December 2026): the diff holds only `DROP CONSTRAINT` statements for 26 foreign keys, and nothing else. They are `monitoring_run_job_id_fkey` (already present at the Phase 4 release) and the foreign keys of the security, notification and protective action tables. The models for those tables are scalar-only on purpose: many keys are composite (wallet network, network and ecosystem) and the code joins by id. The keys exist in the database, which enforces them. Prisma would drop them only if someone generated a migration from the schema, which this workflow never does.
- Apply with `npx prisma migrate deploy` as `cupa_migrate` only. Never run `prisma db push`, and never `prisma migrate dev` against a shared database.
- Production: migrations are reviewed before merge and applied by the migration role, never from a developer machine (DATABASE_SCHEMA.md 21).

## Run

```bash
npm run dev      # API with --watch, reads .env
npm run worker   # worker process, reads .env (uses WORKER_DATABASE_URL)
npm start        # API without --watch; set the environment yourself
```

## Endpoints

| Method | Path | Meaning |
|---|---|---|
| GET | `/api/health` | Liveness. The process is up. Says nothing about dependencies. |
| GET | `/api/health/ready` | Readiness. 200 `ready` when PostgreSQL answers within the timeout, otherwise 503 `not_ready` with `database: unavailable`. It does not report on monitoring or provider health. |

Authentication, under `/api/v1/auth`:

| Method | Path | Meaning |
|---|---|---|
| POST | `/register` | Name, email, password. Always 202, also for an existing email, so it does not reveal accounts. |
| POST | `/login` | 200 with the user and a CSRF token, and sets the session cookie. 401 `INVALID_CREDENTIALS`, 403 `EMAIL_NOT_VERIFIED`. |
| POST | `/logout` | Revokes the session and clears the cookie |
| GET | `/me` | The signed-in user and CSRF token, or 401 |
| POST | `/verify-email` | Consumes a verification token |
| POST | `/resend-verification`, `/forgot-password` | Always 202 |
| POST | `/reset-password` | Consumes a reset token, sets the password, revokes every session |
| GET | `/google` | Starts Google sign-in (303 to Google) |
| GET | `/google/callback` | Google returns here. Redirects to the app. |
| POST | `/google/link` | Starts linking Google to the signed-in account |
| DELETE | `/google/link` | Unlinks Google. Needs a password or a sign-in wallet on the account. |
| POST | `/wallet/challenge` | Ecosystem (`solana` or `evm`) and address. 201 with a message for the wallet to sign, valid 10 minutes, single use. |
| POST | `/wallet/sign-in` | Challenge id and signature. Opens the wallet's account, or creates one with no email. 200 with the user, `created` and a CSRF token, and sets the session cookie. |
| POST | `/wallet/link/challenge`, `/wallet/link` | The same proof, signed in: adds the wallet to this account as a sign-in method. 409 `WALLET_IN_USE` when it signs in to another account, `ECOSYSTEM_LINKED` when this account already has one for that ecosystem. |
| DELETE | `/wallet/link/:ecosystem` | Unlinks the sign-in wallet. 409 `LAST_SIGN_IN_METHOD` when nothing else could sign in. |

One wallet opens one account. Google and wallet accounts stay separate unless their owner links them in Settings. A sign-in wallet is separate from the wallets saved for monitoring.

Wallets, under `/api/v1/wallets`, need a session and a verified account: a verified email, or a sign-in wallet.

Monitoring, under `/api/v1/wallets/:walletId`:

| Method | Path | Meaning |
|---|---|---|
| GET | `/monitoring` | Per network: on or off, status (`off`, `not_started`, `active`, `delayed`, `degraded`, `unavailable`, `unsupported`), coverage, last successful check, next check, last error and the latest run per capability. Read from stored checks, not a live provider call. |
| PATCH | `/monitoring` | `{ enabled, networks? }`. Turns monitoring on or off for the listed networks, or all of the wallet's networks. |
| GET | `/monitoring/events` | Observed activity, newest first. `network`, `limit` (1 to 50) and `cursor`. |

Security, notifications and protective actions:

| Method | Path | Meaning |
|---|---|---|
| GET | `/v1/wallets/:walletId/security` | Per network: latest assessment, open findings, unavailable checks, pending run |
| POST | `/v1/wallets/:walletId/security/assess` | Queues a fresh assessment of each selected network (202) |
| GET | `/v1/threats?status=open\|resolved` | Threat Centre feed across the user's wallets |
| GET | `/v1/findings/:findingId` | One finding with its checks and evidence provenance |
| GET | `/v1/notifications` | In-app notifications, newest first, with a cursor |
| GET | `/v1/notifications/unread-count` | Unread count |
| POST | `/v1/notifications/:id/read`, `/v1/notifications/read-all` | Mark read |
| GET, PATCH | `/v1/notifications/preferences` | `{ enabled, minSeverity }` for in-app |
| POST | `/v1/wallets/:walletId/ownership/challenge` | One-time message to sign (expires in 10 minutes) |
| POST | `/v1/wallets/:walletId/ownership/verify` | `{ challengeId, signature, connector }`. EVM: recovers the signer (`injected`). Solana: checks the ed25519 signature, base64 or base58 (`wallet_standard`). Marks the wallet connected |
| GET | `/v1/wallets/:walletId/guardian` | Approvals per network, each allowance read on-chain now and stored. On Solana: token account delegates read on-chain (`kind: delegate`) |
| GET | `/v1/actions` | Protective action history |
| POST | `/v1/actions/revocations` | `{ approvalId, idempotencyKey }`. Prepares an unsigned revocation from a fresh read |
| GET | `/v1/actions/:actionId` | One action with its lifecycle events |
| POST | `/v1/actions/:actionId/present` | The owner opens it in the wallet. Returns the unsigned transaction |
| POST | `/v1/actions/:actionId/submission` | `{ txHash }` returned by the owner's wallet. Queues verification |
| POST | `/v1/actions/:actionId/reject`, `/cancel` | Owner declined in the wallet, or cancelled before sending |
| POST | `/v1/safe-trade/check` | `{ networkId, to, value?, data? }` on EVM, or `{ networkId: "solana-mainnet", transaction, wallet? }` with a base64 or base58 serialized transaction. Decodes and checks it; stores nothing |

Sessions: the cookie holds a random 256-bit token. The database stores only its SHA-256. Cookie flags: HttpOnly, SameSite=Lax, Path=/, and Secure with the `__Host-` prefix in production. Every unsafe request under `/api` must come from `APP_URL` or a `CORS_ORIGIN` origin, and a signed-in one must send `X-CSRF-Token`. Rate limits answer 429 with `Retry-After`.

Every response has the shape `{ success, data | error, requestId }`. The `X-Request-Id` header is echoed when it is well-formed, otherwise a new one is generated.

## Tests

```bash
npm test         # unit and HTTP tests; no database needed
npm run test:db  # queue and role tests against a migrated test database
```

`test:db` needs `TEST_DATABASE_URL` (as `cupa_migrate`, used for cleanup), `TEST_WORKER_DATABASE_URL` and `TEST_API_DATABASE_URL`. It deletes every row in `job`, the wallet, monitoring, security, notification, protective action and authentication tables, so use a disposable database only. The tests are skipped if these variables are missing.

## Outstanding blockers

- DATABASE_SCHEMA.md 20.4 checks still to run:
  - V-3 on PostgreSQL 15;
  - V-10 on the generated SQL for each new table, and on Neon.
  - V-11 passed on Neon, and V-12 is resolved by PO-4 (DATABASE_SCHEMA.md 22).
- Hosting: Vercel for the frontend and API, Neon PostgreSQL 18.7 for the database (PO-5). See DEPLOYMENT.md for the release workflow.
- Open decisions D-7 (email provider), V-7 (retry values) and D-10 (retention, including `cupa_retention` grants and pruning of sessions, tokens and rate-limit rows).
- Google sign-in is configured for Production only. Preview deployments have no Google client.
