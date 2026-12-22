# CUPA API Integration

## 1. Document Control

| Field | Value |
|---|---|
| Document | API Integration |
| Product | CUPA |
| Version | 0.1 |
| Status | Draft for review |
| Last updated | 2026-12-06 |
| Related documents | PRD.md (v1.2.2), AGENTS.md, ARCHITECTURE.md, SECURITY_MODEL.md, AGENT_SPECIFICATION.md |
| Purpose | Define how CUPA communicates with external services and infrastructure, and the integration contracts between CUPA and its providers. |

This document states integration requirements and contracts. No integration described here is implemented, tested or verified. Every provider named here is a candidate until it passes the evaluation in PRD 9.3 and the related open decision is resolved.

PRD.md remains the source of truth for product scope. Where this document and the PRD disagree, the PRD governs.

## 2. Integration Principles

Every external integration follows these rules.

1. **Server-side communication.** All provider calls run in the API server or the worker. The frontend never calls a provider that needs a credential. Wallet connection libraries run in the browser but receive no CUPA credential and no signing authority over CUPA (section 5.10).
2. **Credential isolation.** Provider credentials live in environment variables or an approved secrets manager (SECURITY_MODEL.md 12.1). They never reach frontend bundles, client responses, logs, error messages, documentation or screenshots.
3. **Least privilege.** Each adapter holds only the credential and scope its provider requires. No integration holds transaction-submission or signing capability on behalf of a user.
4. **Validation in both directions.** CUPA validates every outbound request before sending and every inbound response before use. Provider responses are untrusted until validated (SECURITY_MODEL.md 4.3, 4.4).
5. **Provider independence.** Core services consume normalised records, never provider-specific responses (ARCHITECTURE.md 6). Replacing a provider changes an adapter, not product logic.
6. **Explicit network coverage.** Support is recorded per provider, per network and per capability (section 7). Support for a network does not imply support for every capability on it.
7. **Evidence traceability.** Every result keeps its source, retrieval time, network, target and coverage (section 11).
8. **Failure transparency.** Failures, partial results and stale data are recorded and shown as such. They are never shown as success.
9. **No false clean results.** A failed, timed-out, unsupported or partial retrieval produces an unavailable check or a partial result. It never produces an empty result or a no-issue outcome.
10. **No unquestionable truth.** A provider verdict is an evidence input, not a final conclusion (PRD 9.3). CoinGecko is never CUPA's sole security source (PRD 9.1, AGENTS.md).

## 3. Integration Architecture

This section applies the structure in ARCHITECTURE.md sections 2, 6, 9 and 12. It adds no new component.

```
Product services (API server, worker jobs)
 -> Internal integration interface (per capability)
 -> Provider adapter (per provider, per ecosystem)
 -> Response validation
 -> Normalisation into canonical records (section 6)
 -> Security Analysis Service / other consumers
 -> PostgreSQL (check records, evidence, coverage)
```

### 3.1 Internal integration interfaces

Each capability has one internal interface, such as balance retrieval, allowance inspection, token security signals or simulation. Services call the interface. The interface selects the configured adapter for the target network. Services never name a provider directly.

### 3.2 Provider adapters

- One adapter per provider. EVM and Solana adapters stay separate (SECURITY_MODEL.md 6.3, ARCHITECTURE.md 6).
- An adapter owns authentication, request construction, timeouts, rate-limit handling and retries for its provider.
- An adapter never applies EVM assumptions to Solana, or the reverse.

### 3.3 Normalisation layer

Adapters return canonical records (section 6). Every record carries `source`, `retrievedAt` and `coverage`, as in the normalised permission record in ARCHITECTURE.md 6.

### 3.4 Response validation

Validation runs before normalisation. It checks structure, types, chain identifiers, address and transaction identifier formats, and that the response matches the requested target and network. A response that fails validation is rejected and recorded as a provider error. It is never partially trusted.

### 3.5 Evidence storage

Normalised results and check records are stored in PostgreSQL in the entities ARCHITECTURE.md 11 lists (SecurityCheck, SecurityFinding, BalanceSnapshot, Approval, Transaction, Investigation). Raw provider responses are stored only where needed as evidence, subject to retention (D-10) and the logging restrictions in section 9.

### 3.6 Error handling

Errors are converted to canonical provider error records (section 6.9) at the adapter boundary. Downstream services receive a typed failure, never a thrown provider-specific error or an empty result.

### 3.7 Logging and observability

Per PRD 13 (Observability): structured logs, error tracking, provider health monitoring and usage and cost tracking for each provider. Logs never contain credentials, full authentication headers, seed phrases or private keys (section 9.5).

## 4. Provider Registry

Status values: **Proposed** (named in the PRD, not evaluated), **Under evaluation**, **Approved** (decision resolved), **Verified** (endpoints, coverage and contract confirmed against official documentation and the actual account). CoinGecko is approved for the capabilities validated in 5.1. GoPlus is integrated for the signals verified in 5.5. Alchemy is integrated and verified live for native transfers (5.4).

| # | Category | Provider | Purpose | Dependent modules | Status | Decision |
|---|---|---|---|---|---|---|
| A1 | Market and on-chain intelligence | CoinGecko Analyst API | Token metadata, prices, valuation, market data, supported on-chain data | Portfolio Intelligence, Token and Contract Intelligence, Safe Trade Engine, AI Security Investigator | Approved for wallet balances, USD valuation, token transfers and DEX trades on all six networks. Validated live on 7 December 2026 (5.1). Other capabilities not evaluated. | D-3 |
| B1 | Blockchain connectivity | EVM RPC provider(s) | Chain state, balances, allowances, transactions, status | Wallet Intelligence, Approval Guardian, Wallet Guardian, Autonomous Response Engine | Alchemy. Approved (D-2, 8 December 2026). | D-2 |
| B2 | Blockchain connectivity | Solana RPC provider(s) | Account state, token accounts, authorities, delegates, transactions | Wallet Intelligence, Approval Guardian, Wallet Guardian | Alchemy Solana mainnet. Approved (D-2, 8 December 2026). | D-2 |
| B3 | Blockchain connectivity | Indexing and blockchain data providers | Transaction history and activity where RPC alone is insufficient | Wallet Intelligence, Wallet Guardian | Alchemy integrated for native transfers on Ethereum, Base, Arbitrum and Polygon. Verified live on 7 December 2026 (5.4). | D-2, D-18 |
| C1 | Token and contract security | GoPlus Security | Token, address and ERC-20 approval signals | Token and Contract Intelligence, Approval Guardian, Safe Trade Engine | Integrated. Verified live on 7 December 2026 (5.5). Mapping signals to findings stays open (D-6). | D-6 |
| C2 | Token and contract security | Slither | Static analysis of supported Solidity source code | Token and Contract Intelligence | Proposed | D-6 |
| D1 | Transaction simulation | Tenderly or another provider | Supported transaction simulation | Safe Trade Engine | Proposed | D-11, D-24 |
| E1 | Wallet connectivity | WalletConnect | Connecting supported EVM wallets, requesting user signatures in the user's wallet | Wallet Intelligence, Autonomous Response Engine | Proposed | D-1 |
| E2 | Wallet connectivity | Wallet Standard (no library) | Connecting Solana wallets, ownership proof, signing a Revoke in the user's wallet | Wallet Intelligence, Approval Guardian | Approved (D-1, 8 December 2026). Phantom, Solflare and Backpack unverified. | D-1, D-16 |
| F1 | Notifications | In-app notifications | Delivering incidents and alerts inside CUPA | Threat Centre and Notifications | Internal service, part of the initial release scope (PRD 14). No external provider. | D-23 |
| F2 | Notifications | Email provider | Email alerts | Threat Centre and Notifications | Proposed. Not named. | D-7 |
| F3 | Notifications | Telegram Bot API | Telegram alerts | Threat Centre and Notifications | Proposed. Inclusion is open. | D-8 |
| G1 | AI model | Model provider | Powers the AI Security Investigator | AI Security Investigator | In scope (D-4 reversed, 9 December 2026). Disabled until you supply a provider, model and key. | D-4, D-5 |

No other static-analysis or contract-security tool is proposed. One is added only through D-6 and the evaluation in PRD 9.3.

No provider in this table is assumed mandatory for the first release. Release-blocking capabilities are open (D-12).

Per-provider details (required data, expected response, networks, authentication, limitations, failure behaviour) are in section 5. Supported networks are listed as "not verified" for every provider, because no coverage has been confirmed.

## 5. Provider-Specific Integration Contracts

Every contract below is a requirement for the adapter, not a description of the provider's API. Exact endpoints, request fields, response schemas, authentication headers, rate limits and plan permissions are not stated, because none has been verified. Each is marked **requires verification** and is confirmed against official documentation and the actual account before implementation (section 15).

Common rules for every contract:

- **Retry.** Only for transient failures (timeouts, rate limits, 5xx-class outages). Bounded, with exponential backoff and jitter. Never for validation failures or authentication failures. Retries reuse the same idempotency key (section 8).
- **Rate limits.** Respect provider signals. Apply per-provider budgets and concurrency limits (section 10).
- **Timeouts.** Every request has a timeout (PRD 13). A timeout produces a provider error and, where a check depended on it, an unavailable check.
- **Unavailability.** The dependent check is recorded as unavailable with a failure reason. Other valid results are kept (SECURITY_MODEL.md 12.3).

### 5.1 CoinGecko Analyst API

Documentation: https://docs.coingecko.com/

Status: approved for the capabilities below. Validated live with the owner's key on 7 December 2026 against public addresses on all six networks. Adapter: `backend/src/modules/wallets/providers/coingecko.js`.

| Item | Requirement |
|---|---|
| Responsibility | Native and token balances, wallet holdings, USD valuation, balance timestamps, token transfers and DEX trades. Planned later and not yet evaluated: token metadata, market data, historical prices, OHLCV, WebSocket streams (PRD 9.1). Not a security verdict source. |
| Approved capabilities | `native_balance`, `token_balances` (with USD valuation and `last_updated_at`), `activity` (token transfers only), `dex_trades`. |
| Deferred | Wallet profit and loss (`/onchain/wallets/{address}/pnl`): no data timestamp, no documented method, token list stops at 100 rows. Native coin transfers: not offered by CoinGecko. |
| Endpoints | `GET /onchain/wallets/{address}/balances` (`networks`, `token_type`, `page`, `per_page` up to 100). `GET /onchain/networks/{network}/wallets/{address}/transfers`. `GET /onchain/networks/{network}/wallets/{address}/trades` (`include_anomalous=true`). History endpoints take `from` and `to` in Unix seconds and a `cursor`. |
| Authentication | Header `x-cg-pro-api-key`. Base URL `https://pro-api.coingecko.com/api/v3`, pinned in configuration. Variables `COINGECKO_API_KEY` and `COINGECKO_BASE_URL`, server-side only. The key is never placed in a URL, log, error or result. |
| Networks | All six: `ethereum`=`eth`, `base`=`base`, `bnb-smart-chain`=`bsc`, `arbitrum`=`arbitrum`, `polygon`=`polygon_pos`, `solana-mainnet`=`solana`. One network per request. EVM and Solana networks cannot share a request (400). |
| Normalised output | Amounts from `balance_raw` and `decimals`. `decimals` may be null for unidentified tokens: the raw amount is kept and marked `decimalsKnown: false`. USD price and value are kept in a separate `valuation` field. Trades keep pool, DEX, tokens, decimal amounts, USD prices, volume and `is_anomalous`. |
| Validation | Returned address and network must match the request. A native balance is returned only from a native balance row. A missing row, a missing network or a malformed row is unavailable, never zero. |
| Evidence | Provider, retrieval time and CoinGecko `last_updated_at` per network. The trade anomaly flag is external evidence and never sets a CUPA finding or risk score. |
| Errors | 401 and 403: `auth_failed`. 429: `rate_limited`, honouring `Retry-After`. 408 and timeouts: `timeout`. 5xx and network failures: one retry, then `outage`. 400 for an unknown network: `unsupported_network`. Other 400s, including an expired cursor, and unreadable bodies: `invalid_response`. |
| Rate limits | Owner's plan per `/key`: 500 requests per minute, 500,000 monthly credits. About one credit per call was observed. Failed calls count toward the per-minute limit. |
| Caching | None yet. See the operational requirements below. |
| Unavailability | Valuation is shown as unavailable, not zero. Security checks never depend on CoinGecko alone. |

Limitations:

- Token transfers do not include native coin transfers. Activity results are always partial (`native_transfers_not_covered`). CUPA does not claim full wallet activity coverage.
- Token balances are read up to five pages of 100. Above 500 holdings on a network the result is partial, with `holdingsStatus`, `holdingsReported` and `holdingsReturned` returned so it is never shown as a complete portfolio.
- PnL is deferred.
- Each history request covers one window of at most 30 days, 7 days by default. Longer history needs separate windows. Data older than a year was returned in testing.
- Data freshness depends on CoinGecko's `last_updated_at`. Without a valid timestamp a balance is returned with `freshness: unknown` and marked partial, never as current.
- A token repeated across balance pages is dropped (`duplicateRows`) and the list is marked partial.
- Token identity for de-duplication is the contract address compared case-insensitively on EVM networks, and the mint address compared exactly on Solana.
- Every transfer must involve the wallet on the side its direction names (`to` for `in`, `from` for `out`), as CoinGecko documents for `direction`. Other transfers are dropped, counted in `unrelatedRows`, listed as `unrelated_rows_skipped`, and the window is not marked complete.
- Trades: CoinGecko documents `tx_from_address` as the transaction sender. It does not document that this address must match the queried wallet, so a trade sent through a relayer or smart wallet can be valid. CUPA keeps every valid trade, preserves the sender as `txFrom`, and sets `walletRole` to `tx_sender` when the sender matches the wallet (case-insensitive on EVM, exact on Solana) or `unconfirmed` when it does not. `unconfirmed` is not treated as unrelated. `walletRole` is provider evidence only. It does not establish ownership or transaction authorization and never sets a CUPA finding or risk score.
- A successful empty history window means no activity was found in that window only.

History query parameters for `GET /api/v1/wallets/:id/activity` and `GET /api/v1/wallets/:id/trades`:

- Accepted: `from` and `to` (ISO 8601 date and time, given together), `network` (one selected network id) and `cursor`.
- With no window the last 7 days are used. The window used is returned with each network's result.
- `from` must be before `to`, the window cannot exceed 30 days, and `to` cannot be in the future.
- `cursor` is the opaque value returned per network. It cannot be combined with `from`, `to` or `network`, and only works for the same wallet, capability, network and window it was issued for.
- Any other query parameter is rejected with 400 `UNSUPPORTED_FIELD`. Before CoinGecko, `/activity` ignored query parameters.
- A network the wallet does not monitor returns 404.

Token market data (9 December, `token_market` capability). Used by Token and Contract Intelligence for tokens the user does not hold.

- Primary: `GET /coins/{platform}/contract/{address}` gives price, market cap, rank and `last_updated`. Platforms: `ethereum`, `base`, `binance-smart-chain`, `arbitrum-one`, `polygon-pos`, `solana`.
- Fallback: `GET /onchain/networks/{network}/tokens/{address}` gives a DEX derived `price_usd`, `market_cap_usd` (may be null) and `fdv_usd`. It has no timestamp. The result is labelled `dex_estimate`.
- Live coverage verified on 9 December 2026 for all six networks with USDC. An unknown token returns 404 on both endpoints and is shown as unavailable.
- The coin market cap is for the whole coin, not per chain. USDC shows about $69.5B on every chain except BNB Smart Chain, which uses a bridged coin at about $1.49B.
- A zero price or zero market cap is treated as missing, never shown as zero.
- Plan per `/key`: 500 requests per minute, 500,000 monthly credits. Results are cached 60 seconds per network and address, with in-flight de-duplication. Failures are not cached.
- Output shows the source, the price source, the provider update time and the retrieval time.

Balance snapshots (9 December). The daily job `portfolio.snapshot.schedule` enqueues `portfolio.snapshot` per monitored wallet network. It reuses the `native_balance` and `token_balances` reads.

- One snapshot per wallet network per UTC day. A same-day rerun makes no provider call and no new row.
- A snapshot is stored when both reads are complete, or as PARTIAL when the token read is partial only because the wallet has more holdings than the 500 one read returns. Any other partial read (malformed or repeated rows, unknown timestamp, rows out of value order) stores nothing. A failed read retries (3 attempts).
- Partial selection method: the 500 non-native rows CoinGecko returns first, plus the native coin. CoinGecko returns rows by USD value, highest first. This was observed on 9 December 2026 on a wallet with 8,535 holdings and is not documented by CoinGecko, so CUPA checks the order on every read and stores nothing if it is broken. Unpriced rows must come after priced ones.
- A snapshot records `completeness` (`complete` or `partial`), `holdingsDiscovered` (native included), `holdingsCaptured` and `captureFloorUsd` (the smallest priced value captured). Holdings below the floor may be missing.
- Comparison rules: absence counts only when the snapshot lacking the asset is complete. Present at start and absent from a partial end is `not_comparable` (`not_captured_end`), never removed. Absent from a partial start and present at end is `not_comparable` (`not_captured_start`), never new. Native coin is read separately and is always comparable. Assets in both snapshots get normal balance and price effects.
- Portfolio totals and percentages use networks whose two snapshots are both complete (`totals.scope: complete_networks_only`). Partial networks appear in `changes.partial` as compared assets only, marked not a portfolio total. With no complete network, `totals` is null.
- Wallets with no native balance row get no snapshot. In local testing 21 of 25 wallet networks stored one: 13 complete and 8 partial.
- Endpoint: `GET /v1/portfolio/history?days=1|7|30|90&walletId=`. It returns changes, per network coverage and snapshot timestamps.

### Wallet security assessment (D-19, additive)

`GET /v1/wallets/:id/security` keeps every existing field. For each network it adds, alongside `assessment`: `assessment.state` (`findings`, `no_indicators_full`, `no_indicators_partial`, `no_indicators_unknown_coverage` for assessments made before coverage was recorded), `assessment.atLeast` (true when coverage is not full), `assessment.coverage` (domains, tokens checked and skipped, not applicable areas, level), `assessment.contributions` (group, factor, severity, class, points, evidence time, carried forward flag, expired flag), `assessment.scoringVersion`, `assessment.engine`, `assessment.coverageNote`, `assessment.expiredContributions` and `assessment.capApplied`. `unavailableChecks` no longer lists structurally unsupported checks. They appear in `notApplicableChecks`. A v1 assessment loads unchanged and shows `engine` v1.

### Account audit history

- Endpoints: `GET /v1/account/audit` and `GET /v1/account/audit/types`. Verified users only. Read only. Rate limit `audit_user` (120 an hour). `Cache-Control: no-store`.
- Query: `category`, `action`, `outcome` (`success`, `failure`, `refused`), `from`, `to` (ISO 8601), `cursor`, `limit` (1 to 100, default 25). Unknown parameters and any user id parameter return 400. The user is always the signed-in user.
- Response: `items` (id, occurredAt, action, label, category, categoryLabel, actorType, outcome, resource, detail, isModelGenerated), `nextCursor`, `retentionDays` (365). Pages are keyset, newest first. Actor and subject ids are never returned.
- Event groups: authentication (`auth.*`), session (`session.signed_out`), wallet (`wallet.added`, `label_changed`, `networks_added`, `network_deselected`, `disconnected`, `removed`), ownership (`ownership.challenge_issued`, `verified`, `verification_failed`), monitoring (`monitoring.enabled`, `disabled`), protective action (`prepared`, `presented`, `submission_recorded`, `rejected`, `cancelled`, `verified`, `failed`), notification (preferences, Telegram link started, linked, unlinked) and security settings (`security.assessment_requested`).
- Each event stores type, actor type, actor id, timestamp, target type and id, outcome and a small detail object. Detail keys are allow-listed per event type. Addresses, labels, emails, tokens, signatures and secrets are never stored. A transaction hash is stored only as `txHash` on protective action events.
- Storage: table `audit_log`. A trigger refuses every UPDATE and TRUNCATE. Only `cupa_retention` may DELETE, and only rows older than 365 days (checked by the database clock). This guards against application faults. It is not cryptographic immutability, because the table owner can disable triggers.
- Recording is best effort. A failed write is logged and never blocks the action, so an event can be missing. The page says so.
- Value change splits into a balance effect (amount change at the start price) and a price effect (end amount times price change). Missing price or unknown decimals makes the USD effect unavailable. The raw change still shows.
- Fewer than two usable snapshots gives unavailable (`insufficient_history`), never zero.
- Snapshots are kept 90 days.

Outstanding operational requirements before scale:

- Shared rate limiting across serverless instances. The `Retry-After` cooldown applies only within one instance.
- Provider response caching.
- Credit-budget monitoring. One balance request on a six-network wallet costs 12 to 36 calls.
- Native transfer coverage: served by Alchemy (5.4), not CoinGecko.

### 5.2 EVM RPC providers

| Item | Requirement |
|---|---|
| Responsibility | Chain ID, native and token balances, allowance reads, transaction data and receipts, contract code presence, transaction status tracking. |
| Request | Network, address or transaction hash, block reference where needed. Read calls only. No CUPA-held signing key. Provider and method support: requires verification. |
| Validation | Returned chain ID matches the configured network. Address and hash formats valid. Block numbers and timestamps present. Response matches the requested target. |
| Normalised output | Address (6.3), token (6.4), transaction (6.5), approval (6.6) records. |
| Evidence | Provider, network, block reference, retrieval time. |
| Errors | Chain ID mismatch, node out of sync, rate limit, timeout, malformed response, method not supported. |
| Unavailability | Affected checks unavailable. Monitoring status for the wallet and network set to degraded or unavailable (SECURITY_MODEL.md 13.2). Never reported as "no activity". |
| Authentication | Provider key or authenticated URL, server-side only. |
| Networks | Target networks: Ethereum, Base, BNB Smart Chain, Arbitrum, Polygon (PRD 6). Provider coverage: not verified (D-2). |

Transaction broadcast is outside this contract. The user's wallet submits any signed transaction. CUPA reads status afterwards (section 5.10, SECURITY_MODEL.md 9).

### 5.3 Solana RPC providers

| Item | Requirement |
|---|---|
| Responsibility | SOL and token balances, token accounts, token program and extensions, mint and freeze authority, delegates, transaction history and status. |
| Request | Public key, mint or signature. Read calls only. Method support: requires verification. |
| Validation | Public key format, account owner program, token program identity, signature format, commitment level recorded. |
| Normalised output | Address, token, transaction and approval records (`kind`: `delegate` or `authority`). |
| Evidence | Provider, slot or commitment reference, retrieval time. |
| Errors | Invalid account, unsupported program, rate limit, timeout, malformed response. |
| Unavailability | As 5.2. |
| Authentication | Server-side only. |
| Networks | Solana Mainnet (PRD 6). Provider: Alchemy Solana RPC (D-2, Solana part). |

Implemented with Alchemy and verified live on 8 December 2026:

- `getTokenAccountsByOwner` for both token programs (`Tokenkeg…`, `TokenzQd…`) at `finalized`, `jsonParsed`, in one batch. If either program's read fails, the whole read is unavailable: a partial list could hide a delegate.
- `getMultipleAccounts` for the mints (up to 100 per call): mint and freeze authority, and the Token-2022 extensions `permanentDelegate`, `transferHook`, `transferFeeConfig`, `mintCloseAuthority`, `defaultAccountState` and `pausableConfig`.
- `getTransaction` and `getBlock` with `maxSupportedTransactionVersion: 1`. Mainnet now carries version 1 transactions, and a request that allows only version 0 fails on them.
- `getMultipleAccounts` for address lookup tables (Safe Trade), `getLatestBlockhash` and `getBlockHeight` (protective actions).

Delegates and on-chain authorities are confirmed findings, because they are read from the chain, not reported by a provider. The only Solana protective action is SPL Token or Token-2022 `Revoke` on one token account (D-16). A permanent delegate is set on the mint and cannot be revoked by the holder; CUPA says so. Freeze authority and the other mint authorities belong to the issuer, so there is no action for them.

### 5.4 Indexing and blockchain data providers

| Item | Requirement |
|---|---|
| Responsibility | Transaction history, token transfers and wallet activity where RPC alone is not enough, and data for the monitoring baseline in PRD 7.6. |
| Request | Address, network, time or block range, cursor. Requires verification. |
| Validation | Network and address match. Pagination completeness tracked. Index lag recorded. |
| Normalised output | Transaction records with coverage `complete` or `partial`. |
| Evidence | Provider, index height or lag where available, retrieval time. |
| Errors | Incomplete indexing, lag, pagination failure, rate limit, timeout. |
| Unavailability | Incomplete history is marked partial. Gaps set monitoring to degraded, or unavailable if no provider can serve the network (DATABASE_SCHEMA.md 6.2). Never reported as "no events". |
| Networks | Not verified. Whether indexing is needed per network, and whether monitoring uses subscriptions, indexed data or polling, is open (D-2, D-18). |

**Alchemy (native transfers).** Adapter: `backend/src/modules/wallets/providers/alchemy.js`. Route: `GET /api/v1/wallets/:id/native-transfers` (same window and cursor rules as activity).

- Method `alchemy_getAssetTransfers`, JSON-RPC POST to `https://{eth|base|arb|polygon}-mainnet.g.alchemy.com/v2`, key in `Authorization: Bearer` (verified live), never in the URL. Categories `external`, plus `internal` where documented (Ethereum, Base, Polygon). Newest first, `withMetadata` for block timestamps, 100 per page and direction.
- Networks: Ethereum, Base, Arbitrum, Polygon, BNB Smart Chain. On BNB Smart Chain, block timestamps and internal transfers were verified live on 7 December 2026. Solana: SOL balance changes of the wallet account, one per transaction, from `getSignaturesForAddress` (50 per page, `before` cursor) and batched `getTransaction`. Amounts are exact lamport deltas from `meta.preBalances` and `meta.postBalances`. They include fees the wallet paid and rent, so items have `kind: balance_change`, `feePaid` and `failed`, with no counterparty. Verified live on 7 December 2026: amounts and slot times match independent reads.
- Amounts come from `rawContract.value` (raw hex, exact), never from the float `value`.
- Partial when: more pages remain, rows were malformed or unrelated, or internal transfers are not covered (Arbitrum, always partial). Alchemy does not index internal transfers on Arbitrum. Covering them would need a trace call per transaction, which costs far more compute units, so the gap is reported instead.
- BNB Smart Chain verified live: 2,000 transfers over 10 pages for a busy address, no duplicates, all inside the window.
- Errors: HTTP 429 or JSON-RPC 429 is `rate_limited` with a per-network cooldown; 401 and 403 `auth_failed`; 5xx retried once then `outage`; JSON-RPC -32601 `unsupported_network`; other JSON-RPC errors `invalid_response`.
- Verified live on 7 December 2026 on all five EVM networks: hosts and chain IDs, Bearer header auth, block timestamps against `eth_getBlockByNumber`, exact amounts against `eth_getTransactionByHash`, page keys (167 transfers over two pages on Ethereum, no duplicates) and window filtering. `internal` transfers were seen live on Ethereum and Base. Polygon accepts the `internal` category, but no internal transfer was seen in the test window. Rate limits, the 429 path and plan limits were not triggered live; they are covered by mocked tests. Documented cost: 120 compute units per call, throughput account-wide.
- Page order: newest first within a page. A later page can hold a transfer newer than the oldest item of an earlier page in the other direction (sent and received are paged separately).

Transaction lookup (Investigator tool `lookup_transaction`) uses `eth_getTransactionByHash` with `eth_getTransactionReceipt` on EVM networks and `getTransaction` (finalized, json encoding) on Solana. No new endpoint or credential. A missing transaction is `not_found`. A provider failure is `unavailable` with a reason.

### 5.5 GoPlus Security

| Item | Requirement |
|---|---|
| Responsibility | Supported token and contract security signals (PRD 9.3). |
| Request | Network and token or contract address. Endpoint and parameters: requires verification. |
| Validation | Returned network and address match. Each signal is recognised by the adapter. Unrecognised signals are recorded, not interpreted. |
| Normalised output | External security signal records attached to a check record (6.7). Mapping a signal to a finding is the Security Analysis Service's job, not the adapter's. |
| Evidence | Provider, signal name, raw value, retrieval time. |
| Errors | Unsupported network or token, missing data, rate limit, timeout, invalid response. |
| Unavailability | Dependent check unavailable. A missing signal is never read as "no risk". |
| Authentication | Requirement: requires verification. Server-side only. |
| Networks | Not verified (D-6). |

A GoPlus signal is an evidence input. It can support a confirmed finding or a potential risk only through a deterministic check rule.

**Verified contract (7 December 2026, live calls and docs.gopluslabs.io).** Adapter: `backend/src/modules/wallets/providers/goplus.js`.

| Check | Endpoint | Networks | CUPA route |
|---|---|---|---|
| Token security | `GET /api/v1/token_security/{chainId}?contract_addresses=` and `GET /api/v1/solana/token_security?contract_addresses=` | All six | `GET /api/v1/tokens/:networkId/:address/security` |
| Token and contract lookup (GoPlus half) | Same two endpoints, plus the `holders`, `dex` and capability fields they return | All six | `GET /api/v1/tokens/:networkId/:address` |
| Address security | `GET /api/v1/address_security/{address}?chain_id=` | Five EVM networks. Solana answered `5000 system error` during verification, so it is not claimed. | `GET /api/v1/wallets/:id/address-security` |
| ERC-20 approvals | `GET /api/v2/token_approval_security/{chainId}?addresses=` | Five EVM networks. No Solana endpoint. | `GET /api/v1/wallets/:id/approvals` |

- Base URL `https://api.gopluslabs.io/api`. No key needed. An access token (`POST /api/v1/token`, `sha1(app_key + time + app_secret)`, `Authorization: Bearer`) is optional: set `GOPLUS_APP_KEY` and `GOPLUS_APP_SECRET` together to use it. The token is cached until shortly before expiry. If the token call fails, calls continue keyless. Only the keyless path was verified live. GoPlus does not document rate limits.
- Envelope `{ code, message, result }`. Code 1 success. Code 2018 and 2022 unsupported chain. Code 2 (partial data, GoPlus still indexing the address) is `partial_response`, shown as unavailable with reason `missing_data` and not retried at once; the next scheduled check asks again. Code 5000 and any other code are `outage`. HTTP 429 or code 4029 is `rate_limited` with a cooldown.
- Signals are reported raw: `"1"` true, `"0"` false, anything else or absent `null` (unknown). Unrecognised fields are kept raw. No score, no finding.
- An empty token result means GoPlus has no data: `missing_data`, never clean. A result for a different address or chain is `invalid_response`.
- Approvals are always `partial` (`provider_index_not_verified`): GoPlus's index is not an on-chain allowance read. An empty list means GoPlus reported none, not that none exist. Amounts are kept as GoPlus reports them (`amountAsReported`, can be `Unlimited`).
- Live observation: GoPlus flagged a known externally owned address as `contract_address` on three chains. Signals are evidence, not facts.

### 5.6 Slither

| Item | Requirement |
|---|---|
| Responsibility | Static analysis of supported Solidity source code (PRD 9.3). |
| Request | Verified Solidity source and compiler settings. How source is obtained: requires verification. |
| Execution | Runs as a worker job inside the backend Docker image (Python 3.11 virtualenv, pinned `slither-analyzer` 0.11.6 and `solc-select` 1.2.0). Each run is wrapped in `timeout` and `prlimit` (150 s CPU, 3 GiB memory, 64 MiB files, 512 open files) with a reduced environment. Compilers are downloaded at run time. Contract source is untrusted input. Whether Slither is used at all depends on D-6. |
| Validation | Tool version recorded. Output parsed against the expected report structure for that version. |
| Normalised output | Static-analysis results attached to a check record. Detector output maps to potential risks unless a deterministic rule confirms the issue. |
| Evidence | Tool version, detector, location, source hash, run time. |
| Errors | Source unavailable or unverified, compilation failure, unsupported compiler, timeout. |
| Unavailability | Unverified or uncompilable source produces an unavailable check, not a clean result. |
| Networks | Applies to EVM contracts with verified Solidity source only. Not applicable to Solana programs. |

### 5.7 Transaction simulation (Tenderly or alternative)

| Item | Requirement |
|---|---|
| Responsibility | Simulating supported EVM transactions to estimate effects before signing (PRD 7.5, 9.3). |
| Request | Network, sender, target, calldata, value, block reference. How transactions reach CUPA is open (D-21). Exact request: requires verification. |
| Validation | Network matches. Simulated transaction matches the submitted one. Result status present. |
| Normalised output | Simulation result record (6.8). |
| Evidence | Provider, network, block reference, input hash, retrieval time. |
| Errors | Unsupported network, simulation failure, timeout, rate limit, invalid response. |
| Unavailability | Where no selected provider covers a network or transaction, simulation is an unavailable check (D-24 governs whether that blocks release). A simulation failure is never shown as "simulation passed". |
| Interpretation | A simulation result is evidence of simulated behaviour only. It does not guarantee the outcome of the real transaction (PRD 7.5). |
| Authentication | Server-side only. Requires verification. |
| Networks | Not verified (D-11). |

Simulation never sends a transaction to a live network. Safe Trade remains analysis-only while D-14 and D-21 are open. CUPA does not construct swap or trade transactions under this contract.

### 5.8 WalletConnect

| Item | Requirement |
|---|---|
| Responsibility | Connecting supported EVM wallets, establishing the connected address, and carrying a prepared unsigned revocation to the user's wallet for review and signing. |
| Data sent | The prepared unsigned transaction, only after the protected-action preparation checks (SECURITY_MODEL.md 9.3). |
| Data received | Connected address, chain, and the transaction hash if the user signs and the wallet submits. |
| Validation | Connected address and chain match the wallet record. Returned hash is checked on-chain before any status update. |
| Authority | The user's wallet signs and submits. CUPA never signs, submits or holds keys. CUPA never requests seed phrases or private keys. |
| Authentication | The Reown project ID (NEXT_PUBLIC_PROJECT_ID) is public browser configuration. It identifies the app to the relay, is limited by the dashboard domain allow-list, and grants no signing authority. It is never a CUPA provider credential. |
| Errors | User rejection, session expiry, chain mismatch, wallet unsupported. A rejection is recorded as the owner's decision. It is never retried automatically. |
| Networks | Ethereum, Base, Arbitrum, Polygon and BNB Smart Chain. The wallet's approved chains are read from the session. A wallet that approves none of them is refused before anything is signed. Only EOA wallets work: the server recovers the signer with ecrecover, so smart-contract wallets (EIP-1271) fail closed. |

Watch-only addresses never use this integration. They cannot start protective actions.

### 5.9 Solana wallets (Wallet Standard)

| Item | Requirement |
|---|---|
| Responsibility | Connecting the user's Solana wallet, proving ownership and handing it an unsigned Revoke. |
| Implementation | The Wallet Standard discovery events (`wallet-standard:app-ready`, `wallet-standard:register-wallet`) in the browser, with no extra dependency (`frontend/src/lib/solana-wallet.js`). A wallet is offered only if it supports `solana:mainnet`, `standard:connect`, `solana:signMessage` and `solana:signAndSendTransaction`. |
| Data sent | The challenge text to sign (`solana:signMessage`), and the unsigned Revoke transaction (`solana:signAndSendTransaction`, chain `solana:mainnet`). CUPA never receives a key or a signed transaction; it receives the message signature and the transaction signature. |
| Validation | Public key format and match with the wallet record. ed25519 verification of the message signature on the server. The landed transaction is compared with the prepared intent from `getTransaction` (ComputeBudget instructions allowed, any other extra instruction is a mismatch). |
| Authority | As 5.8. |
| Errors | User rejection, wallet unsupported, disconnection, blockhash expiry (`lastValidBlockHeight`). |
| Networks | Solana Mainnet. Wallet support: any Wallet Standard wallet. Not yet tested with a real wallet extension (no browser wallet in the test environment). |

PRD assumption A-6 says Solana actions are limited by what the adapter and program support.

### 5.10 Wallet connection security boundary

Both wallet integrations run in the browser. They hold no CUPA credential. The wallet always shows the action to the user, and the user approves or rejects. Every protected action follows the 10-step lifecycle in SECURITY_MODEL.md 9.2. The only approved prepared action is EVM approval revocation (SECURITY_MODEL.md 9.1).

Wallets can sign in to CUPA (D-9, amended 12 December 2026): the wallet signs a plain-text message issued by the API, and nothing is sent on-chain. Apart from that message, wallet integrations request the public address only.

### 5.11 In-app notifications

| Item | Requirement |
|---|---|
| Responsibility | Delivering new and materially changed incidents inside CUPA (ARCHITECTURE.md 9). |
| Contract | Internal. Notification record (ARCHITECTURE.md 11) with recipient, incident, channel, delivery status, timestamp. |
| Deduplication | Notifications follow incident deduplication (FR-022). Retries never send duplicates. |
| Trigger rules | What counts as relevant activity is open (D-23). |

### 5.12 Email provider

| Item | Requirement |
|---|---|
| Responsibility | Email alerts, where included. Account emails: verification, password reset, and the notice sent when someone registers with an email that already has an account. |
| Status | Provider not named (D-7). No adapter is built before D-7 is resolved. The backend has a provider interface (`backend/src/modules/auth/email.js`) whose only implementation, `none`, sends nothing and reports delivery as unavailable. |
| Data sent | Minimum alert content. No secrets, keys or seed phrases. Alert content, including whether wallet addresses appear, follows PRD 10.3 and is defined once D-7 is resolved. |
| Errors | Delivery failure recorded on the Notification record and visible to the user. |
| Authentication | Server-side only. Requires verification. |

### 5.13 Telegram Bot API

| Item | Requirement |
|---|---|
| Responsibility | Telegram alerts, if included. |
| Status | Inclusion is open (D-8). No adapter is built before D-8 is resolved. |
| Data sent | As 5.12. |
| Security | Bot token server-side only. Messages from Telegram users are untrusted input and are never treated as instructions. |
| Errors | As 5.12. |

### 5.14 Google OpenID Connect

| Item | Value |
|---|---|
| Purpose | Sign-in and account linking (D-9) |
| Endpoints | `accounts.google.com/o/oauth2/v2/auth`, `oauth2.googleapis.com/token`, `www.googleapis.com/oauth2/v3/certs` |
| Flow | Authorization Code with PKCE (S256), state and nonce, scopes `openid email profile` |
| Validation | ID token checked on the backend: RS256 signature, `iss`, `aud`, `azp`, `exp`, `iat`, `nonce`, `email_verified` |
| Keys | Cached for Google's `max-age`. An unknown key ID triggers one refetch. |
| Credentials | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, server-side only. Set for Production, verified live on 7 December 2026. Not set for Preview. |
| Failure | Network failure or an invalid response ends the sign-in with an error. No account is created or changed. |
| Data stored | Google subject, email at link time, link and unlink times. No Google access or refresh token is stored. |

## 6. Canonical Integration Data Contracts

These are conceptual contracts. Field names are illustrative and match the style of ARCHITECTURE.md 6. The Prisma schema belongs in DATABASE_SCHEMA.md.

### 6.1 Layers of data

| Layer | What it is | Can it be shown as a finding? |
|---|---|---|
| Raw provider response | Exactly what the provider returned | No |
| Normalised internal result | Validated canonical record from an adapter | No |
| Check record | One deterministic check run: status `completed` or `unavailable`, outcome if completed | Only through its outcome |
| Security finding | A `confirmed_finding` or `potential_risk` outcome shown to the user | Yes |
| Check outcome `no_issue_detected` | A completed check that found nothing | No. Counts toward completed checks only. |
| Stored evidence | The references and data a check rests on | Shown as supporting evidence |

User-facing classes are exactly three: confirmed finding, potential risk, unavailable check (PRD 8.3). `no_issue_detected` is not a fourth class.

### 6.2 Provider metadata

```
{ providerId, category, adapterVersion, status,   // proposed | under_evaluation | approved | verified
  decisionRef }                                   // e.g. "D-3"
```

### 6.3 Network and address references

```
Network: { networkId, ecosystem,                  // "evm" | "solana"
           chainId,                               // EVM only
           nativeCurrency, capabilities[] }       // see section 7
Address: { networkId, ecosystem, address, accessType }  // "connected" | "watch_only"
```

Addresses are public addresses only.

### 6.4 Token and contract information

```
{ networkId, address, symbol, name, decimals,
  isContract, sourceVerified,
  source, retrievedAt, coverage }
```

### 6.5 Transaction information

```
{ networkId, hash, from, to, value, status, blockRef, timestamp,
  source, retrievedAt, coverage }
```

### 6.6 Approval information

As ARCHITECTURE.md 6:

```
{ network, ecosystem, owner, asset, spender,
  kind,                       // "allowance" | "delegate" | "authority"
  amount, isUnlimited,
  source, retrievedAt, coverage }
```

### 6.7 Security check result

As ARCHITECTURE.md 7.1 and SECURITY_MODEL.md 7.5:

```
{ checkId, checkVersion, checkType, networkId, target,
  status,                     // "completed" | "unavailable"
  outcome,                    // completed only: "confirmed_finding" | "potential_risk" | "no_issue_detected"
  evidenceRefs[], sources[], retrievedAt, freshness,
  confidence, failureReason } // failureReason when unavailable
```

### 6.8 Simulation result

```
{ networkId, inputHash, provider, blockRef,
  status,                     // "simulated" | "reverted" | "unavailable"
  effects[], failureReason, retrievedAt }
```

A `reverted` simulation is a result. An `unavailable` simulation is an unavailable check.

### 6.9 Provider error

```
{ providerId, networkId, operation,
  errorType,                  // timeout | rate_limited | auth_failed | invalid_response
                              // | unsupported_network | unsupported_asset | missing_data
                              // | stale_data | partial_response | outage
  retryable, attempt, occurredAt, safeMessage }
```

`safeMessage` contains no credential, header or raw secret.

### 6.9.1 Error mapping to check outcomes

Every provider error maps to exactly one `unavailable_reason` (DATABASE_SCHEMA.md 8.3). The mapping is deterministic. A check that ends in any of these errors is stored `unavailable`, never `completed`, and never as a clean result.

| `errorType` | `unavailable_reason` | Meaning | Retryable | Monitoring coverage effect | User-visible notification |
|---|---|---|---|---|---|
| `timeout` | `provider_timeout` | No response within the limit | Yes, with backoff (8.1) | If retries are exhausted in a monitoring run: `degraded`, or `unavailable` if no provider served the run | No per-error notification. Shown as unavailable check and monitoring status. |
| `rate_limited` | `rate_limited` | Provider refused for quota | Yes, deferred to the queue | Same as `timeout` | Same as `timeout` |
| `auth_failed` | `provider_error` | Credential rejected or plan restriction | No. Operators alerted. | Same as `timeout` | No user notification. Operator alert only. |
| `outage` | `provider_error` | Provider down or returning server errors | Yes, with backoff | Same as `timeout` | Same as `timeout` |
| `invalid_response` | `invalid_response` | Response failed validation (3.4) | No, unless the provider documents it as transient | Same as `timeout` | Same as `timeout` |
| `unsupported_network` | `unsupported_network` | Provider does not serve the network | No | If no provider serves it: `unsupported` | Shown as unavailable check with reason |
| `unsupported_asset` | `unsupported_asset` | Provider does not cover the asset | No | None for the network; the check is unavailable | Shown as unavailable check with reason |
| `missing_data` | `missing_data` | Required fields absent | No. Missing fields recorded. | `degraded` | Same as `timeout` |
| `stale_data` | `stale_data` | Data older than its freshness limit | No. Next scheduled run fetches again. | `degraded` | Shown as stale, never as current |
| `partial_response` | `incomplete_indexing` for history and indexing operations (5.4); `missing_data` otherwise | Only part of the requested data returned | No for the returned part; the missing part follows its own error | `degraded` | Partial result shown as partial |
| any other or untyped error | `provider_error` | Not classified | No automatic retry beyond the job's attempts | Same as `timeout` | Same as `timeout` |

A capability that is `unsupported` or `unverified` in the coverage matrix (7.1) is not a provider error. It produces an unavailable check with `unsupported_capability`. Whether a monitoring status change creates a user notification is open (D-23). The coverage effects follow the status assignment rules in DATABASE_SCHEMA.md 6.2.

### 6.10 Evidence record

```
{ evidenceId, checkId, providerId, sourceType,    // provider | rpc | static_analysis | simulation | internal
  networkId, target, retrievedAt, dataTimestamp, freshness,
  contentRef, contentHash }
```

### 6.11 Submitted transaction for verification

The verification worker retrieves the submitted transaction and its receipt through the EVM RPC adapter (5.2) and builds two outputs. Provider objects are never hashed.

- **Canonical execution intent:** `chainId`, `from`, `to`, `value`, `data`, normalised and serialised exactly as `DATABASE_SCHEMA.md` 11.4 defines (decimal strings for `chainId` and `value` in wei, lowercase hex for addresses and calldata, fixed key order, no whitespace). The same function builds the prepared intent.
- **Supporting fields:** nonce, gas limit, gas price, max fee per gas, max priority fee per gas, transaction hash, block number and hash, receipt status. Evidence only. They never cause a mismatch.

A missing or unparseable intent field, or a transaction or receipt that cannot be retrieved, gives no comparison and an `unverified` outcome. A receipt status of success or reverted sets `onchain_status`; anything else leaves it unknown. Signatures (`r`, `s`, `v`, `yParity`) and raw signed transactions are discarded, never stored.

## 7. Network and Capability Coverage

### 7.1 Coverage model

Coverage is tracked as a matrix of provider × network × capability.

```
{ providerId, networkId, capability,              // e.g. balances, allowances, token_security,
                                                  // simulation, history, monitoring
  coverageStatus,                                 // supported | partial | unsupported | unverified
  verifiedAt, lastSuccessAt, lastFailureAt, failureReason, notes }
```

The default status is `unverified`. A network is not marked fully supported until its core read and security capabilities are tested (PRD 6).

### 7.2 Network identifiers

EVM networks are identified by name and chain ID. The returned chain ID is checked on every call. Solana is identified by network name and cluster. Identifiers are defined per network before it is offered (PRD 6).

### 7.3 Rules

- Network support does not imply capability support.
- `unsupported` and `unverified` capabilities produce unavailable checks, with the reason shown.
- Provider outage marks capabilities temporarily unavailable and updates monitoring status: degraded while another provider still serves the network, unavailable when none does (DATABASE_SCHEMA.md 6.2).
- `partial` coverage is shown as partial. It is never rounded up to complete.
- `lastSuccessAt` and data freshness are shown wherever data is presented.
- Coverage differences between networks are visible to the user (PRD 6).

### 7.4 Monad (added 19 December 2026)

Monad mainnet, chain ID 143, native MON, explorer Monadscan. Added at the owner's request. Every Monad capability below is `unverified`: it comes from each provider's own documentation, not yet from a live call. An unsupported or failed answer is an unavailable check, never a clean one.

| Provider | Claimed on Monad | Not claimed | Source |
|---|---|---|---|
| CoinGecko | `native_balance`, `token_balances`, `token_market` (on-chain token endpoint, network `monad`) | `activity` (token transfers endpoint does not list Monad), `dex_trades` (trades endpoint names no networks). No coin platform id is documented, so market data skips `/coins/{platform}/contract`. | Wallet token balances and wallet token transfers reference pages |
| Alchemy | `native_transfers` (external only, always partial), `allowance`, `tx_receipt`, `evm_contract`, `simulation` (asset-change simulation is not listed for Monad, so it may fall back to the plain `eth_call` revert check) | Internal transfers (not on Alchemy's internal-transfer list), trace | Alchemy Monad network page (host `monad-mainnet`) |
| GoPlus | `token_security`, `address_security` (chain 143) | `approvals`: on 22 December 2026 GoPlus answered code 2018 (ChainID not supported) for chain 143, and its `supported_chains?name=token_approval_security` list names only chains 1, 56, 42161, 137 and 8453. Approvals on Monad show as not supported. | GoPlus chain list names Monad 143; live approval call and supported-chains list, 22 December 2026 |

To do before Monad's `support_status` leaves `planned`: one live call per claimed capability with the production keys.

## 8. Failure and Recovery Strategy

| Condition | Handling | User-visible result |
|---|---|---|
| Timeout | Retry with backoff within limit | Unavailable check if retries are exhausted |
| Rate limit | Back off, honour provider signals, defer to queue | Delayed result or unavailable check |
| Authentication failure | No retry. Alert operators. | Unavailable check |
| Invalid response | Reject. No retry unless the provider documents it as transient. | Unavailable check |
| Provider outage | Retry with backoff. Mark provider health degraded. | Unavailable check. Monitoring degraded. |
| Unsupported network or asset | No retry | Unavailable check with reason |
| Missing data | Record which fields are missing | Unavailable check or partial result |
| Stale data | Flag with age | Shown as stale, never as current (PRD 13) |
| Partial response | Keep valid part, mark partial | Partial result. Missing part is unavailable. |
| Conflicting results | Keep both with sources and timestamps. No silent preference (SECURITY_MODEL.md 4.3). | Potential risk or unavailable check, with the conflict explained |
| Worker interruption | Job resumes from its checkpoint. Ownership revalidated inside the job (SECURITY_MODEL.md 16). | Delayed result. Never treated as completed. |

### 8.1 Retry principles

- Bounded attempts and exponential backoff with jitter. Exact values: requires decision during implementation planning (V-7).
- Retries run through the job queue, not tight loops in request handlers.
- A job that exhausts its retries is recorded as failed and stays visible. It is never marked completed (SECURITY_MODEL.md 16).
- Each job and provider call carries an idempotency key built from operation, target, network and logical time window.

### 8.2 Deduplication

- Check records are unique per check, target, network and run.
- Incidents use their deduplication key (FR-022, SECURITY_MODEL.md 13.1).
- Notifications are sent once per incident change.
- Protected actions are never created or prepared by a retry (SECURITY_MODEL.md 9.5).

### 8.3 Visibility

A failed check is stored with `status: unavailable` and a failure reason. A completed check with nothing found is stored with `status: completed` and `outcome: no_issue_detected`. The two are never merged.

## 9. Security Requirements

This section applies SECURITY_MODEL.md sections 4, 6, 12, 14 and 15 to integrations. It does not relax any of them.

### 9.1 Secret management

Credentials in environment variables or an approved secrets manager. Never committed. Rotatable without code changes. Each credential scoped to one provider.

### 9.2 Server-side credential handling

Only the API server and worker load credentials. Job payloads never contain secrets (SECURITY_MODEL.md 16).

### 9.3 Request validation

Targets, addresses, network IDs and parameters are validated before any provider call. User-supplied values are never placed into provider URLs or queries without validation and encoding.

### 9.4 Response validation

Section 3.4. Responses that fail validation are never used.

### 9.5 Logging restrictions

Logs never contain API keys, authentication headers, signed URLs with keys, seed phrases, private keys or full raw payloads that hold personal data. Errors returned to clients never expose provider authentication details (SECURITY_MODEL.md 15).

### 9.6 Transport security

All provider traffic uses TLS with certificate verification.

### 9.7 Provider access boundaries

- No provider receives authority to sign or submit transactions for CUPA users.
- No provider receives CUPA database access.
- The model provider receives no provider credentials and no unrestricted RPC access (SECURITY_MODEL.md 4.5).

### 9.8 Sensitive data handling

- CUPA never requests, collects or stores seed phrases or private keys.
- Possible secrets in user input are redacted or rejected before storage, logging or model transmission (SECURITY_MODEL.md 18, T-01).
- Data sent to each provider is the minimum needed.

### 9.9 Wallet address handling

Public addresses only. Addresses are validated per ecosystem (SECURITY_MODEL.md 6.2, 6.3). Sending a user's address to a third-party provider exposes it to that provider. This is recorded in each provider's evaluation.

### 9.10 External input sanitisation

Token names, symbols, contract metadata and provider text are untrusted. They are escaped for display and passed to the model as data, never as instructions (SECURITY_MODEL.md 11, AGENT_SPECIFICATION.md 12).

### 9.11 Dependency and provider risk

Provider SDKs and tools (including Slither) are pinned and reviewed. Each provider's terms, data retention and availability are assessed before adoption (section 13).

## 10. Rate Limits and Resource Management

| Item | Requirement |
|---|---|
| Rate-limit configuration | Per provider and per credential, in configuration, not code. Values: requires verification against official documentation and the actual subscription. |
| Request budgets | Per provider budget for interactive and background work, so monitoring cannot starve interactive requests. |
| Concurrency | Bounded concurrency per provider in the worker. |
| Timeouts | Every request. Values set per provider during implementation planning. |
| Retry limits | Bounded (section 8.1). |
| Caching | Market data and metadata may be cached with their retrieval time (PRD 13). Security check inputs used for a new assessment must respect freshness rules. The permission state used to prepare a revocation is always retrieved fresh (SECURITY_MODEL.md 9.3). |
| Data freshness | Each record carries `retrievedAt` and a freshness state. Stale data is labelled. |
| Queue integration | Background provider work runs as jobs in the durable queue. The first-release direction is a PostgreSQL-backed queue (ARCHITECTURE.md 14), not yet implemented. It provides durable job storage, retry and failure handling, deduplication, controlled concurrency, visibility into pending and failed jobs, and recovery after worker restarts. Redis is a future scaling option, not a first-release requirement. |
| Usage monitoring | Request counts, errors, latency and cost per provider (PRD 13). |

CoinGecko's plan limits are verified (5.1): 500 requests per minute and 500,000 monthly credits. Its adapter reads up to five balance pages per network, retries a 5xx or network failure once, and honours `Retry-After` on 429. These values are set in code, not configuration, for now. No other provider's limits are verified.

## 11. Evidence and Auditability

Each check record keeps the fields required by SECURITY_MODEL.md 7.5, ARCHITECTURE.md 7.1 and AGENT_SPECIFICATION.md 9.1:

- Check identifier and version.
- Check type.
- Network.
- Target.
- Result status.
- Finding classification or check outcome, where applicable.
- Evidence references.
- Data source (provider and adapter version).
- Retrieval timestamp and data freshness.
- Confidence or uncertainty.
- Failure reason, where applicable.

Rules:

- Every evidence record names its provider and source type (6.10). Evidence stays traceable to its original source.
- Provider claims are stored apart from CUPA-verified findings (SECURITY_MODEL.md 4.4).
- An unavailable provider response is stored as a failure reason. It is never stored as evidence of safety, and it never yields `no_issue_detected`.
- Model explanations are stored apart from evidence (ARCHITECTURE.md 11).
- Security-sensitive audit records are append-only (SECURITY_MODEL.md 17).
- Retention follows D-10. No permanent period is set here.

## 12. Integration Testing Requirements

No tests exist yet. These are requirements.

### 12.1 Mocked provider tests

Each adapter has tests against recorded or synthetic responses for:

- Successful responses.
- Invalid responses and wrong types.
- Missing fields.
- Authentication failures.
- Timeouts.
- Rate limits.
- Unsupported networks and assets.
- Stale data.
- Provider outages.
- Conflicting results across providers.
- Duplicate responses and duplicate job delivery.
- Recovery after failure and worker restart.

Each failure case asserts that the result is an unavailable check or partial result, never `no_issue_detected` (SECURITY_MODEL.md 19, Providers).

### 12.2 Controlled integration tests

- Run against real provider sandboxes or test accounts, with test credentials only.
- Never run against user wallets or with real funds.
- Confirm endpoint access, coverage and response shape for each network before it is offered (PRD 6).
- Run outside the default test suite so they do not depend on provider availability.

### 12.3 Boundary tests

- No credential appears in frontend bundles, client responses or logs.
- No adapter can sign or submit a transaction.
- Watch-only addresses cannot reach the wallet action flow.
- Retries never create duplicate incidents, notifications or protected actions.

## 13. Provider Selection and Verification

A provider moves from Proposed to Approved only when its decision is resolved and it meets these criteria (PRD 9.3, SECURITY_MODEL.md 12.2):

| Criterion | What is confirmed |
|---|---|
| Network coverage | Each target network and capability, from documentation and test calls |
| Data quality | Accuracy against known reference cases |
| API reliability | Availability history and error behaviour |
| Security | Credential model, transport, access scope |
| Documentation quality | Stable, versioned contract |
| Pricing and plan restrictions | Which endpoints the actual plan includes |
| Rate limits | Actual limits on the actual plan |
| Latency | Fits monitoring and interactive needs (D-18) |
| Data retention | What the provider keeps about CUPA requests and user addresses |
| Operational dependency | Impact of an outage on CUPA |
| Fallback availability | Whether a second provider exists for the capability |
| Terms of service | Production use permitted |

A provider moves from Approved to Verified once its endpoints, authentication, coverage and contract are confirmed against official documentation and the actual account, and its controlled integration tests pass.

## 14. Open Decisions and Verification Register

This register lists what this document depends on. It does not replace the PRD decision register (PRD 18) and resolves nothing.

| ID | Subject | Status | Reference | What must be confirmed | Implementation impact |
|---|---|---|---|---|---|
| D-1 | Wallet providers | Resolved (8 December 2026): Solana wallets through the Wallet Standard, Phantom, Solflare and Backpack unverified. EVM: injected wallets and WalletConnect through Reown AppKit (9 December 2026). | PRD 18 | Supported EVM and Solana wallets | WalletConnect scope |
| D-2 | RPC and indexing providers | Resolved (8 December 2026): Alchemy for EVM and Solana RPC, CoinGecko for indexed wallet data, polling for monitoring. | PRD 18 | Provider per network, monitoring method | All blockchain adapters |
| D-3 | CoinGecko coverage | Resolved for wallet data (7 December 2026). Approved: native and token balances, USD valuation, balance timestamps, token transfers, DEX trades on all six networks. Deferred: PnL, native transfers. Market data endpoints not evaluated. | PRD 18, A-2 | Endpoints and chains in the Analyst plan | CoinGecko adapter, valuation coverage |
| D-4, D-5 | Model provider and capabilities | Reversed (9 December 2026): Phase 7 in scope. Provider, model and key are your configuration. | PRD 18 | Provider, model, tool calling | Investigator integration |
| D-6 | Internal vs external checks | Open | PRD 18 | Which checks use GoPlus, Slither or internal rules | Security adapters, Slither hosting |
| D-7 | Email provider | Open. Google-only sign-in accepted for release (8 December 2026). | PRD 18 | Provider choice | Email adapter not built before resolution |
| D-8 | Telegram | Resolved (8 December 2026): not in this release. | PRD 18 | Inclusion | Telegram adapter not built before resolution |
| D-9 | Authentication | Resolved, amended 12 December 2026 | PRD 18 | Google OpenID Connect and wallet sign-in (Solana or EVM). Email and password built, off until an email provider exists | Google OAuth integration (section 5.14), Wallet Standard and EVM wallets |
| D-10 | Retention | Open | PRD 18 | Retention and deletion | Raw response and evidence storage |
| D-11 | Simulation provider | Open | PRD 18 | Provider | Simulation adapter |
| D-12 | Release blockers | Open | PRD 18 | Which integrations block release | Integration priority |
| D-14, D-21 | Safe Trade input | Open | PRD 18 | Trade construction, how transactions reach CUPA | Simulation request source. Analysis-only until resolved. |
| D-16 | Solana actions | Resolved (8 December 2026): SPL Token and Token-2022 delegate revocation only. No issuer authority or permanent delegate actions. | PRD 18 | Solana protective action scope | `protection/solana.js` |
| D-18, D-22 | Monitoring | Open | PRD 18 | Latency, advanced monitoring | Polling vs subscriptions, indexing need |
| D-23 | Alert rules | Open | PRD 18 | Relevance thresholds | Notification triggers |
| D-24 | Networks without simulation | Open | PRD 18 | Release impact | Simulation shown as unavailable check meanwhile |
| V-1 | CoinGecko endpoint contract | Verified for wallet endpoints (7 December 2026): balances, transfers and trades on six networks, header `x-cg-pro-api-key`, 500 requests per minute, 500,000 monthly credits. PnL and market data endpoints not verified. | 5.1, D-3 | Endpoints, fields, auth header, limits on actual plan | Adapter contract |
| V-2 | RPC method support | Requires verification | 5.2, 5.3, D-2 | Methods, limits, chain coverage per provider | Adapter contracts |
| V-3 | GoPlus contract | Verified 7 December 2026 for token, address and approval endpoints (5.5). Rate limits undocumented. | 5.5, D-6 | Rate limits under load | Signal mapping |
| V-4 | Slither execution | Requires verification | 5.6, D-6 | Source retrieval, compiler support, isolation | Worker job design |
| V-5 | Simulation contract | Requires verification | 5.7, D-11, D-24 | Request, response, networks, limits | Adapter contract |
| V-6 | WalletConnect configuration | Project ID handled as public config. Dashboard allow-list and a real mobile wallet still to verify | 5.8, D-1 | Project identifier handling, supported chains | Frontend integration |
| V-7 | Retry, timeout and budget values | Requires decision | 8.1, 10 | Values per provider | Adapter configuration |

V-1 to V-7 are verification items for this document only. They are not product decisions.

## 15. Implementation Readiness Checklist

Before any integration enters implementation:

- [ ] Provider selected and its decision resolved in the PRD.
- [ ] Official documentation reviewed and referenced.
- [ ] Endpoints verified against the actual account and plan.
- [ ] Authentication method verified. Credential stored server-side.
- [ ] Network and capability coverage verified and recorded (section 7).
- [ ] Request and response contract written and versioned.
- [ ] Validation rules defined.
- [ ] Error mapping to canonical provider errors defined, and to check outcomes as in section 6.9.1.
- [ ] Retry, timeout, rate-limit and budget values set.
- [ ] Security review against SECURITY_MODEL.md completed.
- [ ] Evidence mapping to check records defined.
- [ ] Mocked tests and controlled integration tests specified.
- [ ] Operational limits, usage monitoring and cost tracking in place.
- [ ] Confirmed that the integration adds no capability outside the PRD.

## Non-negotiable constraints

These hold for every integration:

1. CUPA never signs, submits or executes transactions.
2. CUPA never collects or stores private keys or seed phrases.
3. Wallet owners keep transaction approval and signing authority.
4. Safe Trade remains analysis-only while D-14 and D-21 are open.
5. Unsupported simulation is an unavailable check.
6. Provider failures are never shown as successful security checks.
7. Unavailable checks are never treated as clean results.
8. Risk scores stay deterministic and explainable.
9. Language models never invent security evidence or assign risk scores.
10. EVM approval revocation is the only approved prepared protective action.
11. Watch-only addresses cannot start protective actions.
12. Every protected action follows the lifecycle in SECURITY_MODEL.md 9.2.
13. No integration expands product scope.

## 15. Portfolio and Token and Contract Intelligence (9 December 2026)

Two read-only modules, built on the existing adapters. Nothing is stored.

**`GET /api/v1/portfolio[?walletId=]`.** Verified users only, 60 calls an hour per user. Reads `native_balance` and `token_balances` (CoinGecko) for every selected network of every wallet the user owns, then calculates in `portfolio.js`. A total counts only assets with a provider price and value. Unpriced assets and unavailable networks are listed, never counted as zero. Shares and concentration (largest asset, top three, largest network, Herfindahl index, provisional insight thresholds) are over valued assets only. The asset list is cut to the largest 250 and says how many were omitted. A wallet that belongs to another user is a 404. Balance changes are reported as not available, because no balance history is stored.

**`GET /api/v1/tokens/:networkId/:address`.** Verified users only, 60 calls an hour per user. Two reads in parallel:

| Capability | Adapter | Network | What it reads |
|---|---|---|---|
| `token_security` | GoPlus | All six | Risk flags, name, symbol, holders, pools |
| `evm_contract` | Alchemy | Five EVM | `eth_getCode`, the EIP-1967 and OpenZeppelin implementation slots, ERC-20 `decimals()` and `totalSupply()`, all at one block. Detects EIP-1167 minimal proxies and EIP-7702 delegating accounts from the bytecode |
| `mint_info` | Alchemy | Solana | One finalized mint: authorities and Token-2022 extensions |

Rules: on-chain facts are confirmed findings, GoPlus reports are potential risks at most, anything unread is unavailable with a reason. A clean proxy check is medium confidence and says which patterns it did not look for. If GoPlus says proxy and no known pattern is found on-chain, the result is a low-confidence potential risk. Not covered, and stated on the page: market price and market cap of a token that is not held, and any CUPA analysis of contract code.

## Investigator endpoints (9 December 2026)

| Method and path | Purpose |
|---|---|
| POST /api/v1/investigations | Body `{ question, parentInvestigationId? }`. Returns 202 with a queued investigation. A question that looks like it holds a private key or seed phrase is refused with `SECRET_DETECTED` and not stored. At most 3 active per user, 20 per hour. |
| GET /api/v1/investigations | The user's last 30 investigations. |
| GET /api/v1/investigations/:id | One investigation with `report` (built by code from tool results), `explanation` (written by the model, stored apart), `guardNotes` and every `toolCalls` entry. Another user's id answers 404. |
| GET /api/v1/investigations/:id/report.pdf | The conversation up to and including this investigation, oldest question first, as a PDF: each question, the guarded answer, the evidence lists and the checks run. Built from stored rows only, no model call. A queued or running last question answers 400 `NOT_FINISHED`. 30 per hour. |

Every run first reads the user's own record with the `account_overview` tool (wallets, latest scores, open findings, latest stored balances, recent monitoring events, alerts and contract checks) and gives it to the model up front. With `stream: true` the worker writes finished sentences of the answer, guarded, to `explanation` while the rest is written; the page reads it every 700 ms. Earlier questions in the same conversation and their answers go to the model as context, not evidence.

Worker configuration: `INVESTIGATOR_MODEL_PROVIDER` (`anthropic` or `openai-compatible`), `INVESTIGATOR_MODEL`, `INVESTIGATOR_API_KEY`, `INVESTIGATOR_BASE_URL`, `INVESTIGATOR_MAX_STEPS`, `INVESTIGATOR_TIMEOUT_MS`. Nothing is called until provider, model and key are all set.
