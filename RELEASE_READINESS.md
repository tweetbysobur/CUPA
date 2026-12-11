# CUPA Release Readiness

Status as of 8 December 2026, branch `phase5-11-implementation`. ROADMAP.md stays the single source of truth for phases and the release checklist. This file holds the blocker evidence, the test plans and the completion gate that ROADMAP.md section 4 refers to.

Nothing in this file was run against production. No migration, grant script, deployment or transaction was executed outside the local machine.

## 1. Production worker

How it runs:

- `vercel.json` declares a daemon `worker`: root `backend/`, entrypoint `Dockerfile`, 1 instance in `iad1`, 60 second termination grace. `main` (`c96bf44`) declares the same daemon.
- `backend/Dockerfile`: `node:22-bookworm-slim`, `npm ci`, `prisma generate`, runs as user `node`, `CMD ["node", "src/worker.js"]`.
- `src/worker.js` reads `WORKER_DATABASE_URL` (role `cupa_worker`) and provider keys, then polls the `job` table and runs the registered job types. On `main` that is monitoring only. The security assessment and protective action verification jobs exist only on this branch.

Evidence collected (read-only, Vercel API):

- Production deployment `dpl_AX9kXP8v2abFUmW4SKJ2GXzd5uiG` (`c96bf44`) is READY and aliased to usecupa.vercel.app.
- Its build log shows the daemon image built from `backend/Dockerfile` (`STEP 10/10: CMD ["node", "src/worker.js"]`) and pushed as `vcr.vercel.com/omnichatdev/cupa/daemon.worker:c96bf44d3a86`.
- Runtime logs for the last 55 minutes, all sources, returned no entries. The Hobby plan keeps only one hour of runtime logs.
- Listing environment variables returned 403, so the presence of `WORKER_DATABASE_URL` on the worker could not be checked.

Conclusion: the worker image is built and shipped with each production deployment. There is no evidence that the process is running. Status: not confirmed.

How to confirm (you, read-only):

1. Vercel dashboard, project `cupa`, production deployment, the `worker` daemon: state is running, instance count 1, no restart loop.
2. Daemon logs: a start line from the worker logger and, if monitoring is enabled on any wallet, `module: monitoring` lines. A crash on start with a missing `WORKER_DATABASE_URL` means the variable is not set for the daemon.
3. Database, read-only on Neon `main`: `SELECT type, status, count(*), max(updated_at) FROM job GROUP BY 1, 2;` and `SELECT max(finished_at) FROM monitoring_run;`. Recent `completed` rows prove jobs are processed. No rows with monitoring off proves nothing.
4. After the release: enable monitoring on one disposable watch-only wallet, wait one interval, check that a `monitoring_run` row appears, then turn it off.

Pass: steps 1 and 2, plus a recent row in step 3 or 4.

## 2. Migrations 000002 to 000006

Contents:

| Migration | Adds | Data risk |
|---|---|---|
| 000002_security_assessment | Enums, evidence, check definitions, checks, findings, risk assessments, append-only triggers | Additive |
| 000003_notifications | Notification and preference tables, owner trigger, enum with `in_app` only | Additive |
| 000004_protective_actions | Ownership challenges, approvals, protective actions and events, guards and immutability triggers, event writer functions | Additive |
| 000005_solana_security | Enum values `token_account`, `delegate_observed`, `delegate_removed` | Additive |
| 000006_solana_protective_actions | Enum value `solana_delegate_revocation`, `approval.token_mint`, replaced constraints and guard functions to accept Solana | Replaces constraints on tables that are empty in production (created in 000004) |

Local rehearsal on 8 December 2026, PostgreSQL 16, real roles:

- Fresh database: all 9 migrations applied, all 7 grant scripts applied in order, `prisma migrate status` up to date.
- Upgrade path: applied only the 4 migrations that are on `main`, with their grants, then `prisma migrate deploy` from this branch applied 000002 to 000006 and the three new grant scripts ran clean. `cupa_api` has no INSERT on `protective_action_event` and no UPDATE on `protective_action.verified_at`.
- Not rehearsed: PostgreSQL 15 (V-3) and Neon itself (V-10).

Production checklist (needs your approval at each step):

1. Take a Neon branch of `main` as a restore point. Record its name.
2. As administrator: `GRANT cupa_event_writer TO cupa_migrate;`
3. Optional dry run: point the steps below at a second Neon branch first.
4. As `cupa_migrate`, direct connection, from a checkout of the release commit: `npx prisma migrate deploy`. Expect exactly 6 migrations applied (the sixth is `20261209000000_investigator`).
5. As `cupa_migrate`: `grants_security.sql`, `grants_notifications.sql`, `grants_protective_actions.sql`, `grants_investigations.sql`, in that order.
6. Verify: `prisma migrate status`, the event functions are owned by `cupa_event_writer`, `cupa_event_writer` has no CREATE on the schema, and the two `cupa_api` privileges above are false.
7. Only then merge to `main`.

Rollback:

- Application: promote the previous deployment (`dpl_AX9kXP8v2abFUmW4SKJ2GXzd5uiG` is the current one to return to). The old code ignores the new objects.
- Database: leave the additive objects. Do not edit append-only rows. A full restore from the step 1 branch loses all writes since and needs your approval.
- If step 4 fails partway, Prisma marks the failed migration. Do not merge. Restore from the step 1 branch or resolve the failed migration, then repeat.

## 3. Live test: EVM approve to zero

Not run. Needs your approval, a disposable wallet funded with a few cents of gas, and a real browser extension.

Setup: a new disposable EVM wallet on a cheap network CUPA supports (for example Base). Give one test ERC-20 approval to any spender from that wallet. Never the primary wallet.

| Step | Action | Pass evidence |
|---|---|---|
| Ownership | Add the wallet, sign the ownership challenge in the extension | Challenge row `consumed`, connection proven |
| Preview | Open Approval Guardian | The test approval listed with token, spender, amount, network, source and read time |
| Approval | Choose revoke | Preview shows `approve(spender, 0)`, the token contract, chain ID, sender |
| Signing | Extension shows the same contract, function and spender | Screenshot of the extension prompt |
| Broadcast | Confirm in the extension | Transaction hash stored on the action |
| Confirmation | Worker verify job runs | Action `verified_succeeded`, receipt status success, canonical intent matched |
| Verification | Re-read allowance on-chain | Allowance 0 via explorer or RPC, approval no longer listed as active |

Fail: any mismatch between the preview, the extension prompt and the on-chain transaction, or a verification status other than `verified_succeeded`.

## 4. Live test: Solana delegate revocation

Not run. Needs the same approvals plus Phantom, Solflare or Backpack. The throwaway key used for the test wallet was destroyed, so this needs a new disposable wallet.

Setup: a new disposable Solana wallet with about 0.01 SOL. From it, run an SPL `Approve` to any delegate on one token account.

| Step | Action | Pass evidence |
|---|---|---|
| Ownership | Add the wallet, sign the challenge with the extension | Proof accepted with connector `wallet_standard` |
| Finding | Run security | Delegate finding on the token account |
| Construction | Choose revoke | Unsigned `Revoke` built with a fresh blockhash, owner as sole signer |
| Signing | Extension shows one Revoke instruction on the right account | Screenshot of the prompt |
| Broadcast | Approve in the extension | Signature stored |
| Confirmation | Verify job | `verified_succeeded`, intent matched via `getTransaction` |
| Re-read | Same job | `stateAfter.read = completed`, `delegate` null, `delegatedAmount` 0 |

Database tests and recorded fixtures prove the code path. They are not proof of a live transaction. A wallet passes D-1 only after this test runs with that wallet.

## 5. Post-deploy smoke test

Run after merge, against usecupa.vercel.app. Read-only except steps 6 and 7, which use a disposable account and wallet.

1. Production deployment READY, the alias points to it, the worker daemon running.
2. `GET /api/health` (or the network list) answers 200.
3. Google sign-in works. Password sign-up states that email delivery is not set up.
4. Add a watch-only EVM wallet: balances, valuation, transfers load or show unavailable with a reason.
5. Add a watch-only Solana wallet: token accounts, delegates and authorities load.
6. Run security on both: findings or unavailable checks appear, a risk assessment or "no assessment".
7. Enable monitoring on one wallet, see one run, disable it.
8. Threat Centre and notifications show the new findings.
9. Safe Trade on one known transaction per ecosystem.
10. Another account cannot read the wallet (404). A request without CSRF returns 403.
11. Runtime errors in Vercel: none new.

## 6. Scope audit of nine features

Classes: A required before release, B before branding and UI/UX, C later release, D blocked by provider or technical limit, E needs your decision.

| Feature | PRD | Implemented | Missing | Safe now | Proof of done | Class |
|---|---|---|---|---|---|---|
| Portfolio Intelligence (7.2) | FR-005 Must, FR-019 Should | Built 9 December. Combined and per-wallet valued holdings, by network and wallet, concentration (largest asset, top three, largest network, Herfindahl, insights), unpriced and unavailable shown, links to token lookup. Browser 40 of 40 with real providers | Balance changes (needs stored snapshots, a migration and a worker job). Allocation is per asset, not per asset class | Yes, read-only, 60 calls an hour per user | Done for the above. Balance changes open | A built, one item E (balance changes) |
| Token and Contract Intelligence (7.3) | FR-006 Must | Built 9 December. Lookup by network and address on all six networks. GoPlus flags, holders, pools and contract powers. On-chain: deployed code, EIP-1167, EIP-1967 and OpenZeppelin slot proxies, EIP-7702 accounts, decimals and supply (EVM), mint and freeze authorities and Token-2022 extensions (Solana). Every row names its source | Market price and market cap of a token that is not held. CUPA's own code analysis (Slither, D-6). Verified source is a GoPlus signal only | Yes, read-only, 60 calls an hour per user | Done for the above. Price and code analysis open | A built, two items D and C |
| AI Security Investigator (7.7) | FR-012 Must | Nothing | Everything | Needs model configuration | In scope since 9 December | C (model access) |
| Email notifications | FR-015 Should | Email interface with unavailable provider | Provider, templates, preferences | Yes once a provider is set | Delivery test to a test inbox | D (no provider, D-7) |
| Telegram notifications | FR-015 Should | Nothing | Bot, linking, delivery | Yes, later | Linking and delivery tests | C (D-8) |
| Transaction simulation | FR-018 Must, allows unavailable | Always reported unavailable | Provider | Yes, current honest state | Provider integration tests | D (D-11) |
| Slither | Section 9 | Image with pinned Slither, run limits, selftest (section 17) | Deploy of the new image | Built locally, not deployed | Analysis of known contracts | C (D-6) |
| WalletConnect | FR-001 via D-1 | Reown AppKit for EVM, injected wallet kept. Hidden when no project ID is set | NEXT_PUBLIC_PROJECT_ID in the host, Reown dashboard domain allow-list | Yes | Connect and sign with a real mobile wallet | C (built and browser-tested with a disposable key, not deployed) |
| Solana address reputation | 7.3, 7.6 | Reported unavailable | Provider | Yes, current honest state | Provider tests | D (no provider) |

Notes:

- Portfolio and Token and Contract Intelligence were built on 9 December after you approved them (FR-005 and FR-006 stay Must). Two PRD items inside them are not met: balance changes (7.2) and market price and market cap for a token that is not held (7.3). They need your decision before release, see below.
- The AI Investigator is in scope again (D-4 reversed, 9 December). FR-012 is a release requirement.

## 7. Completion gate

Legend: Y done, P partial, N not done, NA not applicable.

| Module | Backend | Frontend | DB | Providers | API contract | Unit | Browser | Real E2E | Failure states | Security | Docs |
|---|---|---|---|---|---|---|---|---|---|---|---|
| User access | Y | Y | Y | Google Y, email N | Y | Y | Y | Google Y in prod | Y | Y | Y |
| Wallet intelligence | Y | Y | Y | Y | Y | Y | Y | Y | Y | Y | Y |
| Portfolio | Y | Y | NA (nothing stored) | Y | Y | Y | Y | Y local | Y | Y | Y |
| Token and contract | Y | Y | NA (nothing stored) | Y | Y | Y | Y | Y local | Y | Y | Y |
| Monitoring | Y | Y | Y | Y | Y | Y | Y | Y local | Y | Y | Y |
| Threat detection and risk | Y | Y | Y | P | Y | Y | Y | Y local | Y | Y | Y |
| Approval Guardian EVM | Y | Y | Y | Y | Y | Y | Y | N | Y | Y | Y |
| Solana delegate revoke | Y | Y | Y | Y | Y | Y | Y | N | Y | Y | Y |
| Safe Trade | Y | Y | Y | P | Y | Y | Y | Y decode | Y | Y | Y |
| Threat Centre, in-app notifications | Y | Y | Y | NA | Y | Y | Y | Y local | Y | Y | Y |
| Production readiness | P | NA | P | NA | NA | NA | NA | N | NA | Y | Y |

"Y local" means verified with real providers against a local API and worker, not production.

Evidence for the two new modules (9 December, local, real CoinGecko, Alchemy and GoPlus, no production access):

- Backend unit 250 of 250 (28 new, hand-computed totals, shares and concentration). Database 4 new with the `cupa_api` role. Frontend 18 of 18, lint and build pass. Browser 40 of 40.
- Browser totals equal the API totals. API totals equal the sum of the network breakdown and the wallet breakdown within rounding. The single-wallet view equals that wallet's share of the combined view.
- Real data: a 7-wallet, 15-network portfolio (2,641 assets, 633 unpriced, 6 network reads partial, all shown). USDC on Ethereum read as an upgradeable proxy through the OpenZeppelin slot. Solana USDC freeze authority read from the chain. An EIP-7702 account is reported as not a token contract.
- Two defects found by the live runs and fixed before this evidence: the USDC proxy was missed until the OpenZeppelin slot was added, and an EIP-7702 account was reported as a clean contract.
- States: loading, API failure and no wallets (API response stubbed, marked MOCK in the suite), network failure, bad and wrong-ecosystem address, phone width.
- Re-run after the change: EVM end-to-end 36 of 36, security 13 of 13, Guardian 15 of 15.
- Not tested: production, the PostgreSQL 15 and Neon databases, a user with more than 25 wallets in the browser (the cut is covered by the unit test).

Release-critical checks still failing: production worker not confirmed, migrations not applied, no live EVM or Solana revocation, two PRD 7.2 and 7.3 items not met (balance changes, market price of a token not held). Release is not ready.

Decisions for you:

1. Balance changes (PRD 7.2): store balance snapshots from the worker (needs a migration and a retention rule, D-10), or move that bullet out of the initial release.
2. Market price and market cap for a token that is not held (PRD 7.3): add a CoinGecko token lookup, or move that bullet out.

## 8. AI Security Investigator evidence (9 December 2026, local)

Built after D-4 was reversed. Evidence from a local API, worker and database, real GoPlus and Solana RPC data for the tools. The model in these runs is a MOCK local server that deliberately lies. No real model provider has been called, because none is configured. Live model evidence is still missing and needs your configuration (EXTERNAL_DEPENDENCIES.md).

What was verified:

- Backend unit pass ( 100 database tests skip without database URLs). Frontend unit 21 of 21. Database 11 of 11 with the real `cupa_api` and `cupa_worker` roles. Frontend unit, lint and build pass.
- Browser 17 of 17 with the mock model and 15 of 15 with no model. A private key in the question is refused and not stored. The trace lists the real token lookup. The evidence panel keeps confirmed findings, potential risks and unavailable checks apart and cites its tool call. The mock model's invented address and its "completely safe" claim were removed by the guard and noted on screen.
- Security: a model calling a tool that does not exist is rejected. A model asking for another user's wallet gets a rejection and no data. Tool results reach the model wrapped as data. No investigation wrote a finding, an assessment or an action. The API role cannot update or delete an investigation. The worker role cannot create one.
- Failure and recovery: model failure before any tool marks the investigation failed. Model failure after a tool keeps the evidence and records no explanation. A run that never finishes shows as failed after 15 minutes and stops counting toward the active limit. A finished investigation is never run twice.
- No model configured: deterministic checks still run for the entities in the question, and the page says there is no written explanation.

Limits: the model step cannot be proven against a real provider yet. Question understanding is deterministic entity extraction plus model tool choice. Transaction hashes are recognised but need a lookup tool before they can be checked (not built). Search of history and deletion of investigations are not built, and retention for investigation rows follows D-10.

## 9. Transaction simulation evidence (9 December 2026, local)

Read only. Nothing was signed or sent. Real Alchemy, local API and browser.

- Solana `simulateTransaction` ran against three recorded mainnet transactions. All three failed in simulation (two instruction errors, one invalid fee account), because their accounts have moved on since. The page showed the failure, the provider message, compute units and logs. A failed simulation is a potential risk, never clean.
- EVM: `alchemy_simulateAssetChanges` returned an Alchemy internal error on Ethereum, Base, Arbitrum, Polygon and BNB for the configured key, both before and after retries. The adapter falls back to a plain call. It reported success for a 1 wei transfer and a USDC approval, and the real revert message `execution reverted: ERC20: transfer amount exceeds balance` for an impossible USDC transfer. The page says asset changes are unavailable.
- Without a sending wallet no call is made and the page says "Enter your wallet address to simulate this transaction."
- A browser run found a real defect: the route rejected the new `from` field as unknown. Fixed, with a route test.
- Backend unit tests added for the adapter (success, revert, malformed, unsupported, fallback, rate limit) and for Safe Trade. Browser 10 of 10. The old Safe Trade browser assertion about "does not simulate" was updated.
- Not verified: EVM asset change lists (needs a plan or provider that supports them), simulation of a transaction the user will sign from their own wallet.

## 10. Retention and worker heartbeat evidence (9 December 2026, local)

- Retention: 6 database tests with the real `cupa_retention` role. A dry run deletes nothing. No period means nothing is touched even with apply. Only finished jobs, expired sessions and tokens, ended rate limit windows, read notifications and finished investigations past their period are deleted, in batches. Pending, running, unexpired, unread and recent rows stay. Parent investigations wait for their follow-ups. The role is refused on findings, assessments, evidence, wallets, monitoring, protective actions and users, and cannot insert or update.
- Worker heartbeat: unit test for running, behind, stalled, unconfirmed and unknown. Not yet seen against production, where the daemon is still unconfirmed.
- Open: D-10 periods. The tool exists. The values are your decision.

## 11. Email and Telegram notification evidence (9 December 2026, local)

What was built: opt-in email and Telegram channels on top of the in-app notifications. A delivery row is queued per notification and channel, sent by the worker, retried up to three times, and recorded. A delivery failure never changes the notification or the finding. Telegram chats link through a single-use, 15 minute code that is stored only as a hash.

Evidence:
- Backend unit tests: 276 pass, 0 fail. Adapter tests use a fake fetch and are labelled MOCK. They prove request shape and error handling, not that Resend, Postmark or Telegram accept the requests.
- DB tests with the real cupa_api and cupa_worker roles: 116 pass, 0 fail across all DB files. New file covers link code single use, expiry, wrong secret, group chat refusal, one chat per account, opt-in and severity floor, retry then permanent failure, unverified email, and grants.
- Retention: delivery rows go with their read notification. Expired link codes go.
- Local HTTP run against cupa_e2e: preferences list email unavailable and Telegram available, enabling Telegram before linking returns 400, link returns a t.me URL, the webhook returns 401 for a wrong or missing secret, links on the right secret, refuses code reuse, unlink turns the channel off, anonymous link returns 401.
- Frontend: 25 unit tests pass. Lint clean.

Not verified: no real email was sent. No real Telegram message was sent. The webhook is not registered with Telegram. These need the provider key, bot token, username and webhook secret from you.

## 12. Slither contract analysis evidence (9 December 2026, local)

What was built: for verified EVM contracts the API queues a job. The worker fetches verified source from Sourcify (public, no key), installs the compiler with solc-select, runs Slither, and stores the result. Every Slither finding is a Potential risk. A contract with no verified source, a missing runtime, a compile failure or a timeout is recorded as unavailable with a reason. A run with no findings is labelled as "no detector fired", never as safe.

Evidence:
- Backend unit tests (parser, path safety, Sourcify errors, missing runtime): pass. Fetch and exec fakes are labelled MOCK.
- DB tests with the real cupa_api and cupa_worker roles: queue and reuse, 24 hour reuse, unavailable reasons, failed and stale runs, grants. Pass.
- Live run, no mocks, local machine: Sourcify returned verified WETH9 source for Ethereum. solc-select installed 0.4.19. Slither 0.11.6 returned 3 informational results. An unverified address returned unavailable (source_not_verified). Run through the API and worker on cupa_e2e: POST queued, worker completed, GET returned the stored result. Solana returned 400. Anonymous returned 401.

Superseded by section 17 for the production runtime. No browser run of the token page panel yet.

## 13. Token market data evidence (9 December 2026, local)

What was built: Token and Contract Intelligence now shows market price and market cap for tokens the user does not hold. Source is CoinGecko `/coins/{platform}/contract/{address}`, with the onchain token endpoint as fallback.

Evidence:
- Backend unit tests (5 adapter, 2 token-intel), frontend unit tests, and DB test with the real cupa_api role. Pass.
- Live CoinGecko, no mocks: USDC returned price and market cap on all six networks. An unknown token returned unavailable.
- Browser run: 9 of 9. The rate limited state used a stub labelled MOCK.

Limitations:
- Coin market cap is for the whole coin, not one chain.
- The onchain fallback has no timestamp and may lack market cap. It is labelled `dex_estimate`.
- Tokens CoinGecko does not list show unavailable.

## 14. Portfolio balance history evidence (9 December 2026, local)

What was built: daily balance snapshots per wallet network, 90 day retention, and a history view with absolute and percent change, split into balance effect and price effect.

Evidence:
- Backend unit tests: 13 pure history tests. DB tests: 12, with real cupa_api, cupa_worker and cupa_retention roles. They cover duplicates, races, partial reads, unpriced and removed assets, insufficient history and retention.
- Live: the real snapshotter stored 13 snapshots from real CoinGecko reads and skipped 12 incomplete ones. A same-day rerun made no new rows and no provider calls.
- Browser run: 13 of 13. Snapshots were real reads backdated 7 days. One wallet was seeded, labelled MOCK.

Limitations:
- Wallets with no native balance row get no snapshot. Wallets with more than 500 token holdings get a partial snapshot (section 16).
- Real multi day history accumulates over time. None exists yet in production.
- Retention runs through `scripts/retention.js --apply`. It needs a scheduler. The default is a dry run.
- "New" asset means new between snapshots, not proof of a purchase.

## 15. Investigator transaction lookup (9 December 2026, local)

What was built: the Investigator tool `lookup_transaction`. It reads one mined transaction by EVM hash or Solana signature on a named network through the existing `tx_receipt` and `solana_tx` provider reads. It reports execution status, sender, target and decoded calldata. An unlimited approval or operator grant that succeeded becomes a confirmed fact. A reverted or pending transaction never does. Not found and provider failure stay unavailable, never clean.

Evidence: 6 unit tests in `backend/tests/tx-lookup.test.js` and the 11 existing Investigator tests pass. All use scripted fakes (MOCK).

Not verified: no live run. No Alchemy key is set in this session, so the lookup has not been exercised against a real chain. Solana lookup summarises the json encoding only and does not decode instructions.

## 16. Partial balance snapshots (9 December 2026, local)

What was built: wallets with more than 500 token holdings store a PARTIAL snapshot of the first 500 rows CoinGecko returns, plus native. The snapshot records completeness, holdings discovered, holdings captured and the capture floor. Migration `20261209000004_balance_snapshot_partial` adds the columns and check constraints (the partial flag must agree with the counts). No new grants.

Rules enforced and tested: partial stored only when the sole reason is the holdings cap and CoinGecko's value order holds. A partial snapshot never feeds a portfolio total or percentage. An asset missing from a partial snapshot is not captured, never removed. An asset absent from a partial start is not new. Complete to complete behaviour is unchanged.

Evidence:
- Backend unit: 13 new tests (verdict, order check, 500 cap, floor, coverage, complete to partial, partial to complete, partial to partial, totals, merging). DB with real roles: 7 new tests (storage, counts, constraints, order and malformed rejection, history, portfolio response, grants).
- Frontend unit: 2 new tests. Lint clean.
- Live, no mocks: the real snapshotter against CoinGecko stored 8 partial snapshots (501 items, 8,536 holdings discovered on the 0xd8da... wallet) and 13 complete ones. 4 wallet networks still store nothing (no native balance row). Row order was verified live: 500 rows non-increasing by USD value.
- Browser: 14 of 14. The earlier partial snapshot is a copy of the real one with one token removed and one fake token added (MOCK), so ranked-out assets are visible.

Limitations:
- CoinGecko's value ordering is observed, not documented. A change in ordering makes snapshots fail safe (nothing stored).
- Holdings below the capture floor are unknown. A top-500 cut can move between days, so many assets show "not compared".
- A merged asset across wallets is not compared if any wallet did not capture it.
- The history table shows the 25 largest changes and 10 not-compared assets, with a button for the rest.

## 17. Slither production runtime (9 December 2026, local Docker)

What was built: `backend/Dockerfile` now has a Python 3.11 virtualenv with `slither-analyzer` 0.11.6 and `solc-select` 1.2.0, and every transitive package pinned in `docker/slither-constraints.txt`. The worker runs Slither under `timeout` and `prlimit` (150 s CPU, 3 GiB memory, 64 MiB files, 512 open files, wall clock from the job) with a reduced environment. A timeout gives `analysis_timeout`. An uninstallable compiler gives `compiler_unavailable`. Missing JSON output gives `compile_failed`. Missing source gives `source_not_verified`. All of these are unavailable checks. Every finding is a Potential risk. No finding is never reported as safe.

Evidence:
- Image built from the committed Dockerfile through the sandbox proxy (CA injected by a wrapper outside the repo). Size 1.07 GB, virtualenv 116 MB.
- `node src/modules/contract-analysis/selftest.js` inside the image: 10 of 10. It covers a real tx.origin finding, potential-only findings, a clean compile that is not proof of safety, compile failure, bad compiler version, malformed version, wall-clock timeout, memory limit and a path escape.
- Live in the image: WETH9 (compiler 0.4.19) returned `solc-version` x2 and `reentrancy-unlimited-gas`. A zero address returned `source_not_verified`.
- Backend unit: `limitedCommand` and timeout tests added.

Limitations:
- The memory limit surfaces as `compiler_unavailable` because the interpreter fails to start. It is unavailable, not clean.
- Compilers download at run time. A worker without outbound HTTPS reports `compiler_unavailable`.
- The image is large. A compiler cache volume is not set up.
- The image has not been deployed.

## 18. Account audit history (9 December 2026, local)

What was built: table `audit_log` (migration `20261209000005_audit_log`), a trigger that refuses UPDATE and TRUNCATE and refuses DELETE unless the role is `cupa_retention` and the row is older than 365 days by the database clock, grants for `cupa_api` and `cupa_worker` (SELECT, INSERT) and `cupa_retention` (SELECT, DELETE), 32 event types with allow-listed detail, `GET /v1/account/audit` with filters and keyset pagination, and Settings, Account activity. Hooks cover authentication, session, wallet, ownership, monitoring, protective actions (including the worker's verification outcome), notification configuration and the security assessment request.

Evidence:
- Backend unit: 336 pass (audit module 8, route tests 6, retention clamp). The 401 route table includes both new routes.
- DB tests with the real cupa_api, cupa_worker and cupa_retention roles: 150 pass in total, 9 new. API and worker cannot UPDATE, DELETE or TRUNCATE. The trigger stops the table owner too. Retention deletes only rows older than 365 days and a one-day request is refused by the database. Isolation between users, filters, keyset pages with no duplicates or gaps, forged cursors, no addresses or labels in detail, and size and shape constraints.
- Frontend: 43 pass. Lint clean.
- Browser against the local backend and e2e database: 14 of 14 (25 events, load more, outcome, category and date filters, empty state, phone width, other user's row never shown, user id header ignored, userId parameter refused).

Limitations:
- Recording is best effort. A failed write is logged and not retried, so an event can be missing.
- An attacker can create failed sign-in events for a known email. The login rate limit bounds this.
- Not cryptographic immutability. The table owner can disable the trigger.
- Security settings coverage is the assessment request only, because no other security setting exists.
- The production migration and grants are not applied.

## 19. Monitoring event retention (9 December 2026, local)

What was built: retention class `monitoring_event` (default 90 days, `RETENTION_MONITORING_EVENT_DAYS`, minimum 90) in the existing retention job. Migration `20261209000006_monitoring_event_retention` adds a trigger that refuses any `cupa_retention` delete of an event younger than 90 days. `grants_monitoring_retention.sql` gives that role SELECT and DELETE on `monitoring_event` only. The cleanup skips events of a wallet network that has a `monitoring.check` job pending or running. Runs are not pruned. No finding, evidence or protective action row references a monitoring event, so required protective action evidence is untouched.

Evidence (DB, real cupa_retention and cupa_api roles, 6 new tests): default and minimum, dry run counts then apply deletes only events older than 90 days in batches, an app period of one day is raised to 90, the database trigger refuses a direct young delete, events kept while a check is pending or running and released once it succeeds, the role cannot update events or delete runs, findings, evidence or protective actions, and other classes leave events alone.

Limitations:
- The 90 days run from when CUPA recorded the event, not from the on-chain time.
- A check reads back at most 30 days, so a pruned event is never read again and cannot be recorded twice.
- The production migration and grant are not applied.

## 20. D-23 risk scoring audit (9 December 2026, local, read only)

Status: audit and recommendations only. D-23 is not complete. No scoring logic, weight, threshold or runtime behaviour changed. Full report: D23_SCORING_AUDIT.md.

What was done: read the scorer, the five rule sets (50 scored factors), the assessor, the API, the interface, the investigator report and guard, notifications and the other severity users. Ran a read-only harness (`backend/scripts/d23-audit-scenarios.js`) that feeds 20 synthetic scenarios to the unchanged scorer. Queried the local e2e database read only (58 assessments from earlier live GoPlus and Alchemy runs).

Findings that matter for release:
- A score of 0 is shown as "No risk indicators in completed checks" in a green tone even when most checks were unavailable. Local data: 15 of 58 assessments score 0, two of them with 1 completed and 15 unavailable checks.
- The score omits open findings that were not re-checked in the run. Local data: a BNB wallet scored 0 with 4 open high findings, a Solana wallet scored 20 with an open medium finding.
- Correlated findings are grouped inconsistently (Solana 30 against EVM 20 for five issues of one cause, 68 against 65 for one token flagged twice).
- Provider-reported and on-chain confirmed findings with the same severity score the same, and two Solana facts carry two severities by source.
- The score breakdown is stored but not shown to the user.
- No labelled scenario set exists (PRD 8.2).

Not verified: the real-world accuracy of any flag, base rate or weight. The repository holds no labelled incident data. Local data is one test wallet set, not production.

Decision needed from you: 13 questions in section J of the report. Until they are decided, the interface wording risk in the first finding remains.

## 21. D-19 scoring v2 implementation (in progress, 9 December 2026)

Status: IMPLEMENTED AND TESTED LOCALLY. D-19 is NOT complete. Open: calibration-owner labels and approval of the expected outcomes (T27), a measured coverage distribution on real wallets, and the production migration and activation approvals.

Local evidence (9 December 2026, after the quality-gap pass): backend unit 379 pass, 0 fail. Database tests with real roles 176 pass, 0 fail. Frontend 46 pass, 0 fail, lint clean. Browser run against a local backend and a local e2e database with v2 activated locally: 24 of 24 checks pass (script kept in the session scratchpad, not in the repository). Fake providers were used for the assessor runs. No live provider check was made for D-19. The e2e database holds a local v2 activation that cannot be deleted by design.

Quality gaps closed locally (D23_SCORING_AUDIT.md section L): notification default and preserved preferences, cross-network isolation, carried-forward expiry, T01 to T27 review. T27: 30 engineering-labelled scenarios, v2 agrees in 30 of 30, v1 in 28 of 30. These labels are not calibration-owner labels and no product or security approval exists. Not closed: calibration-owner labels and approval, coverage distribution on real wallets, live-provider check, production migration and activation.

Approved decisions: D23_SCORING_AUDIT.md section K (all 13, Q3 as option b: a potential-only assessment caps at High and Critical needs a confirmed finding).

Rollout plan:
1. New migration adds `scoring_version.parameters`, the append-only `scoring_activation` history, the `v2-provisional` version and an initial activation of `v1-provisional`. Behaviour is unchanged until an activation row for v2 exists.
2. v1 stays in code and in the database. Historical assessments keep their version and load as v1. Nothing is recomputed.
3. Activation is a separate approval: an operator with a different approver runs `scripts/scoring-config.js activate`. Rollback is the same command pointing at an earlier version.
4. Production migration and activation are not part of this task and not done.

## 18. Completion sprint (9 December 2026, local only)

Nothing in this section was run against production. Nothing was pushed, merged or deployed. Mocked and local tests are not live verification.

### 18.1 Production investigator procedure (FortyTwo, DeepSeek)

Worker environment (the worker runs the investigator, not the API):
- `INVESTIGATOR_MODEL_PROVIDER=openai-compatible`
- `INVESTIGATOR_BASE_URL=https://api.fortytwo.network/v1`
- `INVESTIGATOR_MODEL=deepseek/deepseek-v4.1-flash-1017` (the `:free` variant is flagged as a startup warning)
- `INVESTIGATOR_API_KEY` (secret, host environment only)
- Optional: `INVESTIGATOR_TIMEOUT_MS`, `INVESTIGATOR_MAX_STEPS`, `INVESTIGATOR_MAX_TOKENS` (500 to 8000, default 2500)

Steps after the worker deploy:
1. Read the worker start log. The `investigator` startup diagnostic must say ready. It lists the base URL host only. A misconfigured entry names the missing or invalid variable, never a value.
2. Call `/api/health/worker`. Status must be ok, with `failedJobsLastHour` at 0.
3. Sign in with a test account, add a public wallet, open the investigator and ask one question.
4. Confirm the answer cites a scoring version and date. If the stored score is from an older version, the answer and the screen must say a new check is needed.
5. A 429 or 5xx from the provider is retried once. Other 4xx errors fail at once with no retry.

### 18.2 Notification configuration checklist

- `EMAIL_PROVIDER=resend|postmark`, `EMAIL_API_KEY`, `EMAIL_FROM` (a verified sender). All three are required together. Startup fails fast otherwise.
- `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, `TELEGRAM_WEBHOOK_SECRET` (16 to 256 characters). Register the webhook with the same secret.
- Delivery makes up to 3 attempts. Missing provider, unverified email and unlinked Telegram fail at once and are recorded with a reason.
- Unchanged by this sprint: new-account defaults and existing-user preferences. Existing rows are not rewritten.
- Live send tests need real provider accounts. Not done.

### 18.3 Wallet manual test procedure (no transactions, no signing of transactions)

Run on the preview or production site with a test wallet that holds no funds:
1. MetaMask (browser extension): Connect, approve the connection, confirm the address shows. Disconnect.
2. Phantom (EVM and Solana modes): same steps on both chains.
3. Solflare: connect, confirm the Solana address, disconnect.
4. Backpack: connect on Solana, confirm the address, disconnect.
5. WalletConnect modal on a phone wallet: scan the QR code, confirm the address, disconnect.
6. Ownership proof: sign the plain-text message only. Reject any prompt that shows a transaction.
7. Pass when each wallet shows the correct address and no wallet shows a transaction request.

Local automated evidence: 43 of 43 WalletConnect browser checks and 15 of 15 Solana wallet UI checks with a disposable key. Real extension wallets were not tested.

### 18.4 Guardians and Safe Trade review

- Code read: CUPA prepares unsigned `approve(spender, 0)` and unsigned SPL revoke only. No private key, secret key, signing or sending call exists in `protection` or `safe-trade`. Ownership proof is a plain-text signature that authorises nothing.
- Tests in `protection.test.js`, `solana-protection.test.js` and `safe-trade.test.js` pass in the full suite.
- No code change was needed.

### 18.5 D-19 scoring v2 review

- Scoring code and rules were not changed. v2 is not active in production. The migration seeds v1-provisional as active.
- New this sprint: reports and API carry `activeScoringVersion`, `isCurrentVersion` and `supersededByActiveVersion`, so older assessments are labelled instead of rewritten.
- Activation still needs T27 calibration owner approval.
- 11 December 2026: superseded by the owner's decision to run the v2 behaviour inside v1-provisional (D23_SCORING_AUDIT.md section K). No activation is needed.

### 18.6 Slither

No change. The Docker daemon is not running in this session, so the image was not rebuilt. The earlier local image evidence in section 17 stands. The worker host needs outbound HTTPS to `binaries.soliditylang.org` and Sourcify.

### 18.7 Test results

- Backend unit: 397 of 397. Backend DB: 176 of 176. Frontend: 50 of 50. Lint clean.
- All 17 migrations apply to an empty Postgres 16 database and a second deploy is a no-op.

## 19. Final completion sprint (9 December 2026, local only)

Starting point: branch `phase5-11-implementation`, HEAD `ad3e849`, working tree clean, 40 commits ahead of `origin/main` (`c96bf44`).

### 19.1 Changes in this sprint

- Investigator: new read-only tool `wallet_approvals` (token approvals and Solana delegates for the user's own wallet, allowances read on-chain). It closes the "suspicious approvals" gap. It reuses the Guardian service and reaches nothing the user cannot already reach.
- Retention: `.github/workflows/retention.yml`, manual only, dry run by default. It needs the secret `RETENTION_DATABASE_URL` (role `cupa_retention`). Nothing was run.

### 19.2 Production database

Read-only check on 9 December 2026: `/api/health/ready` returned `ready`, database `up`, 1694 ms. The earlier `database: unavailable` has cleared. The cause was never observed. Vercel env var access still returns 403, so the cause cannot be named. `/api/health/worker` still returns 404 because production runs `main`, which lacks that route. Production still has 3 migrations. The branch needs 14 more (see DEPLOYMENT.md, "Production database recovery and release runbook"). The Neon PG 18.7 migration run is not verified.

### 19.3 CoinGecko decision

Already used: token market data by contract (`/coins/{platform}/contract/{address}`), DEX derived price (`/onchain/.../tokens/{address}`), wallet balances, wallet trades and transfers. Holder distribution and pool data come from GoPlus and on-chain reads, which are the authoritative sources. OHLCV and pool discovery are not required by the PRD for security assessment. No new CoinGecko integration was added. Market data never replaces on-chain security checks.

### 19.4 Final production checklist (every step needs your explicit approval unless marked read-only)

A. Database connectivity. Read-only: `/api/health/ready`. If it fails after deploying this branch, read the `causes` field in the warn log line (`authentication_failed`, `unreachable`, `timeout`, `database_missing`, `tls_failed`, `permission_denied`).
B. Environment variables. API: `API_DATABASE_URL`, `SESSION_SECRET`, `GOOGLE_CLIENT_ID`, `ALCHEMY_API_KEY`, `COINGECKO_API_KEY`, `COINGECKO_BASE_URL`, `NEXT_PUBLIC_PROJECT_ID`. Worker: `WORKER_DATABASE_URL`, the provider keys, the `INVESTIGATOR_*` set, `EMAIL_*`, `TELEGRAM_*`.
C. Migrations and grants. Apply the 14 outstanding migrations as `cupa_migrate` in the order in DEPLOYMENT.md, then run the grants files (`npm run provision-roles`). Approval required.
D. Application deployment of this branch to Vercel. Approval required.
E. Worker deployment from `backend/Dockerfile`. Approval required.
F. FortyTwo and DeepSeek: section 18.1.
G. Slither: the worker image needs outbound HTTPS to `binaries.soliditylang.org` and Sourcify. Run `node src/modules/contract-analysis/selftest.js` in the image.
H. Reown: add the production domain to the allow-list of the CUPA Reown project in the Reown dashboard. Your action.
I. Email and Telegram: section 18.2.
J. Real wallet testing: section 18.3.
K. D-19: decided 11 December 2026. v1-provisional runs the v2 behaviour, so no activation is needed. T27 owner labels stay open as calibration evidence.
L. Final health checks: `/api/health`, `/api/health/ready`, `/api/health/worker` (status ok, `failedJobsLastHour` 0), one investigation, one monitored wallet check.

### 19.5 Preview deployment result (9 December 2026)

Preview `cupa-fj472camh-omnichatdev.vercel.app` built from `008d12c` (branch push only, not main, not promoted). The build succeeded. Every route fails at startup with `ConfigError: API_DATABASE_URL is required for the API on Vercel`. The Preview environment has no database variable, so the API fails closed by design. This is a configuration gap, not a code defect. Preview also sits behind Vercel Authentication, so unauthenticated requests get a 302. The preview did not touch any database.

To verify a preview, give the Preview environment a separate Neon branch (migrated to the 17 migrations with `cupa_migrate`) and its own `API_DATABASE_URL`, `SESSION_SECRET` and provider keys. Never point a preview at the production database: the unmigrated schema would mismatch the new code.

## 20. Live findings of 10 December 2026 (local)

- Live token investigation (USDC on Ethereum, paid DeepSeek via FortyTwo): completed in about 60 seconds with one `token_lookup` call. It reported the proxy upgrade risk as confirmed, `contract_analysis` as unavailable, and no guard notes.
- Live approvals investigation: the first run exposed a real defect. `wallet_approvals` failed with a database permission error because `cupa_worker` has SELECT only on `approval`. The mocked unit test could not catch this. Fix: the tool reads through a wrapper that stores nothing (`readOnlyApprovals`), so the worker keeps its minimal grants. The second run completed, named the networks with confirmed data and marked the others as not confirmed.
- Lesson: a worker-side tool needs a test under the worker role. Not yet added as a DB test.
- Route click-through (12 routes, 1280 and 390 px): no page errors, no failed API calls except the expected 401 before sign-in, no `undefined` or `NaN` text, no horizontal overflow.

### 20.1 Email is off at launch (10 December 2026)

Decision: no email provider at launch. `EMAIL_PROVIDER` stays `none` (the default) and no `EMAIL_*` variable is set. No sender domain is available (Resend rejects `vercel.app`). Google-only sign-in is already accepted (D-7). Email notification deliveries are recorded as failed with `email_provider_not_configured` and do not retry. In-app notifications and Telegram are unaffected. Resend and Postmark adapters stay in the code. Postmark with a single verified sender address is the option for later. This is a deliberate state, not a missing item: checklist item I covers Telegram only.

## 21. Release executed (10 December 2026)

Order followed: snapshot, owner grant, `prisma migrate deploy` (17 of 17), grants files, verification of migration state and grants, fast-forward of `main` to `a2f4e5b`, deploy check. Production health after deploy: ready (database up), worker running with 0 overdue and 0 failed jobs, signed-out auth returns 401, no error logs. Rollback path: previous Vercel deployment `dpl_5fZajfoMCrcbKTWtys3wWAai8Nob` (the old build); the database changes are additive. Open items after release: see ROADMAP.md section 7.
