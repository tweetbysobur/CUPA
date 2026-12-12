# CUPA Database Schema

## 1. Document Control

| Field | Value |
|---|---|
| Document | Database Schema |
| Product | CUPA |
| Version | 0.5 |
| Status | Draft for review |
| Last updated | 6 December 2026 |
| Related documents | PRD.md (v1.2.2), AGENTS.md, ARCHITECTURE.md, SECURITY_MODEL.md, AGENT_SPECIFICATION.md, API_INTEGRATION.md |
| Purpose | Define CUPA's persistent data model: entities, relationships, keys, constraints, indexes, integrity rules, sensitive data handling, retention, job persistence and auditability. |

This is a specification. Part of it is implemented: `job`, the wallet tables (`app_user`, `network`, `wallet`, `wallet_connection`, `wallet_network`) and the authentication tables (section 5) exist as hand-written migrations in `backend/prisma/migrations` and are applied in production. Every other entity here is not yet built. ARCHITECTURE.md section 11 holds the conceptual entity list. This document expands it. Where it adds an entity or field that the source documents do not name, the item is marked **Proposed**. Where a design depends on an open PRD decision, the decision is named and left open.

The database is PostgreSQL. The ORM is Prisma (ARCHITECTURE.md 2, AGENTS.md). The model here is relational and compatible with Prisma's relational model. No `schema.prisma` file is defined here.

**Enforcement labels.** In this document, **[DB]** marks a rule the database enforces (constraint, foreign key, index or trigger). **[App]** marks a rule only the application enforces. Security boundaries are [DB] wherever PostgreSQL can express them, and the application enforces them as well.

### 1.1 Change log

| Version | Date | Changes |
|---|---|---|
| 0.1 | 6 December 2026 | Initial draft. |
| 0.2 | 6 December 2026 | Resolved nine review findings: protective-action ownership and watch-only enforcement, incident links to unavailable checks, connection history, wallet re-adding, single lifecycle status, finding and assessment integrity triggers, `app_user` table name, explicit investigation evidence keys. Added stable finding identity, growth plan and Prisma notes. |
| 0.3 | 6 December 2026 | Second review. Composite keys for network and ecosystem consistency (section 18.2). Ownership triggers for notifications and investigation evidence; same-wallet-network rule for incident links. Protective actions must start as `prepared`; all updates pass the transition trigger. Finding first and latest checks must share target, network and order. Score and category checked against scoring version ranges. Partitioning restated as not implementation-ready. Smaller fixes: monitoring status definitions, connection check, non-negative prices, `subject_user_id` rules. No product decision resolved. |
| 0.4 | 6 December 2026 | Independent review. Record scope (public, wallet, analysis) on checks, findings, assessments and evidence (section 18.4). Network-matched `security_check_evidence`. `risk_assessment_check` matched on network, scope and target. Assessment ownership moved to `risk_assessment.transaction_analysis_id`; `transaction_analysis.risk_assessment_id` removed. `investigation_evidence` can cite a transaction analysis and resolves the owner of every cited record. Evidence made immutable. Section 18.3 rewritten as a full relationship register with INSERT and UPDATE coverage. Section 18.1 moved before 18.2. No product decision resolved. |
| 0.5 | 6 December 2026 | Independent review of v0.4. Removed every `ON DELETE SET NULL` on a scope column; all foreign keys to `wallet_network`, `wallet` and `transaction_analysis` are now RESTRICT, so deleting an owner blocks instead of declassifying records. Scope and ownership columns immutable on every scoped and owning table, by trigger and by column-level UPDATE grants. One wallet-network deletion policy (section 19.1): soft removal in normal use, hard deletion only through the retention role under D-10. `evidence` → `provider_request` is a composite key on network; a provider request with a null network cannot back evidence. Trigger and privilege model restated (section 20.1). Consolidation audit (version unchanged): deletion dependency register (section 19.2), explicit ON DELETE action on every foreign key, `notification.incident_id` changed from SET NULL to RESTRICT, open-finding uniqueness made per scope, job lock checks, stale v0.4 migration text removed. Protective-action lifecycle triggers split into BEFORE validation and AFTER event writing, so the initial event no longer precedes its parent row (section 11.2). Runtime lifecycle events are created only through two `SECURITY DEFINER` trigger functions owned by the dedicated NOLOGIN event-writer role `cupa_event_writer`, the only role explicitly granted INSERT; it is not a runtime application role, and runtime application roles have no direct INSERT on `protective_action_event`. `cupa_migrate` retains inherent INSERT privileges as the trusted table owner (section 20.2). No PRD decision resolved. Product-owner decision PO-1 adds `investigation_incident` (section 12.4). Correction pass (version unchanged): payload-mismatch comparison columns on `protective_action` (section 11.1); monitoring status assignment rules (section 6.2); provider error mapping (section 8.3, API_INTEGRATION.md 6.9.1); privilege matrix, PostgreSQL verification plan and connection-pool reset (sections 20.3 to 20.5); ER diagram completed; D-12, D-20, PO-2 and PO-3 recorded. Product-owner decisions PO-2 (incident origin: wallet network or investigation, section 16.2) and PO-3 (canonical execution intent and verification outcome, sections 11.1 and 11.4) applied. Provider verification (version unchanged): PO-4 replaces the generated hash columns with a BEFORE trigger after V-12 failed on PostgreSQL 16 and 18; PO-5 selects Neon PostgreSQL 18.7. Authentication (version unchanged): D-9 and D-17 resolved (PRD 18). `app_user` identity fields and `user_session` fixed (sections 5.1, 5.2); `user_password`, `oauth_identity`, `auth_token` and `rate_limit_bucket` added (sections 5.5 to 5.8); privilege matrix rows added (section 20.3). |
| 0.6 | 12 December 2026 | Wallet sign-in (D-9 amended). `app_user.email` nullable for wallet accounts. `wallet_identity` and `wallet_sign_in_challenge` added (sections 5.9 and 5.10), with grants in `grants_wallet_sign_in.sql`. Migration `20261212000000_wallet_sign_in`. |

## 2. Database Design Principles

1. **Data integrity.** Constraints in the database enforce what must never be wrong: valid relationships, unique pairs, legal status values, legal lifecycle transitions (SECURITY_MODEL.md 14.4). Application validation adds rules the database cannot express.
2. **Referential integrity.** Every relationship is a foreign key. No orphaned records.
3. **Least privilege.** Separate database roles for the API, the worker and migrations (section 20).
4. **Explicit ownership.** Every user-owned record reaches a `user_id` through a defined path. Queries filter by ownership on the server, never by client-supplied identifiers alone (SECURITY_MODEL.md 14.2).
5. **Network-aware records.** Every on-chain record carries a `network_id`. EVM and Solana records are never mixed in one row (SECURITY_MODEL.md 6.3).
6. **Auditability.** Security-relevant events produce append-only audit records (SECURITY_MODEL.md 17).
7. **Evidence traceability.** Every check, finding, score and investigation result links back to evidence records, and every evidence record names its source and retrieval time (SECURITY_MODEL.md 7.5).
8. **Sensitive data.** Private keys, seed phrases, recovery phrases, raw provider credentials and plaintext authentication secrets are never stored (SECURITY_MODEL.md 14.3).
9. **Idempotency.** Jobs, checks, incidents, notifications and protected actions carry keys that make repeated processing safe.
10. **Consistent timestamps.** All timestamps are stored in UTC with time zone (`timestamptz`).
11. **Data minimisation.** Store only what approved functionality needs (SECURITY_MODEL.md 14.1).
12. **Failure transparency.** Failures are stored as failures. An unavailable check, a failed job or a degraded monitoring interval is never stored in a form that reads as success or as "no activity".

## 3. Database Architecture

### 3.1 Role of PostgreSQL

PostgreSQL holds application state, evidence, audit records and the job queue (ARCHITECTURE.md 2, 14). It is the only first-release datastore. Redis is a future scaling option, not a first-release dependency.

### 3.2 Access boundaries

- The API server and the worker access the database. The frontend never does.
- The AI Security Investigator never accesses the database directly. It calls application services (ARCHITECTURE.md 10, AGENT_SPECIFICATION.md 15).
- Providers never receive database access (API_INTEGRATION.md 9.7).

### 3.3 Transaction management

Operations that must succeed or fail together run in one database transaction. Required transaction boundaries:

- Writing a check record together with its evidence links.
- Creating or updating an incident together with its `incident_check` links, deduplication key and revision.
- Storing a risk assessment together with its contributing check links.
- Preparing a protected action: duplicate check, action row, payload hash and audit event.
- Each protected-action status change together with its history row and audit event.
- Claiming a job (lock fields set in the same statement that selects it).
- Completing a job together with the results it produced.

### 3.4 Connection management

Connection pools are bounded per process. The worker and API have separate pools. Statement timeouts are set so a stuck query cannot hold a connection indefinitely. Exact values: to be set during implementation planning.

### 3.5 Worker access

The worker claims jobs from the queue tables (section 15), runs them, and writes results. Inside each job it re-checks user and wallet ownership before acting (SECURITY_MODEL.md 16).

### 3.6 Migrations

Schema changes are versioned migrations, applied by a dedicated migration role (section 21).

### 3.7 Backup and recovery

Managed PostgreSQL with automated backups and point-in-time recovery is expected (ARCHITECTURE.md 14 names managed PostgreSQL). Recovery objectives and the hosting provider are not decided. Backups are encrypted and access-controlled (section 20). Backup retention must follow D-10 once resolved.

## 4. Entity Relationship Overview

### 4.1 Domain groups

| Domain | Entities |
|---|---|
| A. Identity and Access | `app_user`, `user_session`, `user_password`, `oauth_identity`, `auth_token`, `rate_limit_bucket`, `wallet`, `wallet_connection` |
| B. Wallets and Networks | `network`, `wallet_network` |
| C. Portfolio and Asset Intelligence | `asset`, `price_observation`, `balance_snapshot` |
| D. Monitoring and incidents | `monitoring_run`, `incident` (monitoring or investigation origin), `incident_check` |
| E. Security Checks and Findings | `check_definition`, `security_check`, `security_check_evidence`, `security_finding`, `scoring_version`, `scoring_category_range`, `risk_assessment`, `risk_assessment_check` |
| F. Transaction and Approval Intelligence | `transaction`, `wallet_network_transaction`, `transaction_analysis`, `simulation_record`, `approval`, `approval_change` |
| G. Protected Actions | `protective_action`, `protective_action_event` |
| H. AI Security Investigation | `investigation`, `investigation_tool_call`, `investigation_evidence`, `investigation_incident` |
| I. Notifications | `notification`, `notification_preference`, `notification_delivery` |
| J. Providers and Evidence | `provider`, `provider_coverage`, `provider_request`, `evidence` |
| K. Background Jobs | `job` |
| L. Audit and Operational Records | `audit_log` |

### 4.2 Relationship map

```
app_user 1──* wallet 1──* wallet_network *──1 network
wallet 1──* wallet_connection              (history; at most one row with status connected)
app_user 1──* user_session
app_user 1──0..1 user_password
app_user 1──* oauth_identity                (at most one active per provider)
app_user 1──* auth_token
wallet_network 1──* monitoring_run
wallet_network 1──* balance_snapshot *──1 asset *──1 network
asset 1──* price_observation
security_check *──1 check_definition
security_check *──1 network
security_check 1──* security_check_evidence *──1 evidence *──0..1 provider_request *──1 provider   (same network_id)
security_check, security_finding, risk_assessment *──0..1 wallet_network | transaction_analysis   (scope, at most one)
evidence *──0..1 transaction_analysis   (private analysis evidence)
security_check 1──* security_finding       (as first_check and as latest_check; completed checks only)
risk_assessment *──1 scoring_version 1──* scoring_category_range
risk_assessment 1──* risk_assessment_check *──1 security_check   (same network_id; scope and target matched)
incident *──0..1 wallet_network | investigation   (exactly one origin) ; *──1 app_user ; *──1 network
incident 1──* incident_check *──1 security_check   (findings and unavailable checks)
transaction *──1 network
wallet_network 1──* wallet_network_transaction *──1 transaction
transaction_analysis *──1 app_user ; *──1 network ; *──0..1 transaction ; 1──* risk_assessment ; 1──* simulation_record
simulation_record *──0..1 provider
approval *──1 wallet_network ; *──1 asset ; 1──* approval_change *──0..1 transaction
protective_action *──1 approval            (composite key: approval_id + wallet_network_id)
protective_action *──1 wallet_network ; 1──* protective_action_event
investigation *──1 app_user ; *──0..1 investigation (parent, same user) ; *──0..1 network ; 1──* investigation_tool_call ; 1──* investigation_evidence
investigation_incident *──1 investigation ; *──1 incident   (additional related investigations; same user, same network; never the origin)
investigation_evidence *──0..1 security_check | security_finding | evidence | risk_assessment | transaction_analysis   (exactly one)
notification *──1 app_user ; *──0..1 incident ; 1──* notification_delivery
notification_preference *──1 app_user
provider 1──* provider_coverage *──1 network
monitoring_run, provider_request *──0..1 job   (SET NULL on job deletion; job holds no foreign keys)
audit_log (append-only; references actor and target by id)
```

### 4.3 Diagram

```mermaid
erDiagram
  app_user ||--o{ wallet : owns
  app_user ||--o{ user_session : has
  app_user ||--o| user_password : "signs in with"
  app_user ||--o{ oauth_identity : "linked to"
  app_user ||--o{ auth_token : "is sent"
  wallet ||--o{ wallet_connection : "connected via"
  wallet ||--o{ wallet_network : "monitored on"
  network ||--o{ wallet_network : includes
  wallet_network ||--o{ monitoring_run : records
  wallet_network ||--o{ balance_snapshot : holds
  asset ||--o{ balance_snapshot : "valued in"
  network ||--o{ asset : hosts
  asset ||--o{ price_observation : priced
  check_definition ||--o{ security_check : runs
  network ||--o{ security_check : "runs on"
  security_check ||--o{ security_check_evidence : cites
  evidence ||--o{ security_check_evidence : supports
  provider_request |o--o{ evidence : produced
  provider ||--o{ provider_request : serves
  provider ||--o{ provider_coverage : declares
  network ||--o{ provider_coverage : "covered by"
  security_check ||--o{ security_finding : "first or latest check"
  scoring_version ||--o{ risk_assessment : versions
  scoring_version ||--o{ scoring_category_range : defines
  risk_assessment ||--o{ risk_assessment_check : uses
  security_check ||--o{ risk_assessment_check : "used by"
  wallet_network |o--o{ incident : "raises (monitoring origin)"
  investigation |o--o{ incident : "raises (investigation origin)"
  app_user ||--o{ incident : owns
  network ||--o{ incident : "occurs on"
  incident ||--o{ incident_check : details
  security_check ||--o{ incident_check : "detail of"
  network ||--o{ transaction : contains
  wallet_network ||--o{ wallet_network_transaction : involves
  transaction ||--o{ wallet_network_transaction : "relevant to"
  app_user ||--o{ transaction_analysis : requests
  transaction |o--o{ transaction_analysis : "later observed"
  transaction_analysis |o--o{ risk_assessment : "assessed by"
  transaction_analysis |o--o{ security_check : "private checks"
  transaction_analysis |o--o{ security_finding : "private findings"
  transaction_analysis |o--o{ evidence : "private evidence"
  transaction_analysis |o--o{ investigation_evidence : "cited analysis"
  wallet_network |o--o{ security_check : "wallet checks"
  wallet_network |o--o{ security_finding : "wallet findings"
  wallet_network |o--o{ risk_assessment : "wallet assessments"
  transaction_analysis ||--o{ simulation_record : simulates
  provider |o--o{ simulation_record : "simulated by"
  network ||--o{ transaction_analysis : "analysed on"
  wallet_network ||--o{ approval : grants
  asset ||--o{ approval : "for asset"
  approval ||--o{ approval_change : history
  transaction |o--o{ approval_change : "changed by"
  approval ||--o{ protective_action : "revoked by"
  wallet_network ||--o{ protective_action : targets
  protective_action ||--o{ protective_action_event : lifecycle
  app_user ||--o{ investigation : requests
  network |o--o{ investigation : "resolved network"
  investigation ||--o{ investigation_tool_call : calls
  investigation |o--o{ investigation : "follow-up (same user)"
  investigation ||--o{ investigation_evidence : cites
  investigation ||--o{ investigation_incident : "relates to"
  incident ||--o{ investigation_incident : "investigated by"
  security_check |o--o{ investigation_evidence : "cited check"
  security_finding |o--o{ investigation_evidence : "cited finding"
  evidence |o--o{ investigation_evidence : "cited evidence"
  risk_assessment |o--o{ investigation_evidence : "cited assessment"
  app_user ||--o{ notification : receives
  incident |o--o{ notification : triggers
  notification ||--o{ notification_delivery : attempts
  app_user ||--o{ notification_preference : sets
```

`job` and `audit_log` hold no foreign keys and are not drawn. The nullable `monitoring_run.job_id` and `provider_request.job_id` references are listed in section 4.2. `scoring_category_range` is drawn under `scoring_version`. Composite foreign keys (section 18.2) are drawn as single relationships.

## 5. Identity and Access Entities

### 5.1 `app_user`

Purpose: an account holder. The table is named `app_user` because `user` is a reserved word in PostgreSQL. In Prisma the model can be named `User` and mapped with `@@map("app_user")`. D-9 (email and password, and Google) and D-17 (a verified account is required for user-owned records) are resolved.

| Field | Type | Notes |
|---|---|---|
| id | uuid PK | |
| status | enum `active`, `disabled`, `deletion_pending` | Proposed |
| created_at, updated_at | timestamptz | |
| deleted_at | timestamptz null | Proposed. Soft deletion pending D-10. |
| email | text null | [DB] Lowercase, format check, at most 254 characters, unique (`app_user_email_key`). Null for an account opened with a wallet (migration `20261212000000_wallet_sign_in`). |
| name | text | [DB] 1 to 100 characters. |
| email_verified_at | timestamptz null | Set when the email is verified, by link or by a Google ID token with `email_verified`. [App] Required for sign-in with a password. For every user-owned record (D-17) the account needs this or an active sign-in wallet. |

No secret lives on `app_user`. The password hash and Google identities are in their own tables, so no query on `app_user` can return them. Preferences live in `notification_preference`.

Every `user_id` column in this document references `app_user.id`.

### 5.2 `user_session`

Purpose: server-side sessions (D-9). Fields: `id`, `user_id` FK → app_user (on delete restrict), `token_hash` (SHA-256 hex of the cookie token, never the raw token; [DB] unique and format-checked), `created_at`, `expires_at` ([DB] after `created_at`), `revoked_at`, `last_seen_at`. Index on `user_id` where not revoked. Logout and password reset set `revoked_at` (SECURITY_MODEL.md 5.1).

### 5.3 `wallet`

Purpose: a public address a user has added, either connected or watch-only.

| Field | Type | Notes |
|---|---|---|
| id | uuid PK | |
| user_id | uuid FK → app_user, on delete restrict | Owner. [DB] Immutable after insert. |
| ecosystem | enum `evm`, `solana` | |
| address | text | Normalised form (section 17) |
| access_type | enum `connected`, `watch_only` | |
| label | text null | User label |
| created_at, updated_at | timestamptz | |
| removed_at | timestamptz null | Disconnection or removal (PRD 10.3). Proposed. |

[DB] Unique: (`id`, `ecosystem`), the target of the composite key from `wallet_network`.

[DB] Unique: partial unique index on (`user_id`, `ecosystem`, `address`) **where `removed_at` is null**. A user can remove an address and add it again later. The removed row and its history stay. Different users may add the same address. Each user's row is separate and owned by that user.

Distinctions:

- **Address:** the `address` value. Public data. Never proof of ownership.
- **Ownership association:** the `wallet` row linking a user to an address.
- **Watch-only:** `access_type = watch_only`. Cannot prepare protected actions.
- **Connection:** a `wallet_connection` row. It records that the owner connected the address through a wallet. It grants CUPA no signing authority.

[DB] Trigger `wallet_immutable` (BEFORE UPDATE): rejects changes to `user_id`, `ecosystem` and `address`. A wallet is never moved to another user, so every record owned through it keeps its owner.

Converting watch-only to connected requires a fresh connection (SECURITY_MODEL.md 5.3). The conversion updates `access_type` and inserts a new `wallet_connection` row in one transaction, with an audit event.

### 5.4 `wallet_connection`

Purpose: connection history and wallet provider for connected wallets (ARCHITECTURE.md 11).

| Field | Type | Notes |
|---|---|---|
| id | uuid PK | |
| wallet_id | uuid FK → wallet, on delete restrict | |
| connector | text | e.g. WalletConnect or Solana Wallet Adapter. Values depend on D-1. |
| status | enum `connected`, `disconnected` | |
| connected_at | timestamptz | |
| disconnected_at | timestamptz null | [DB] Check: not null when `status = disconnected`, null when `status = connected` |
| updated_at | timestamptz | |

A wallet may have many connection rows over time. Partial unique index on (`wallet_id`) **where `status = connected`**, so at most one row is connected at once. A disconnection closes the row. A reconnection inserts a new row.

No session secrets, keys or signing material are stored.

### 5.5 `user_password`

Purpose: the password hash of an account that signs in with email and password. One row at most per user; accounts created through Google have none until a password is set.

| Field | Type | Notes |
|---|---|---|
| user_id | uuid PK, FK → app_user, on delete restrict | |
| password_hash | text | Argon2id PHC string. [DB] Must start with `$argon2id$`. |
| created_at, updated_at | timestamptz | |

### 5.6 `oauth_identity`

Purpose: an external sign-in identity linked to an account. Only `google` exists.

| Field | Type | Notes |
|---|---|---|
| id | uuid PK | |
| user_id | uuid FK → app_user, on delete restrict | [DB] Immutable. |
| provider | text | [DB] `google` only. Immutable. |
| subject | text | The provider's stable user ID (`sub`). [DB] Immutable. |
| email | text | Email the provider reported at link time. Not used to match accounts. |
| linked_at | timestamptz | |
| unlinked_at | timestamptz null | Soft unlink. |

[DB] Partial unique indexes where `unlinked_at` is null: (`provider`, `subject`) so one identity belongs to one account, and (`user_id`, `provider`) so one account has one Google identity. [App] An identity is never attached to an existing account by matching email; linking happens only from account settings.

### 5.7 `auth_token`

Purpose: single-use email verification and password reset tokens.

| Field | Type | Notes |
|---|---|---|
| id | uuid PK | |
| user_id | uuid FK → app_user, on delete restrict | |
| purpose | enum `email_verification`, `password_reset` | |
| token_hash | text | SHA-256 hex. [DB] Unique, format-checked. The raw token is only in the emailed link. |
| created_at, expires_at | timestamptz | [DB] `expires_at` after `created_at`. Verification 24 hours, reset 30 minutes [App]. |
| used_at | timestamptz null | Set once, by a conditional update, so a token works once. Issuing a new token marks older unused ones of the same purpose as used. |

### 5.8 `rate_limit_bucket`

Purpose: fixed-window rate-limit counters shared by every API instance. Not user data.

| Field | Type | Notes |
|---|---|---|
| key | text | `<scope>:<sha256 hex>`. [DB] Format-checked. Raw IPs and emails are never stored. |
| window_start | timestamptz | |
| count | integer | [DB] At least 1. |

Primary key (`key`, `window_start`). Expired rows are not pruned yet (D-10).

### 5.9 `wallet_identity`

Purpose: a wallet used to sign in (D-9, amended 12 December 2026). A sign-in method only, separate from the wallets a user saves for monitoring.

| Field | Type | Notes |
|---|---|---|
| id | uuid PK | |
| user_id | uuid FK → app_user, on delete restrict | [DB] Immutable. |
| ecosystem | text | [DB] `solana` or `evm`. Immutable. |
| address | text | [DB] Lowercase hex for EVM, base58 for Solana, format-checked. Immutable. |
| linked_at | timestamptz | [DB] Immutable. |
| unlinked_at | timestamptz null | Soft unlink. [DB] Set once. |

[DB] Partial unique indexes where `unlinked_at` is null: (`ecosystem`, `address`) so one wallet opens one account, and (`user_id`, `ecosystem`) so an account has at most one sign-in wallet per ecosystem. A trigger keeps every column immutable except setting `unlinked_at` once. Grants (`grants_wallet_sign_in.sql`): `cupa_api` may SELECT, INSERT and UPDATE `unlinked_at` only. The worker has no access.

### 5.10 `wallet_sign_in_challenge`

Purpose: the message a wallet signs to sign in or to link itself to the signed-in account. Single use, valid 10 minutes. No signature is stored.

| Field | Type | Notes |
|---|---|---|
| id | uuid PK | |
| intent | text | [DB] `sign_in` or `link`. |
| ecosystem, address | text | The wallet the message was issued for. |
| user_id | uuid null FK → app_user | [DB] Set exactly when `intent` is `link`. |
| message | text | [DB] 1 to 2000 characters. |
| created_at, expires_at | timestamptz | [DB] `expires_at` after `created_at`. |
| used_at | timestamptz null | Set once by a conditional update, so a message works once. |

Index on `expires_at` where unused. Expired rows are not pruned yet: a retention class needs a DELETE grant to `cupa_retention`.

## 6. Wallet and Network Entities

### 6.1 `network`

Purpose: a supported or candidate network (PRD 6).

| Field | Type | Notes |
|---|---|---|
| id | text PK | Stable slug, e.g. `ethereum`, `base`, `solana-mainnet` |
| ecosystem | enum `evm`, `solana` | |
| chain_id | bigint null | EVM only. Check: not null when `ecosystem = evm`, null otherwise. |
| name | text | |
| native_currency | text | |
| support_status | enum `planned`, `limited`, `supported` | Proposed. Not `supported` until core read and security capabilities are tested (PRD 6). |
| created_at, updated_at | timestamptz | |

[DB] Unique: (`id`, `ecosystem`), the target of the composite key from `wallet_network`.

Capabilities per network are held in `provider_coverage` (section 14), not as columns here.

### 6.2 `wallet_network`

Purpose: the central wallet-to-network relationship. One row per wallet and network. It holds per-network monitoring state (ARCHITECTURE.md 11, SECURITY_MODEL.md 13). It replaces the old `MonitoredAddress` design, which is not used.

| Field | Type | Notes |
|---|---|---|
| id | uuid PK | |
| wallet_id | uuid FK → wallet, on delete restrict | [DB] Immutable after insert |
| network_id | text FK → network, on delete restrict | [DB] Immutable after insert |
| ecosystem | enum `evm`, `solana` | Copied key column. Lets the database prove wallet and network match. |
| monitoring_selected | boolean | User selected this network for monitoring |
| monitoring_status | enum (below) | |
| coverage | enum `complete`, `partial`, `unavailable` | With `coverage_reason` |
| coverage_reason | text null | |
| expected_delay_seconds | integer null | Disclosed delay. Values depend on D-18. |
| last_successful_check_at | timestamptz null | |
| last_attempted_check_at | timestamptz null | |
| next_scheduled_check_at | timestamptz null | |
| checkpoint | jsonb null | Provider-neutral cursor, e.g. last block or slot processed |
| last_error_type | text null | Canonical provider error type (API_INTEGRATION.md 6.9) |
| last_error_at | timestamptz null | |
| last_error_message | text null | Safe message only, no credentials |
| status_reason | text null | |
| created_at, updated_at | timestamptz | |

[DB] Unique: (`wallet_id`, `network_id`).

[DB] Unique: (`id`, `network_id`) and (`id`, `network_id`, `ecosystem`). Targets of composite keys from child tables (section 18.2).

[DB] Composite FK (`wallet_id`, `ecosystem`) → `wallet` (`id`, `ecosystem`) and (`network_id`, `ecosystem`) → `network` (`id`, `ecosystem`). A wallet can only be linked to a network of its own ecosystem. This replaces the earlier application-only rule. Both composite keys are ON DELETE RESTRICT.

[DB] Trigger `wallet_network_immutable` (BEFORE UPDATE): rejects changes to `id`, `wallet_id`, `network_id` and `ecosystem`.

**Removal.** A wallet network is never hard-deleted in normal use. Removing the wallet sets `wallet.removed_at`; deselecting a network sets `monitoring_selected = false`. Both keep the row and every record scoped to it (section 19.1).

**Monitoring status values.** SECURITY_MODEL.md 13.2 lists `active`, `delayed`, `degraded`, `paused`, `unsupported`, `unavailable`. These are all kept. The documents also require that monitoring is never shown as active before it starts, and PRD A-7 requires a network with no monitoring method to show as unmonitored. This schema therefore carries **`not_started`** as a **proposed** initial value. It is not approved. It needs product-owner approval and a matching change to SECURITY_MODEL.md 13.2 and ARCHITECTURE.md 9 (section 22). Proposed approach: a new row starts as `not_started` (or `unsupported` if the network has no monitoring method) and moves to `active` only after the first successful check.

**Status definitions.**

| Status | Meaning | Source |
|---|---|---|
| `not_started` | Monitoring is on, no successful check yet | Adopted in the continuous_monitoring migration (Phase 4) |
| `active` | Checks succeeding within the expected delay | SECURITY_MODEL.md 13.2 |
| `delayed` | Last success older than the expected delay | SECURITY_MODEL.md 13.2 |
| `degraded` | Missed intervals, partial coverage or provider failures | SECURITY_MODEL.md 13.2 |
| `paused` | Monitoring stopped by the user or system | SECURITY_MODEL.md 13.2 |
| `unsupported` | No monitoring method for this network | SECURITY_MODEL.md 13.2 |
| `unavailable` | Monitoring cannot run now, e.g. all providers failing | SECURITY_MODEL.md 13.2 |

**Schedulable** is not a status. It is the set of rows the scheduler may pick: `monitoring_selected = true` and `monitoring_status` in (`not_started`, `active`, `delayed`, `degraded`, `unavailable`). `paused` and `unsupported` are never scheduled. This set is a **proposed** design, and it depends on the open `not_started` item.

[DB] Check: `monitoring_status = active` ⇒ `last_successful_check_at` not null. Monitoring can never be stored as active before a first success.

The status of a row where `monitoring_selected = false` is **unresolved** (section 22). Until decided, such rows are excluded from scheduling and are never shown as `active`.

**Status assignment rules.** The worker sets `monitoring_status` from facts it has recorded, never from silence. Rules are applied in this order; the first that matches wins:

| Order | Condition (recorded facts) | Status |
|---|---|---|
| 1 | Network has no monitoring method (`network.support_status` or coverage says none) | `unsupported` |
| 2 | Monitoring stopped by the user or system | `paused` |
| 3 | No successful check yet | `not_started` (proposed, open) |
| 4 | The latest attempt failed on every provider for a required capability, so no retrieval can complete now | `unavailable` |
| 5 | Since the last success: a missed interval, a `partial` run, incomplete indexing, or a failed provider while another provider still served the run | `degraded` |
| 6 | No condition in row 5, but the last success is older than `expected_delay_seconds` (for example queue backlog or index lag) | `delayed` |
| 7 | Last success within `expected_delay_seconds`, full coverage | `active` |

So a missed interval or a provider outage sets `degraded` when monitoring still partly works, and `unavailable` when nothing works. `delayed` means late but with no recorded gap or failure. None is ever stored as an absence of events. Rule 3 depends on the open `not_started` item; until it is decided, a row with no success is never `active` (check above). The thresholds behind "missed interval" depend on D-2 and D-18. This rule set is a new definition in this document and is also stated in SECURITY_MODEL.md 13.2, ARCHITECTURE.md 9 and API_INTEGRATION.md 5.2, 5.4 and 7.3.

## 7. Portfolio and Asset Intelligence

### 7.1 `asset`

Purpose: a token, coin or native asset on a network.

| Field | Type | Notes |
|---|---|---|
| id | uuid PK | |
| network_id | text FK → network, on delete restrict | |
| kind | enum `native`, `token` | |
| contract_address | text null | Token contract or mint. Null for native. |
| symbol, name | text null | Untrusted metadata. Escaped on display. |
| decimals | integer null | |
| metadata_source | text | Provider id |
| metadata_retrieved_at | timestamptz | |
| created_at, updated_at | timestamptz | |

[DB] Unique: (`network_id`, `contract_address`) where `kind = token`. One native asset per network (partial unique index on `network_id` where `kind = native`).

[DB] Unique: (`id`, `network_id`), the target of composite keys from `balance_snapshot` and `approval`.

[DB] Check: `kind = native` ⇒ `contract_address` null; `kind = token` ⇒ not null. Check: `decimals` ≥ 0.

Token contract security properties are not columns here. They are check results (section 8).

### 7.2 `price_observation`

Purpose: a market price for an asset with explicit provenance.

| Field | Type | Notes |
|---|---|---|
| id | uuid PK | |
| asset_id | uuid FK → asset, on delete restrict | |
| quote_currency | text | e.g. `usd` |
| price | numeric(38,18) | [DB] Check: ≥ 0 |
| source | text | Provider id. CoinGecko is one candidate (D-3). |
| data_timestamp | timestamptz | Time the provider says the price applies to |
| retrieved_at | timestamptz | |

Not every asset has a price. A missing price is stored as no row, and valuation is shown as unavailable, never as zero (API_INTEGRATION.md 5.1). Proposed: keep only the observations needed for current valuation and stored snapshots. History depth is pending D-10.

### 7.3 `balance_snapshot`

Purpose: a wallet's balance of an asset on a network at a time (ARCHITECTURE.md 11).

| Field | Type | Notes |
|---|---|---|
| id | uuid PK | |
| wallet_network_id | uuid | Composite FK below |
| network_id | text | Key column for the composite FKs |
| asset_id | uuid | Composite FK below |
| raw_amount | numeric(78,0) | Integer base units. [DB] Check: ≥ 0 |
| price_observation_id | uuid FK null, on delete restrict | Valuation source, if any. [App] must reference the same asset. |
| valuation | numeric(38,18) null | Null when no price. [DB] Check: ≥ 0 |
| source | text | Provider id |
| block_ref | text null | Block or slot |
| retrieved_at | timestamptz | |
| freshness | enum `current`, `stale` | |

[DB] Composite FK (`wallet_network_id`, `network_id`) → `wallet_network` (`id`, `network_id`), on delete restrict. Composite FK (`asset_id`, `network_id`) → `asset` (`id`, `network_id`), on delete restrict. A balance can never pair a wallet on one network with an asset on another.

Index: (`wallet_network_id`, `asset_id`, `retrieved_at` desc) for latest balance.

Portfolio snapshots are derived from the latest `balance_snapshot` rows per wallet network. A separate portfolio table is not proposed, to avoid a second source of truth.

## 8. Monitoring and Check Entities

### 8.1 `monitoring_run`

**Implemented in Phase 4** (migration `20261208000001_continuous_monitoring`), with these additions: `network_id` (composite key to `wallet_network`), `capabilities` jsonb (per-capability status, provider and reason), `events_recorded`. The row is written once when the run ends and is append-only; only `job_id` may be cleared when its job is purged. `wallet_network` gains `monitoring_enabled` (the user's choice, separate from `monitoring_selected`) and `consecutive_failures` (backoff).

`monitoring_event` (Phase 4): one observed activity per (`wallet_network_id`, `dedup_key`): `event_type` (`native_transfer`, `token_transfer`, `dex_trade`, `approval_observed`, `approval_removed`), `tx_hash`, `block_ref`, `occurred_at` (null when the provider did not say), `direction`, `provider_id`, `retrieved_at`, `evidence` (the normalised provider item). Append-only. Observations only: it never holds a severity, score or finding. It precedes the `transaction` model in section 10, which is still not built.

Coverage rule used by the worker: structural provider limits (a capability not offered on a network, or a provider that documents partial data) set `coverage = partial` without making each run `degraded`. Run-level problems (a failed capability, an unfinished page sequence, skipped rows, a gap longer than the provider window) set `degraded`.

Purpose (originally **Proposed**): one execution of monitoring for one wallet network. It records missed intervals and degraded periods.

| Field | Type | Notes |
|---|---|---|
| id | uuid PK | |
| wallet_network_id | uuid FK, on delete restrict | |
| job_id | uuid FK → job null, on delete set null | Non-scope link. A purged job leaves the run intact. |
| scheduled_for | timestamptz | |
| started_at, finished_at | timestamptz null | |
| status | enum `completed`, `partial`, `failed`, `skipped_unsupported` | |
| checkpoint_from, checkpoint_to | jsonb null | Range covered |
| error_type, error_message | text null | |

[DB] Check: `finished_at` ≥ `started_at` when both are set. [App] The run row is written when the run ends; the status enum has no in-progress value, so a run in progress is visible only through its `job`.

A gap between `scheduled_for` and a completed run beyond the expected delay is a missed interval. It sets `wallet_network.monitoring_status` to `degraded`, or to `unavailable` if no provider could serve the run (status assignment rules, section 6.2). The checkpoint in `wallet_network` advances only after a `completed` or `partial` run, and only to the range actually covered.

### 8.2 `check_definition`

Purpose (**Proposed**): the registry of deterministic check rules and their versions.

Fields: `id` text, `version` integer, `check_type` text, `ecosystem` enum null, `description` text, `active` boolean, `created_at`. PK (`id`, `version`).

### 8.3 `security_check`

Purpose: one run of one check against one target (ARCHITECTURE.md 7.1, SECURITY_MODEL.md 7.5).

| Field | Type | Notes |
|---|---|---|
| id | uuid PK | |
| check_id, check_version | FK → check_definition, on delete restrict | |
| network_id | text FK → network, on delete restrict | |
| target_type | enum `wallet`, `token`, `contract`, `transaction`, `approval` | |
| target_ref | text | Address, hash or internal id |
| wallet_network_id | uuid null | Wallet scope. [DB] Composite FK (`wallet_network_id`, `network_id`) → `wallet_network` (`id`, `network_id`), on delete restrict. |
| transaction_analysis_id | uuid null | Analysis scope: a check on a transaction a user submitted to Safe Trade. [DB] Composite FK (`transaction_analysis_id`, `network_id`) → `transaction_analysis` (`id`, `network_id`), on delete restrict. |
| status | enum `completed`, `unavailable` | |
| outcome | enum `confirmed_finding`, `potential_risk`, `no_issue_detected` null | |
| unavailable_reason | enum `unsupported_network`, `unsupported_asset`, `unsupported_capability`, `provider_timeout`, `provider_error`, `rate_limited`, `invalid_response`, `missing_data`, `stale_data`, `incomplete_indexing` null | |
| failure_detail | text null | Safe message |
| confidence | enum `high`, `medium`, `low` null | Proposed scale |
| freshness | enum `current`, `stale` | |
| retrieved_at | timestamptz | Retrieval time of the data used |
| run_key | text | Idempotency key |
| created_at | timestamptz | |

Checks:

- `status = completed` ⇒ `outcome` not null and `unavailable_reason` null.
- `status = unavailable` ⇒ `outcome` null and `unavailable_reason` not null.
- [DB] `num_nonnulls(wallet_network_id, transaction_analysis_id) <= 1`. A check is public, wallet-scoped or analysis-scoped (section 18.4).

So an unavailable check can never carry `no_issue_detected`. A failed check run is stored as `unavailable` with its reason. An unsupported capability is `unavailable` with `unsupported_capability`.

**Provider error mapping.** [App] Every provider error is mapped to `unavailable_reason` by the deterministic table in API_INTEGRATION.md 6.9.1. Any `errorType` not in that table, and any adapter exception that is not a typed provider error, maps to `provider_error`: the check is stored `unavailable`, never `completed`. [DB] The checks above make the safe outcome the only one storable without an outcome. The same value set applies to `simulation_record.unavailable_reason` (section 10.3).

[DB] Unique: `run_key`, so a retried job cannot create a duplicate check record.

[DB] Unique: (`id`, `network_id`) and (`id`, `wallet_network_id`). Targets of composite keys from `security_finding` and `incident_check`.

[DB] Immutable after insert: `status`, `outcome`, `unavailable_reason`, `check_id`, `check_version`, `network_id`, `target_type`, `target_ref`, `wallet_network_id`, `transaction_analysis_id`, `created_at`. Enforced by trigger `security_check_immutable` (BEFORE UPDATE, rejects any change to these columns, including a change to or from null). No exception exists for deletion: the scope foreign keys are RESTRICT, so the database never rewrites them. A later run creates a new row. This keeps every finding, incident link and risk assessment link pointing at a fixed result.

### 8.4 `security_check_evidence`

Links a check to every evidence record it rests on.

| Field | Type | Notes |
|---|---|---|
| security_check_id | uuid | PK part |
| evidence_id | uuid | PK part |
| network_id | text | Key column. Its only purpose is to let the database prove the check and the evidence are on one network. |

- [DB] Composite FK (`security_check_id`, `network_id`) → `security_check` (`id`, `network_id`), on delete cascade.
- [DB] Composite FK (`evidence_id`, `network_id`) → `evidence` (`id`, `network_id`), on delete restrict.
- [DB] Trigger `security_check_evidence_scope` (BEFORE INSERT OR UPDATE): if the evidence has a `transaction_analysis_id`, the check must have the same `transaction_analysis_id`. Private analysis evidence can only support checks of that analysis.

Public evidence (no `transaction_analysis_id`) can support any check on the same network, including wallet-scoped and analysis-scoped checks. Evidence from one network can never support a check on another.

## 9. Findings and Risk Scoring

### 9.1 User-facing classes

Exactly three: confirmed finding, potential risk, unavailable check (PRD 8.3).

- Confirmed findings and potential risks are rows in `security_finding`. Only a completed check with one of those outcomes can be linked to a finding.
- Unavailable checks are `security_check` rows with `status = unavailable`. They are shown as unavailable checks. They are not copied into `security_finding`, to keep one source of truth.
- `no_issue_detected` is a check outcome. It never creates a `security_finding` row.

### 9.2 `security_finding`

A finding is a stable identity for one issue on one target. Repeated monitoring runs that observe the same issue update it instead of creating a new row.

| Field | Type | Notes |
|---|---|---|
| id | uuid PK | |
| finding_key | text | Stable identity: check id, network, target and the specific subject (e.g. spender). Built by the check rule. |
| network_id | text FK → network, on delete restrict | |
| wallet_network_id | uuid null | Wallet scope. [DB] Composite FK (`wallet_network_id`, `network_id`) → `wallet_network` (`id`, `network_id`), on delete restrict. |
| transaction_analysis_id | uuid null | Analysis scope. [DB] Composite FK (`transaction_analysis_id`, `network_id`) → `transaction_analysis` (`id`, `network_id`), on delete restrict. |
| first_check_id | uuid | First run that produced it. [DB] Composite FK (`first_check_id`, `network_id`) → `security_check` (`id`, `network_id`), on delete restrict. |
| latest_check_id | uuid | Most recent completed run that produced it. [DB] Composite FK (`latest_check_id`, `network_id`) → `security_check` (`id`, `network_id`), on delete restrict. |
| classification | enum `confirmed_finding`, `potential_risk` | Must equal `latest_check_id`'s outcome |
| severity | enum `critical`, `high`, `medium`, `low`, `informational` | Proposed scale. Unresolved (section 22). Assigned by deterministic rules. |
| title | text | |
| uncertainty_note | text null | Required for `potential_risk` (PRD 8.3) |
| status | enum `open`, `resolved`, `superseded` | Proposed lifecycle |
| first_seen_at, last_seen_at | timestamptz | |
| resolved_at | timestamptz null | |
| created_at, updated_at | timestamptz | |

Constraints:

- [DB] Partial unique index on (`finding_key`, `wallet_network_id`, `transaction_analysis_id`) `NULLS NOT DISTINCT` where `status = open`. One open finding per issue per scope. `finding_key` alone is not unique: two users may monitor the same address, each through their own wallet network, and each needs their own open finding. `NULLS NOT DISTINCT` needs PostgreSQL 15 and is hand-written SQL.
- Check: `classification = potential_risk` ⇒ `uncertainty_note` not null.
- Check: `status = resolved` ⇒ `resolved_at` not null.
- [DB] Check: `first_seen_at` ≤ `last_seen_at`.
- [DB] Check: `num_nonnulls(wallet_network_id, transaction_analysis_id) <= 1`.
- [DB] Trigger `security_finding_matches_check` (BEFORE INSERT OR UPDATE) rejects the row unless:
  - `first_check_id` and `latest_check_id` both reference checks with `status = completed` and an outcome of `confirmed_finding` or `potential_risk`;
  - `latest_check_id`'s `outcome` equals `classification`;
  - both checks have the same `check_id`, `target_type`, `target_ref` and `network_id` as each other, and the same `wallet_network_id` and `transaction_analysis_id` as the finding (null matching null);
  - the latest check's `created_at` is not earlier than the first check's;
  - on UPDATE, `first_check_id`, `finding_key`, `network_id`, `wallet_network_id` and `transaction_analysis_id` are unchanged (including to or from null), and the new latest check is not earlier than the old one.

  An unavailable check or a `no_issue_detected` outcome can therefore never back a finding, and one finding cannot mix targets or networks.

Proposed update rules (not product decisions):

- A new completed run with the same finding key updates `latest_check_id`, `classification` and `last_seen_at`. A classification change is written to `audit_log`.
- An unavailable run never changes or resolves a finding. The unavailable check is shown on its own.
- When a finding is resolved (for example, the approval is revoked and verified) is defined by the check rule and reviewed with D-23. It is never resolved by the absence of data.

Finding evidence is reached through its checks' evidence. Model output never creates or changes a finding (section 12).

### 9.3 `scoring_version` and `scoring_category_range`

Purpose (**Proposed**): a versioned, documented set of deterministic scoring rules and category ranges.

`scoring_version`: `id` text PK, `rules_reference` text, `provisional` boolean default true, `created_at`. Ranges stay `provisional = true` until D-19 is resolved and calibration is complete (PRD 8.1). [DB] A trigger rejects changes to a version, or to its ranges, once any `risk_assessment` references it. A change in thresholds is a new version.

`scoring_category_range`: (`scoring_version_id`, `category`) PK, `min_score` smallint, `max_score` smallint.

- [DB] Check: 0 ≤ `min_score` ≤ `max_score` ≤ 100.
- [DB] Exclusion constraint on (`scoring_version_id` with =, `int4range(min_score, max_score, '[]')` with &&), so ranges in one version cannot overlap. Requires the `btree_gist` extension.
- [App] The ranges of a version cover 0 to 100 with no gap. Checked by the Risk Assessment Service when the version is created and by a test.

The values are the provisional ranges in PRD 8.1, loaded as data. This document does not set or approve them. They change only through D-19.

**D-19 addition (approved 9 December 2026, migration `20261209000007_scoring_v2_configuration`).** `scoring_version.parameters` (jsonb, nullable) holds the numeric parameters of a version: engine, base points per severity, extra per group, extra maximum, low-confidence penalty, potential-only cap and carry-forward age. It is null for `v1-provisional`, whose parameters stay in code and cannot be edited because the version is in use. `scoring_activation` is the append-only history of which version is active: `id`, `scoring_version_id` FK, `kind` (`initial`, `activate`, `rollback`), `previous_version_id`, `activated_by`, `approved_by`, `reason`, `created_at`. [DB] A trigger refuses UPDATE, DELETE and TRUNCATE for every role. [DB] A trigger on insert refuses a version whose parameters break the scoring invariants (section 9.3 rules in SECURITY_MODEL.md 8), a rollback to a version never activated, and an activator equal to the approver. The active version is the newest row. `cupa_api` and `cupa_worker` can SELECT only. Rows are inserted by the owner role through `scripts/scoring-config.js`. This table is separate from `audit_log`, which stays account scoped.

### 9.4 `risk_assessment`

| Field | Type | Notes |
|---|---|---|
| id | uuid PK | |
| target_type, target_ref, network_id | as in security_check | |
| wallet_network_id | uuid null | Wallet scope. [DB] Composite FK (`wallet_network_id`, `network_id`) → `wallet_network` (`id`, `network_id`), on delete restrict |
| transaction_analysis_id | uuid null | Analysis scope: the Safe Trade report for this analysis. [DB] Composite FK (`transaction_analysis_id`, `network_id`) → `transaction_analysis` (`id`, `network_id`), on delete restrict. |
| score | smallint | [DB] Check: 0 to 100 |
| category | enum `critical`, `high`, `medium`, `low`, `informational` | |
| scoring_version_id | text FK, on delete restrict | |
| explanation | jsonb | Deterministic per-signal contributions. Not model text. |
| calculated_at | timestamptz | |

Contributing checks, findings and unavailable checks are linked through `risk_assessment_check`.

[DB] Check: `num_nonnulls(wallet_network_id, transaction_analysis_id) <= 1`. [DB] Unique: (`id`, `network_id`), the target of the composite key from `risk_assessment_check`.

**Ownership.** A wallet-scoped assessment is owned by `wallet_network → wallet.user_id`. An analysis-scoped assessment is owned by `transaction_analysis.user_id`. A public assessment has no owner. Ownership is never inferred from matching network IDs. The assessment points to its analysis, not the other way round, so an analysis cannot be pointed at another user's assessment.

[DB] Trigger `risk_assessment_category_matches` (BEFORE INSERT OR UPDATE): rejects the row unless a `scoring_category_range` row for `scoring_version_id` and `category` contains `score`. A score and category that disagree under their version cannot be stored.

[DB] Immutable after insert (trigger `risk_assessment_immutable`): score, category, version, target, `network_id`, `wallet_network_id` and `transaction_analysis_id`. A new calculation is a new row.

[App] The Risk Assessment Service computes the score with the version's deterministic rules and picks the category from the same version's ranges. The trigger is a second line of defence, not the calculator.

The score is written only by the Risk Assessment Service. The investigator has no write path to this table (section 20).

### 9.5 `risk_assessment_check`

| Field | Type | Notes |
|---|---|---|
| risk_assessment_id | uuid | PK part |
| security_check_id | uuid | PK part |
| network_id | text | Key column for the composite FKs |
| role | enum `contributing`, `completed_no_issue`, `unavailable` | |

- [DB] Composite FK (`risk_assessment_id`, `network_id`) → `risk_assessment` (`id`, `network_id`), on delete cascade.
- [DB] Composite FK (`security_check_id`, `network_id`) → `security_check` (`id`, `network_id`), on delete restrict.

[DB] Trigger `risk_assessment_check_context` (BEFORE INSERT OR UPDATE) rejects the link unless:

- **Scope.** A wallet-scoped check has the assessment's `wallet_network_id`. An analysis-scoped check has the assessment's `transaction_analysis_id`. A public assessment accepts only public checks. A private assessment may also use public checks (for example, a token check inside a wallet assessment).
- **Target.** When the check and the assessment have the same `target_type`, they have the same `target_ref`.

[App] Whether a public check about a different target (for example, a token held by the wallet) is relevant to the assessment is decided by the Risk Assessment Service. The database cannot express that relevance.

[DB] Trigger `risk_assessment_check_role` (BEFORE INSERT OR UPDATE) enforces:

| Role | Linked check must be |
|---|---|
| `contributing` | `status = completed` and `outcome` in (`confirmed_finding`, `potential_risk`) |
| `completed_no_issue` | `status = completed` and `outcome = no_issue_detected` |
| `unavailable` | `status = unavailable` |

An unavailable check can therefore never be counted as a completed or clean check in an assessment. Every unavailable check relevant to the assessment is linked, so it is always shown beside the score (PRD 8.2).

## 10. Transaction and Approval Intelligence

### 10.1 `transaction`

Purpose: an observed on-chain transaction.

Fields: `id` uuid PK, `network_id` FK, `hash` text, `from_address`, `to_address` text null, `value_raw` numeric(78,0) null, `status` enum `pending`, `confirmed`, `failed`, `unknown`, `block_ref` text null, `block_time` timestamptz null, `source` text, `retrieved_at`. [DB] `network_id` FK on delete restrict. [DB] Unique (`network_id`, `hash`) and (`id`, `network_id`).

Wallet relevance is a join: `wallet_network_transaction` (`wallet_network_id`, `transaction_id`, `network_id`, `direction` enum `inbound`, `outbound`, `self`), PK on (`wallet_network_id`, `transaction_id`). **Proposed.** [DB] Composite FKs (`wallet_network_id`, `network_id`) → `wallet_network` (`id`, `network_id`) and (`transaction_id`, `network_id`) → `transaction` (`id`, `network_id`). A wallet on one network cannot be linked to a transaction on another. Both keys are ON DELETE RESTRICT.

### 10.2 `transaction_analysis`

Purpose: a transaction submitted to CUPA for pre-signing analysis by Safe Trade.

| Field | Type | Notes |
|---|---|---|
| id | uuid PK | |
| user_id | uuid FK → app_user, on delete restrict | Owner. [DB] Immutable after insert. |
| network_id | text FK → network, on delete restrict | [DB] Immutable after insert. |
| intake_method | text | Pending D-21 |
| input_hash | text | Hash of the supplied transaction data |
| input_reference | jsonb | Minimum fields needed for analysis |
| transaction_id | uuid null | Set only if the same transaction is later observed on-chain. [DB] Composite FK (`transaction_id`, `network_id`) → `transaction` (`id`, `network_id`), on delete restrict. [App] Set once, from null; not a scope column. |
| status | enum `pending`, `completed`, `partial`, `failed` | |
| created_at, completed_at | timestamptz | |

[DB] Unique: (`id`, `network_id`), the target of composite keys from `security_check`, `security_finding`, `risk_assessment` and `evidence`.

[DB] Trigger `transaction_analysis_immutable` (BEFORE UPDATE): rejects changes to `user_id`, `network_id`, `input_hash` and `input_reference`.

The v0.3 column `risk_assessment_id` is removed. The report's assessment now references the analysis (`risk_assessment.transaction_analysis_id`, section 9.4). Ownership of the assessment therefore always equals `transaction_analysis.user_id`, and no analysis can reference another user's assessment, on INSERT or UPDATE. The latest report is the newest assessment for the analysis (index on `risk_assessment` (`transaction_analysis_id`, `calculated_at` desc)).

This table has no field that sends, signs or executes anything. Safe Trade is analysis-only while D-14 and D-21 are open. Whether CUPA ever constructs a transaction is D-14 and is not modelled.

### 10.3 `simulation_record`

| Field | Type | Notes |
|---|---|---|
| id | uuid PK | |
| transaction_analysis_id | uuid FK, on delete restrict | Owned through the analysis |
| provider_id | text FK → provider null, on delete restrict | Null when unavailable for lack of a provider |
| status | enum `simulated`, `reverted`, `unavailable` | |
| unavailable_reason | text null | Required when unavailable. [DB] Check: one of the `security_check.unavailable_reason` values (section 8.3), mapped by API_INTEGRATION.md 6.9.1. |
| effects | jsonb null | Normalised simulated effects |
| block_ref | text null | |
| retrieved_at | timestamptz | |

A simulation is evidence of simulated behaviour only (PRD 7.5). An unavailable simulation also produces an unavailable `security_check`. No field records a simulation as a guarantee.

### 10.4 `approval`

Purpose: current known permission state (ARCHITECTURE.md 6, 11).

| Field | Type | Notes |
|---|---|---|
| id | uuid PK | |
| wallet_network_id | uuid | Composite FK below, on delete restrict |
| network_id | text | Key column |
| ecosystem | enum `evm`, `solana` | Key column |
| asset_id | uuid | Composite FK below |
| spender | text | Spender, delegate or authority holder |
| kind | enum `allowance`, `delegate`, `authority` | |
| amount_raw | numeric(78,0) null | |
| is_unlimited | boolean | |
| coverage | enum `complete`, `partial`, `unavailable` | |
| source | text | |
| retrieved_at | timestamptz | |
| state | enum `active`, `revoked`, `unknown` | |

Unique: (`wallet_network_id`, `asset_id`, `spender`, `kind`).

Unique: (`id`, `wallet_network_id`). Exists only so `protective_action` can reference both columns with a composite foreign key (section 11.1).

[DB] Composite FK (`wallet_network_id`, `network_id`, `ecosystem`) → `wallet_network` (`id`, `network_id`, `ecosystem`), on delete restrict. Composite FK (`asset_id`, `network_id`) → `asset` (`id`, `network_id`), on delete restrict. The approval, its wallet and its asset are always on one network.

[DB] Check `approval_kind_matches_ecosystem`: (`kind = allowance` and `ecosystem = evm`) or (`kind` in (`delegate`, `authority`) and `ecosystem = solana`) (SECURITY_MODEL.md 6.3). In v0.2 this was a trigger. The copied `ecosystem` column makes it a plain check.

[DB] Check: `amount_raw` ≥ 0 when not null.

### 10.5 `approval_change`

Append-only history: `id`, `approval_id` FK (on delete cascade, section 19.1), `previous_amount_raw`, `new_amount_raw`, `transaction_id` FK null (on delete restrict), `observed_at`, `source`. [DB] Trigger `approval_change_network` (BEFORE INSERT OR UPDATE) checks that `transaction_id`, when set, is on the approval's network. Supports "approval or permission changes, where supported" (PRD 7.6).

## 11. Protected Actions

### 11.1 `protective_action`

| Field | Type | Notes |
|---|---|---|
| id | uuid PK | |
| wallet_network_id | uuid | Part of the composite FK below. Ownership comes from `wallet_network → wallet → app_user`. |
| approval_id | uuid | The approval being revoked |
| action_type | enum `evm_approval_revocation`, `solana_delegate_revocation` | The Solana value was added by migration `20261208000006` with the D-16 proposal (SPL Revoke of a token account delegate). For it, `tx_hash` is a base58 signature, the intent is the canonical Solana intent, and the eligible approval is `kind = 'delegate'` on Solana. |
| status | enum (section 11.2) | The single source of lifecycle truth |
| payload | jsonb | Prepared unsigned transaction |
| payload_hash | text | Hash of the canonical payload |
| preview | jsonb | What the user sees (SECURITY_MODEL.md 9.4) |
| idempotency_key | text unique | |
| prepared_at | timestamptz | |
| expires_at | timestamptz null | **Proposed. Unresolved** (section 22). No duration is set. |
| tx_hash | text null | Reported by the user's wallet after the user signs and submits |
| status_changed_at | timestamptz | |
| verified_at | timestamptz null | |
| prepared_intent | text | Canonical execution intent of `payload` (section 11.4), built at preparation. [DB] Check: matches the canonical pattern. Immutable. |
| prepared_intent_hash | text | Computed by the `protective_action_hash` BEFORE trigger: `encode(sha256(convert_to(prepared_intent, 'UTF8')), 'hex')`. Any supplied value is overwritten (PO-4). |
| submitted_payload | text null | Canonical execution intent of the transaction found on-chain for `tx_hash` (section 11.4). [DB] Check: matches the canonical pattern. Set only by the verification worker. |
| submitted_payload_hash | text null | Computed by the same trigger over `submitted_payload`. Null until compared. |
| payload_compared_at | timestamptz null | When the comparison was stored |
| payload_mismatch | boolean null | Computed by the same trigger: `submitted_payload_hash <> prepared_intent_hash`. Null until compared. |
| onchain_status | enum `succeeded`, `reverted` null | Execution result from the transaction receipt. Null when unknown or inconclusive. Set only by the verification worker. |
| submitted_tx_details | jsonb null | Supporting evidence (section 11.4): nonce, gas limit, gas price, max fee per gas, max priority fee per gas, transaction hash, block number and hash, receipt status, retrieval time, provider, and any canonicalisation error. Never part of the comparison. |
| created_at, updated_at | timestamptz | |

The earlier `user_id`, `owner_decision` and `verification_result` columns are removed. Ownership is derived through `wallet_network`, so it cannot disagree with the approval. The owner's decision and the verification result are both expressed by `status`, so they cannot contradict it.

**Ownership integrity.** Composite FK (`approval_id`, `wallet_network_id`) → `approval` (`id`, `wallet_network_id`), on delete restrict. The action can only reference an approval on the same wallet network, and therefore the same wallet and the same user. Lookups by user join through `wallet_network` and `wallet`.

**Eligibility trigger** [DB] `protective_action_eligibility` (BEFORE INSERT, and BEFORE UPDATE when `status` changes to `presented`) rejects the row unless all of these hold:

- The wallet behind `wallet_network_id` has `access_type = connected` and `removed_at` is null.
- That wallet has a `wallet_connection` row with `status = connected`.
- The network's ecosystem is `evm`.
- The approval has `kind = allowance` and `state = active`.

The trigger reads the `wallet` row and the connected `wallet_connection` row `FOR SHARE` (section 20.1). The rule applies at preparation and presentation only. Recording a `tx_hash` after the owner has already signed is not blocked by a later disconnection, because the transaction exists on-chain whatever CUPA's connection state.

Watch-only wallets therefore cannot create protective actions at the database level, and an action cannot be presented after the wallet was disconnected or changed to watch-only. The backend runs the same checks first, together with the fresh permission retrieval and ownership checks in SECURITY_MODEL.md 9.3. Both layers stay.

**Initial state.** [DB] Check on insert (inside `protective_action_validate_insert`, BEFORE INSERT, section 11.2): `status = prepared`, `tx_hash` null, `verified_at` null. No other initial status is accepted.

**Immutability.** [DB] Trigger `protective_action_immutable` (BEFORE UPDATE) rejects changes to `payload`, `payload_hash`, `prepared_intent`, `preview`, `action_type`, `approval_id`, `wallet_network_id` and `idempotency_key`. Application roles have no DELETE on this table.

**Duplicate prevention.** Partial unique index on (`approval_id`) where `status` in (`prepared`, `presented`, `submitted_by_owner`, `verification_pending`) (SECURITY_MODEL.md 9.5).

**Checks:**

- `status` in (`submitted_by_owner`, `verification_pending`, `verified_successful`, `verified_failed`, `unverified`) ⇒ `tx_hash` not null.
- `status` in (`prepared`, `presented`, `rejected`, `cancelled`, `expired`) ⇒ `tx_hash` null.
- `status` in (`verified_successful`, `verified_failed`, `unverified`) ⇒ `verified_at` not null.
- `submitted_payload` and `payload_compared_at` are both null or both not null (the hash and mismatch follow by generation).
- `submitted_payload` not null ⇒ `tx_hash` not null.
- `status` not in (`verified_successful`, `verified_failed`, `unverified`) ⇒ `submitted_payload`, `onchain_status` and `submitted_tx_details` null.
- `status = verified_successful` ⇒ `submitted_payload = prepared_intent` and `onchain_status = succeeded`.
- `status = verified_failed` ⇒ `submitted_payload` not null and (`submitted_payload <> prepared_intent` or `onchain_status = reverted`).
- `status = unverified` ⇒ `submitted_payload` null, or (`submitted_payload = prepared_intent` and `onchain_status` null).
- `submitted_tx_details`, when set, is a JSON object with none of the keys `r`, `s`, `v`, `yParity`, `signature`, `raw`, `rawTransaction`.

These checks compare the canonical strings directly, so they do not depend on the hash columns. With them, each combination of comparison and execution result allows exactly one terminal status:

| Comparison | `onchain_status` | Only allowed status |
|---|---|---|
| Match | `succeeded` | `verified_successful` |
| Match | `reverted` | `verified_failed` |
| Match | null (inconclusive) | `unverified` |
| Mismatch | any | `verified_failed` |
| Not possible (transaction not found, missing field, invalid encoding) | any | `unverified` |

**Payload comparison** (product-owner decision PO-3; SECURITY_MODEL.md T-13, 9.6, 19).

- Meaning: CUPA compares the canonical execution intent of the transaction the owner's wallet submitted with the intent CUPA prepared. A mismatch means CUPA could not verify that the prepared action was executed, even if the submitted transaction succeeded on-chain. It then ends in `verified_failed`.
- A match is necessary for `verified_successful` but not sufficient: the receipt must also show success. An unavailable or inconclusive on-chain result is never successful.
- Authority: the verification worker (`cupa_worker`) is the only role with UPDATE on `submitted_payload`, `payload_compared_at`, `onchain_status`, `submitted_tx_details` and `verified_at` (section 20.3). The hashes and `payload_mismatch` are set by the `protective_action_hash` trigger on every insert and update, which overwrites any supplied value, and no role is granted INSERT or UPDATE on those three columns (PO-4). The database derives the comparison from the two stored canonical strings, so the worker's code, the API or a model cannot record a result that differs from them. The investigator has no write access to `protective_action` (section 12.3) and reads verification status only.
- When: once, on the move from `verification_pending` to `verified_successful`, `verified_failed` or `unverified`. [DB] `protective_action_validate_transition` rejects setting the comparison and execution columns on any other update and rejects any later change. `cupa_api` cannot make that move, because it has no UPDATE on `verified_at`, which those statuses require.
- Evidence: both canonical strings, both hashes and the supporting fields are kept. A mismatch is explained by comparing the two strings field by field.

No field stores a signature, private key or signing credential. CUPA never signs or submits.

### 11.2 Lifecycle states and transitions

Statuses cover lifecycle steps 5 to 10 (SECURITY_MODEL.md 9.2). Steps 1 to 4 live in the incidents, investigations and findings that come before preparation.

| From | Allowed to | Meaning |
|---|---|---|
| (insert) | `prepared` | Step 5. Unsigned payload stored. |
| `prepared` | `presented`, `cancelled`, `expired` | Step 6. Shown to the owner. |
| `presented` | `submitted_by_owner`, `rejected`, `cancelled`, `expired` | Step 7. The owner signed and submitted in their wallet, or rejected. |
| `submitted_by_owner` | `verification_pending` | Step 8. Tracking. |
| `verification_pending` | `verified_successful`, `verified_failed`, `unverified` | Step 9. On-chain state checked and payload compared. The target is fixed by the comparison table in section 11.1. |
| `rejected`, `cancelled`, `expired`, `verified_successful`, `verified_failed`, `unverified` | none | Terminal. Step 10 records the outcome. |

Validation and event writing are separate triggers. A BEFORE trigger runs before the action row exists, so it cannot insert an event that references the row: the event's foreign key to `protective_action.id` is immediate and would fail. Events are therefore written only by AFTER ROW triggers, once the row exists.

| Trigger | Timing | Responsibility | Writes |
|---|---|---|---|
| `protective_action_validate_insert` | BEFORE INSERT, for each row | Rejects any status other than `prepared`; requires `tx_hash` null and `verified_at` null; sets `status_changed_at` | nothing |
| `protective_action_validate_transition` | BEFORE UPDATE, for each row (every update, not only `UPDATE OF status`, so no column change can skip it) | Rejects any status change not in the table above; rejects setting or changing `tx_hash` except on the move to `submitted_by_owner`; rejects setting `verified_at` except on the move to a `verified_*` or `unverified` status; rejects setting `submitted_payload`, `payload_compared_at`, `onchain_status` or `submitted_tx_details` except on that same move, and rejects any later change to them; rejects any update to a row in a terminal status; sets `status_changed_at` only when an accepted status change occurs | nothing |
| `protective_action_hash` | BEFORE INSERT OR UPDATE, for each row. Fires after the validation triggers (name order) | Sets `prepared_intent_hash`, `submitted_payload_hash` and `payload_mismatch` from the stored canonical strings, overwriting any supplied value (PO-4) | nothing else |
| `protective_action_event_on_insert` | AFTER INSERT, for each row. `SECURITY DEFINER` function owned by `cupa_event_writer` (section 20.2) | Inserts one `protective_action_event` with `protective_action_id = NEW.id`, `from_status` null, `to_status = NEW.status`, `occurred_at = NEW.status_changed_at`, and the actor and detail below | `protective_action_event` only |
| `protective_action_event_on_status_change` | AFTER UPDATE, for each row, `WHEN (OLD.status IS DISTINCT FROM NEW.status)`. `SECURITY DEFINER` function owned by `cupa_event_writer` (section 20.2) | Inserts one `protective_action_event` with `from_status = OLD.status`, `to_status = NEW.status`, `occurred_at = NEW.status_changed_at`, and the actor and detail below | `protective_action_event` only |

`protective_action_eligibility` (section 11.1) and `protective_action_immutable` are also BEFORE triggers and write nothing. The four validation, eligibility and immutability functions and the hash function run as the invoking role (`SECURITY INVOKER`), with `search_path = pg_catalog, pg_temp`. Only the two event-writing functions are `SECURITY DEFINER`.

**Ordering guarantees.**

- The initial event is inserted only after the action row exists, so its foreign key always resolves.
- A rejected insert or transition raises an error in a BEFORE trigger. No row is written and no AFTER trigger runs, so no event is created.
- Each accepted status change fires the AFTER UPDATE trigger once for that row, so it creates exactly one event. An update that leaves `status` unchanged (for example a change to `updated_at` only) does not match the `WHEN` condition and creates no event.
- AFTER ROW triggers run inside the same statement and transaction. If the event insert fails, the statement fails and the action insert or status change rolls back with it.

**Actor and detail.** A trigger cannot know who caused the change. [App] The service that inserts or updates the action sets the transaction-local settings `cupa.actor` (`user` or `system`) and, optionally, `cupa.event_detail` (jsonb) with `set_config(..., true)` in the same transaction. [DB] The event-writing functions read them with `current_setting('cupa.actor', true)` and `current_setting('cupa.event_detail', true)`; if `cupa.actor` is unset, empty or not a valid `actor` value, the function raises and the whole change rolls back. These settings only label the event; they cannot change the action or bypass any validation.

**Actor attribution security boundary.**

1. `cupa.actor` is attribution context supplied by the application. It records which backend path made the change.
2. PostgreSQL does not verify that the value is true. It checks only that the value is present and is a valid `actor` value.
3. Any database role that can issue SQL can generally set a custom transaction-local setting such as `cupa.actor`. The setting is not protected by grants.
4. [App] Only trusted backend services (`cupa_api`, `cupa_worker`) connect to the database (section 20). No client, browser or model connects directly.
5. [App] API handlers and background workers set `cupa.actor` explicitly in every transaction that inserts a protective action or changes its status, with `set_config(..., true)` so the value ends with the transaction. The database cannot tell a transaction-local value from a session-level one. [App] Code never sets these settings at session level. The reset strategy is in section 20.5: settings are only ever transaction-local, each transaction checks they are empty before setting them, and no reset command is issued inside a transaction.
6. [App] A value from the client never sets `cupa.actor` directly. The backend sets `user` only after it has authenticated the owner on the server and the request is the owner's own action. It sets `system` for worker-driven changes. Request fields, headers or model output are never copied into it.
7. Actor attribution is a record of what the backend reported. It is not cryptographic proof of identity. It must not be used as an authorization input.
8. [DB] A missing, empty or unsupported `cupa.actor` value makes the event trigger raise. The action insert or status change then rolls back.

**Event detail validation.** `cupa.event_detail` is optional.

- [App] The service validates it before setting it: it must parse as a JSON object, stay within a maximum size set at implementation, and use only documented keys. No size is fixed here.
- [DB] The event triggers treat a null or empty-string `cupa.event_detail` as absent and store a null `detail`. `current_setting('cupa.event_detail', true)` returns an empty string, not null, once the setting has been used earlier on the same connection, so empty must not be read as invalid JSON. Any other value that is not a valid JSON object or that exceeds the maximum size is rejected, which rolls back the change.
- [App] It never contains private keys, seed phrases, credentials, session tokens, provider keys or other secrets. Values that may carry such data go through the same secret redaction as `investigation.request_text` before the setting is made.
- [DB] The triggers read it only to copy it into `protective_action_event.detail`. It is never read by `protective_action_validate_insert`, `protective_action_validate_transition`, `protective_action_eligibility` or `protective_action_immutable`, so it cannot influence lifecycle validation or bypass any restriction.

Application roles cannot skip these triggers under the privilege model in section 20.1. No status after `presented` is reachable except through `submitted_by_owner`, which needs a `tx_hash` from the owner's wallet. A submitted transaction is never recorded as successful without passing `verification_pending`.

`expired` is **proposed and unresolved**. Whether prepared actions expire, after how long, and what sets the status are open (section 22). If adopted, an expired action is never presented, and a new action must be prepared from freshly retrieved permission state (SECURITY_MODEL.md 9.3).

### 11.3 `protective_action_event`

Append-only lifecycle history: `id`, `protective_action_id` FK (on delete restrict, immediate), `from_status` (null for the insert event), `to_status`, `actor` enum `user`, `system`, `occurred_at`, `detail` jsonb. [DB] Runtime application roles can create lifecycle events only through the two approved AFTER triggers `protective_action_event_on_insert` and `protective_action_event_on_status_change` (section 11.2), in the same transaction as the action insert or status change. `cupa_migrate` retains inherent table-owner privileges; it is trusted, elevated and never used at runtime. `cupa_retention` retains its D-10 deletion privileges. [DB] Privileges (section 20.2): `cupa_api` and `cupa_worker` have SELECT only, so a direct INSERT, UPDATE or DELETE by a runtime role fails with a permission error. `cupa_event_writer` is the only role explicitly granted INSERT. It is a dedicated NOLOGIN event-writer role, not a runtime application role. It owns the two event-writing functions and is reached only through them, so runtime application roles can create lifecycle events only through those two `SECURITY DEFINER` trigger functions. No runtime application role (`cupa_api`, `cupa_worker`, `cupa_retention`) may receive INSERT. `cupa_event_writer` is not the only database role able to insert rows: the table owner, `cupa_migrate`, holds every privilege on the table by ownership, without any grant. That is accepted because `cupa_migrate` is the trusted migration principal and is never used by runtime code (section 20). `cupa_retention` has SELECT and DELETE, for the D-10 procedure only. No runtime role has UPDATE, and this table has no trigger of its own. `actor` and `detail` come from `cupa.actor` and `cupa.event_detail` and follow the attribution boundary in section 11.2: `actor` is attribution, not proof of identity. [App] Mirrored into `audit_log` by the service that changes the status. Owned through its action, so it can be shown to the action's owner.

### 11.4 Canonical execution intent

Product-owner decision PO-3. Applies to `evm_approval_revocation`, the only approved action type. Any new action type needs its own canonical form.

**Fields compared** (the execution intent):

| Key | Source on the prepared side | Source on the submitted side | Normalisation |
|---|---|---|---|
| `chainId` | Network's `chain_id` | Transaction `chainId` | Decimal integer string, no sign, no leading zeros |
| `data` | Prepared calldata | Transaction `input` | Lowercase hex, `0x` prefix, even number of digits; empty calldata is `0x` |
| `from` | Wallet address | Transaction `from` | Lowercase hex, `0x` prefix, 40 digits |
| `to` | Approval token contract | Transaction `to` | Lowercase hex, `0x` prefix, 40 digits. A null `to` is a missing field. |
| `value` | `0` for a revocation | Transaction `value` | Exact decimal integer string in wei, no leading zeros (`0` for zero). Hex quantities are converted exactly, never through floating point. |

**Canonical JSON.** One object with exactly these five keys, in the order `chainId`, `data`, `from`, `to`, `value`, every value a JSON string, no whitespace, UTF-8. This is the RFC 8785 (JCS) serialisation of that object. Example:

```
{"chainId":"1","data":"0x095ea7b3…","from":"0x…","to":"0x…","value":"0"}
```

[DB] Both `prepared_intent` and `submitted_payload` must match the pattern `^\{"chainId":"[1-9][0-9]*","data":"0x([0-9a-f]{2})*","from":"0x[0-9a-f]{40}","to":"0x[0-9a-f]{40}","value":"(0|[1-9][0-9]*)"\}$`.

**Hash.** SHA-256 over the UTF-8 bytes of the canonical string, lowercase hex. Computed by the database (the `protective_action_hash` BEFORE trigger, PO-4), never supplied by the application.

**Rules.**

- The same canonicalisation function builds both sides. Provider response objects are never hashed; only the five extracted, normalised values are.
- A missing field, a field that cannot be normalised, or a transaction that cannot be retrieved makes the comparison impossible. No `submitted_payload` is stored, the reason is kept in `submitted_tx_details`, and the action can only end `unverified`.
- Supporting fields (nonce, gas limit, gas price, max fee per gas, max priority fee per gas, transaction hash, block information) are recorded in `submitted_tx_details` for evidence and never cause a mismatch, because the wallet may set them.
- No signature, private key, seed phrase or raw signed transaction is stored.

## 12. AI Security Investigation

### 12.1 `investigation`

| Field | Type | Notes |
|---|---|---|
| id | uuid PK | |
| user_id | uuid FK → app_user, on delete restrict | |
| request_text | text | After secret redaction (SECURITY_MODEL.md 18, T-01) |
| investigation_type | text | |
| target_type, target_ref | null | Resolved target |
| network_id | text FK → network null, on delete restrict | Network of the resolved target |
| status | enum `pending`, `running`, `completed`, `partial`, `failed` | |
| result | jsonb null | Structured result referencing checks and findings |
| explanation | text null | Model-generated. Stored apart from evidence (ARCHITECTURE.md 11). |
| model_provider, model_name | text null | Metadata only. Values depend on D-4. |
| created_at, completed_at | timestamptz | |

Follow-ups in a conversation are separate `investigation` rows linked by `parent_investigation_id` (Proposed; null; [DB] composite FK (`parent_investigation_id`, `user_id`) → investigation (`id`, `user_id`), on delete restrict, so a follow-up can only point at the same user's investigation). [DB] Unique: (`id`, `user_id`), the target of that key, and (`id`, `network_id`), the target of the key from `investigation_incident` (section 12.4). `user_id` is immutable after insert, and `network_id` may change only once, from null to a value (trigger `investigation_immutable`). A session entity is not proposed.

Full prompts are not stored. `request_text` is the user's redacted request. Retention pending D-10.

### 12.2 `investigation_tool_call`

`id`, `investigation_id` FK (on delete cascade), `tool_id` text, `arguments` jsonb (validated, then passed through the same secret redaction as `request_text` before storage), `status` enum `succeeded`, `failed`, `refused`, `started_at`, `finished_at`, `error_type`. Records tool selection and execution (AGENT_SPECIFICATION.md 18).

### 12.3 `investigation_evidence`

Links an investigation to what it cites.

| Field | Type | Notes |
|---|---|---|
| id | uuid PK | |
| investigation_id | uuid FK → investigation, on delete cascade | |
| security_check_id | uuid FK null, on delete restrict | |
| security_finding_id | uuid FK null, on delete restrict | |
| evidence_id | uuid FK null, on delete restrict | |
| risk_assessment_id | uuid FK null, on delete restrict | |
| transaction_analysis_id | uuid FK null, on delete restrict | |

[DB] Check: `num_nonnulls(security_check_id, security_finding_id, evidence_id, risk_assessment_id, transaction_analysis_id) = 1`. Every reference has real referential integrity and maps to a normal Prisma relation.

[DB] Trigger `investigation_evidence_owner` (BEFORE INSERT OR UPDATE, including updates to `investigation_id`) resolves the owner of the cited record and rejects the row unless it is the investigation's `user_id`:

| Cited record | Owner resolved through |
|---|---|
| `transaction_analysis` | `transaction_analysis.user_id` |
| `security_check`, `security_finding`, `risk_assessment` with `wallet_network_id` | `wallet_network → wallet.user_id` |
| `security_check`, `security_finding`, `risk_assessment` with `transaction_analysis_id` | `transaction_analysis.user_id` |
| `evidence` with `transaction_analysis_id` | `transaction_analysis.user_id` |
| Any of these with no scope column set | Public. No owner. Any investigation may cite it. |

Because the scope columns on cited records are immutable (sections 8.3, 9.2, 9.4, 14.4), an accepted link cannot later become cross-user through an update of the cited record. Wallet removal (`removed_at`) does not change ownership.

**Rule:** the investigator reads evidence, checks, findings and assessments only through application services, scoped to the requesting user (section 20). It cannot insert or update `security_finding`, `risk_assessment`, `risk_assessment_check` or `protective_action`. Findings come only from deterministic checks. A protective action is prepared only by Approval Guardian (AGENT_SPECIFICATION.md 11.5).

### 12.4 `investigation_incident`

Product-owner decisions PO-1 and PO-2 (section 22). Links an investigation to the incidents it relates to (PRD 7.9). Many-to-many: one investigation can relate to several incidents, and one incident to several investigations. It is a dedicated link table. `investigation_evidence` does not cite incidents.

| Field | Type | Notes |
|---|---|---|
| investigation_id | uuid not null | PK part |
| incident_id | uuid not null | PK part |
| user_id | uuid not null | Key column. Owner of both sides. |
| network_id | text not null | Key column. Network of both sides. |
| created_at | timestamptz | |

The incident may have either origin (section 16.2). This table holds **additional** related investigations. The originating investigation of an investigation-originated incident is recorded in `incident.investigation_id`, never here.

[DB] Primary key: (`investigation_id`, `incident_id`). It rejects a duplicate link between the same investigation and incident.

[DB] Unique on `investigation`: (`id`, `network_id`), in addition to (`id`, `user_id`) (section 12.1).

[DB] Foreign keys, all ON DELETE RESTRICT and ON UPDATE RESTRICT:

- (`investigation_id`, `user_id`) → `investigation` (`id`, `user_id`).
- (`investigation_id`, `network_id`) → `investigation` (`id`, `network_id`). `network_id` is not null, so an investigation without a resolved network cannot be linked.
- (`incident_id`, `user_id`, `network_id`) → `incident` (`id`, `user_id`, `network_id`). The incident's owner and network, whichever its origin, must equal the investigation's.

[DB] Trigger `investigation_incident_not_origin` (BEFORE INSERT OR UPDATE) rejects a row whose `investigation_id` equals the incident's `investigation_id`. It is `SECURITY INVOKER` with a fixed `search_path` and only reads `incident`.

[DB] Every column the rules depend on is immutable: `investigation.user_id`, `incident.user_id`, `incident.network_id`, `incident.investigation_id`, and `investigation.network_id` once set (trigger `investigation_immutable`). The `incident.user_id` of a monitoring-originated incident is checked against `wallet_network → wallet.user_id` by `incident_owner`. An accepted link therefore cannot later become cross-user or cross-network.

[DB] Privileges: `cupa_api` and `cupa_worker` have SELECT and INSERT. No application role has UPDATE. DELETE is granted only to `cupa_retention` (section 20.1). The foreign keys and the trigger still hold on UPDATE, as a second layer.

Indexes: the primary key serves lookups by investigation. (`incident_id`) serves lookups by incident and the RESTRICT check on incident deletion.

Deletion: a link is never cascaded. It blocks deletion of its investigation and its incident, and is deleted first by `cupa_retention` in the section 19.2 order. Retention pending D-10.

## 13. Notifications

### 13.1 `notification`

In-app notifications are an internal service in the initial release (PRD 9.5, 14).

| Field | Type | Notes |
|---|---|---|
| id | uuid PK | |
| user_id | uuid FK → app_user, on delete restrict | Recipient |
| incident_id | uuid FK null, on delete restrict | Changed from SET NULL in the consolidation audit, so an incident cannot be deleted while notifications cite it (section 19.2). |
| kind | text | |
| title, body | text | No secrets |
| dedup_key | text | Built from the incident id and `incident.revision`, so each material change can notify once |
| read_at | timestamptz null | |
| created_at | timestamptz | |

[DB] Unique: (`user_id`, `dedup_key`). What counts as a material change, and so increments the revision, follows D-23.

[DB] Trigger `notification_incident_owner` (BEFORE INSERT OR UPDATE): when `incident_id` is set, `incident.user_id` must equal `user_id`, for either incident origin (section 16.2). A user can never be notified about another user's incident.

### 13.2 `notification_preference`

`id`, `user_id` FK (on delete restrict), `channel` enum `in_app` (email and telegram values added only after D-7, D-8), `enabled` boolean, `settings` jsonb (thresholds pending D-23), `updated_at`. Unique (`user_id`, `channel`).

### 13.3 `notification_delivery`

Per-channel delivery attempts: `id`, `notification_id` FK (on delete cascade), `channel`, `status` enum `pending`, `delivered`, `failed`, `attempt`, `attempted_at`, `error_type`. For the first release only `in_app` is defined. External channels are pending D-7 and D-8. No external recipient addresses are stored until then.

## 14. Providers and Evidence

### 14.1 `provider`

`id` text PK, `category` text, `status` enum `proposed`, `under_evaluation`, `approved`, `verified` (API_INTEGRATION.md 4), `decision_ref` text, `adapter_version` text, `updated_at`. No credentials (section 20).

### 14.2 `provider_coverage`

Coverage matrix (API_INTEGRATION.md 7.1): `provider_id` FK, `network_id` FK (both on delete restrict), `capability` text, `coverage_status` enum `supported`, `partial`, `unsupported`, `unverified` default `unverified`, `verified_at`, `last_success_at`, `last_failure_at`, `failure_reason`, `notes`. PK (`provider_id`, `network_id`, `capability`).

### 14.3 `provider_request`

Purpose (**Proposed**): metadata about each provider call, for evidence and health tracking.

`id`, `provider_id` FK, `network_id` FK null (null only for requests not about one network, such as health probes; such requests can never back evidence, section 14.4), `operation` text, `status` enum `succeeded`, `failed`, `partial`, `error_type` null, `http_status` integer null, `latency_ms` integer, `attempt` integer, `requested_at`, `job_id` FK null (on delete set null; non-scope). `provider_id` and `network_id` FKs are on delete restrict. No request headers, keys or full URLs with keys.

[DB] Unique: (`id`, `network_id`), the target of the composite key from `evidence` (PostgreSQL treats nulls as distinct, so rows with a null network never match). [DB] Trigger `provider_request_immutable` (BEFORE UPDATE): rejects changes to `provider_id`, `network_id` and `requested_at`.

### 14.4 `evidence`

| Field | Type | Notes |
|---|---|---|
| id | uuid PK | |
| provider_request_id | uuid null | Null for internal sources. [DB] Composite FK (`provider_request_id`, `network_id`) → `provider_request` (`id`, `network_id`), on delete restrict. |
| source_type | enum `provider`, `rpc`, `static_analysis`, `simulation`, `internal` | |
| source | text | Provider id or internal service |
| network_id | text FK → network, on delete restrict | |
| transaction_analysis_id | uuid null | Analysis scope: evidence derived from a transaction a user submitted (for example simulation output). Null for public on-chain or market evidence. [DB] Composite FK (`transaction_analysis_id`, `network_id`) → `transaction_analysis` (`id`, `network_id`), on delete restrict. |
| target_type, target_ref | | |
| data_timestamp | timestamptz null | |
| retrieved_at | timestamptz | |
| freshness | enum `current`, `stale` | |
| content | jsonb | Normalised extract needed to explain the result |
| content_hash | text | |
| raw_ref | text null | Pointer to a retained raw response, if any |

[DB] Unique: (`id`, `network_id`), the target of the composite key from `security_check_evidence`.

**Provider request network.** The composite key above only matches a `provider_request` row whose `network_id` equals the evidence's `network_id`. A request with a null `network_id` has no matching (`id`, `network_id`) pair, so the database rejects it as the source of network-scoped evidence. A null network is never read as "same network". Network-agnostic requests (for example a provider health probe) stay valid for health tracking but cannot back evidence. An adapter that retrieves data for a specific network records that network on its request (API_INTEGRATION.md 6.10). [App] none beyond setting the request's network correctly.

[DB] Trigger `evidence_immutable` (BEFORE UPDATE): rejects changes to `provider_request_id`, `network_id`, `transaction_analysis_id`, `target_type`, `target_ref`, `content`, `content_hash`, `retrieved_at` and `source`. Evidence is a fixed record of what was observed.

Wallet-scoped evidence is not modelled. Evidence about a wallet's on-chain state is public chain data. The wallet link lives on the check, not the evidence.

**Raw responses.** Not stored by default. Retained only when a normalised extract cannot show why a result was reached, for example a confirmed finding that depends on a specific provider field. When retained: stored in a restricted table or storage location, credentials and headers stripped, access limited to the worker and operations role, deleted per D-10. Retention period: **pending D-10**.

**Rule:** an unavailable provider response produces a `provider_request` with `status = failed` and a `security_check` with `status = unavailable`. It never produces an `evidence` row that supports a `no_issue_detected` outcome.

Required evidence fields (SECURITY_MODEL.md 7.5, AGENT_SPECIFICATION.md 9.1) are covered by `security_check` plus `evidence`: check ID and version, check type, network, target, status, classification or outcome, evidence, data source, retrieval timestamp, freshness, confidence, failure reason.

## 15. Background Job Persistence

The approved first-release direction is a PostgreSQL-backed queue (ARCHITECTURE.md 14). It is not yet implemented. Redis is a future scaling option.

### 15.1 `job`

| Field | Type | Requirement served |
|---|---|---|
| id | uuid PK | Durable storage |
| job_type | text | Restricted to registered types (SECURITY_MODEL.md 16) |
| payload | jsonb | Ids and parameters only. No secrets. |
| status | enum `pending`, `running`, `succeeded`, `failed`, `cancelled` | Visibility |
| priority | smallint default 0 | Proposed. Interactive work before background work (API_INTEGRATION.md 10). |
| attempts | integer default 0 | Retry |
| max_attempts | integer | Retry |
| available_at | timestamptz | Backoff and scheduling |
| locked_by | text null | Worker id |
| locked_at | timestamptz null | |
| lock_expires_at | timestamptz null | Recovery after restart |
| dedup_key | text null | Deduplication |
| last_error | text null | Safe message |
| completed_at | timestamptz null | |
| created_at, updated_at | timestamptz | |

Constraints and indexes:

- Partial unique index on `dedup_key` where `status in (pending, running)`. A duplicate enqueue is a no-op.
- Partial index on (`priority` desc, `available_at`) where `status = pending`, matching the claim order.
- Index on `lock_expires_at` where `status = running`, for recovery.
- Check: `attempts <= max_attempts`, `attempts` ≥ 0, `max_attempts` ≥ 1.
- Check: `status = succeeded` ⇒ `completed_at` not null.
- Check: `status = running` ⇒ `locked_by`, `locked_at` and `lock_expires_at` not null. `status` ≠ `running` ⇒ all three null. A claimed job always has a recoverable lock, and a released job holds none.
- [App] `payload` refers only to ids the job type expects; the database does not validate them. Handlers re-read every referenced row and treat a missing row as a permanent failure, never as success.

### 15.2 Claiming

A worker claims with `SELECT ... FOR UPDATE SKIP LOCKED`, ordered by priority and `available_at`, then sets `status = running`, `locked_by`, `locked_at`, `lock_expires_at` and increments `attempts` in the same transaction. Concurrency is controlled by the number of workers and a per-type limit in configuration.

### 15.3 Abandoned locks

A recovery sweep finds `running` jobs whose `lock_expires_at` has passed. If `attempts < max_attempts`, the job returns to `pending` with backoff. Otherwise it becomes `failed`. Long jobs extend `lock_expires_at` while running.

### 15.4 Failure

Retryable errors set `pending` with a later `available_at`. A job that exhausts its retries becomes `failed`, keeps `last_error`, and stays visible. It is never marked `succeeded`. Job handlers are idempotent: side effects use the keys on `security_check.run_key`, `incident.dedup_key`, `notification.dedup_key` and `protective_action.idempotency_key`.

## 16. Audit and Operational Records

### 16.1 `audit_log`

| Field | Type | Notes |
|---|---|---|
| id | uuid PK | |
| occurred_at | timestamptz | |
| actor_type | enum `user`, `system`, `worker`, `operator` | |
| actor_id | text null | |
| subject_user_id | uuid null | **Proposed.** The user the event concerns. Plain column, not a foreign key, so audit rows survive user deletion handling under D-10. See rules below. |
| action | text | e.g. `wallet.connected`, `protective_action.prepared` |
| target_type, target_id | text | |
| outcome | enum `success`, `failure`, `refused` | |
| detail | jsonb | No keys, seed phrases or credentials |
| is_model_generated | boolean default false | Marks model content apart from verified evidence (SECURITY_MODEL.md 17) |

Covers the events in SECURITY_MODEL.md 17 and PRD 10.4, plus administrative and configuration changes.

**Tamper resistance.** Append-only for application code (SECURITY_MODEL.md 17): the application roles have INSERT and SELECT only. Trigger `audit_log_append_only` rejects UPDATE and DELETE for every role except `cupa_retention`. This protects against application faults. It is not cryptographic immutability, and the document does not claim that.

**Activity history.** ARCHITECTURE.md 8 records the lifecycle outcome in "the audit log". SECURITY_MODEL.md 9.2 and AGENT_SPECIFICATION.md 11.3 say "activity history". Whether user-facing activity history is a filtered view of `audit_log` or a separate owned record is **unresolved** (section 22). This schema does not choose. The audit log stays a security record. It is not treated as activity history until the decision is made.

Rules for `subject_user_id` (proposed):

- [App] Set by the server from the authoritative owner of the target at write time (for example `wallet.user_id` through the wallet network). Never taken from client input or from the model.
- [DB] Not a foreign key, so it is not validated by the database. It is therefore **not** sufficient on its own as an ownership boundary.
- No user-facing feature reads `audit_log` until the activity-history decision is made. If it becomes the source of activity history, each read must filter by `subject_user_id` and also re-check ownership of the target, and the fields shown must be chosen so internal details are not exposed.
- If a separate activity history is chosen instead, it is a new owned table and `subject_user_id` is used only for internal review.

`protective_action_event` is owned through its action and can already be shown to the action's owner.

### 16.2 Incidents (domain D)

Product-owner decision PO-2. An incident has exactly one origin: wallet monitoring or a security investigation.

`incident`:

| Field | Type | Notes |
|---|---|---|
| id | uuid PK | |
| wallet_network_id | uuid null | Monitoring origin. |
| investigation_id | uuid null | Investigation origin. |
| user_id | uuid FK → app_user, on delete restrict | Owner. Key column. |
| network_id | text FK → network, on delete restrict | Network. Key column. Never null. |
| severity | enum | Same proposed scale as findings |
| status | enum `open`, `resolved` | |
| dedup_key | text | Event identity and scope (SECURITY_MODEL.md 13.1) |
| revision | integer default 1 | Incremented on a material change (D-23) |
| detected_at, updated_at | timestamptz | |
| resolved_at | timestamptz null | |

[DB] Check: `num_nonnulls(wallet_network_id, investigation_id) = 1`. Monitoring-originated rows have `wallet_network_id` set and `investigation_id` null; investigation-originated rows the reverse.

[DB] Foreign keys, all ON DELETE RESTRICT:

- (`wallet_network_id`, `network_id`) → `wallet_network` (`id`, `network_id`). The incident's network is the wallet network's network.
- (`investigation_id`, `user_id`) → `investigation` (`id`, `user_id`). The owner is the investigation's owner.
- (`investigation_id`, `network_id`) → `investigation` (`id`, `network_id`). The network is the investigation's network. `network_id` is not null, so an investigation without a resolved network cannot originate an incident, and an incident cannot name an investigation on another network.

[DB] Trigger `incident_owner` (BEFORE INSERT OR UPDATE): for a monitoring-originated row, `user_id` must equal the owner resolved through `wallet_network → wallet.user_id`. The investigation origin is enforced by the foreign keys above.

[DB] Immutable after insert (trigger `incident_immutable`): `wallet_network_id`, `investigation_id`, `user_id`, `network_id` and `dedup_key`.

[DB] Unique: (`id`, `wallet_network_id`), (`id`, `network_id`) and (`id`, `user_id`, `network_id`), the targets of the keys from `incident_check`, `investigation_incident` and `notification`.

**Ownership.** Monitoring origin: `incident → wallet_network → wallet → app_user`. Investigation origin: `incident → investigation → app_user`. Both are stored as `user_id` and checked by the database, so every reader filters on `incident.user_id`.

**Deduplication.**

- Monitoring origin (unchanged): partial unique index on (`wallet_network_id`, `dedup_key`) where `status = open` (FR-022).
- Investigation origin (**proposed**, section 22): partial unique index on (`user_id`, `network_id`, `dedup_key`) where `status = open` and `investigation_id` is not null. `dedup_key` is built from the event identity: target type, target reference and the finding key of the triggering finding (section 9.2). Rationale: FR-022 forbids repeated alerts for the same unresolved event; the same user investigating the same token on the same network twice sees one open incident, and the later investigation is linked through `investigation_incident`. A monitoring incident about the same token in one of the user's wallets is a separate event in a different scope, because it concerns that wallet.

**Creation, retries and agent scope.** [App] Only the Investigation Service creates investigation-originated incidents, in the investigation's background job (`cupa_worker`), with `investigation_id` set to the current investigation. The model cannot create, edit or resolve an incident; it may only retrieve incidents (AGENT_SPECIFICATION.md 7). [App] An investigation-originated incident is raised only from deterministic results: at least one completed check with outcome `confirmed_finding` or `potential_risk`, linked through `incident_check` (**proposed**). Unavailable checks alone never raise one. Creation is idempotent: the job's idempotency key and the open partial unique index mean a retry finds the existing open incident instead of inserting a second; it then adds missing `incident_check` rows and increments `revision` only on a material change (D-23).

**Resolution.** Monitoring origin: unchanged, by the finding resolution rules (open, section 22). Investigation origin (**proposed**, section 22): resolved by the owner's explicit action (recorded in `audit_log`), or when a later completed investigation of the same target and network completes the same checks with no confirming outcome. Never by unavailable checks, missing data or model output.

**Severity and evidence.** Severity comes from the deterministic findings and checks linked through `incident_check`, by the same service rule as monitoring incidents. A model never sets it.

**Notifications.** A notification about an incident goes only to `incident.user_id` (section 13.1).

**Threat Centre grouping** (PRD 7.9). Incidents are listed by `incident.user_id`, grouped by severity, then by affected wallet for monitoring-originated incidents. Investigation-originated incidents form their own group, labelled with the investigation, network and target, because they have no affected wallet. Index: (`user_id`, `status`, `detected_at` desc).

**Cross-user isolation.** Every key that leads to an incident carries `user_id` and `network_id` (incident checks, investigation links, notifications), so no row can join an incident to another user's records.

`incident_check` replaces the earlier `incident_finding`. It links an incident to the check records that make up its details.

| Field | Type | Notes |
|---|---|---|
| incident_id | uuid | PK part |
| security_check_id | uuid | PK part |
| network_id | text not null | Key column |
| wallet_network_id | uuid null | Key column. Equals the incident's `wallet_network_id` (null for investigation-originated incidents). |

[DB] Composite FK (`incident_id`, `network_id`) → `incident` (`id`, `network_id`), on delete cascade, and (`security_check_id`, `network_id`) → `security_check` (`id`, `network_id`), on delete restrict: the check is on the incident's network. Composite FK (`incident_id`, `wallet_network_id`) → `incident` (`id`, `wallet_network_id`), on delete cascade, and (`security_check_id`, `wallet_network_id`) → `security_check` (`id`, `wallet_network_id`), on delete restrict: for a monitoring-originated incident the check belongs to the same wallet network, as before.

[DB] Trigger `incident_check_scope` (BEFORE INSERT OR UPDATE): `wallet_network_id` must equal the incident's `wallet_network_id` (so a monitoring incident cannot take a check without a wallet network). For an investigation-originated incident the check must be public, or analysis-scoped with `transaction_analysis.user_id` equal to `incident.user_id`; a wallet-scoped check is rejected. It reads only `incident`, `security_check` and `transaction_analysis`.

[DB] Trigger `incident_check_classifiable` (BEFORE INSERT OR UPDATE) accepts a check only if it is `unavailable`, or `completed` with outcome `confirmed_finding` or `potential_risk`. A `no_issue_detected` check is never an incident detail. Each detail is shown as exactly one of the three classes (PRD 7.6): through its finding when one exists, or as an unavailable check. No `security_finding` row is created for unavailable checks.

### 16.3 Provider failures and monitoring health

Provider failures: `provider_request` rows with `status = failed`. Provider health is derived from them and from `provider_coverage.last_failure_at`. Monitoring health: `wallet_network` state and `monitoring_run` history. No separate health table is proposed.

## 17. Data Types and Naming Conventions

| Item | Convention |
|---|---|
| Table and column names | snake_case. Singular table names. |
| Identifiers | uuid primary keys. Exceptions: `network.id`, `provider.id`, `check_definition.id`, `scoring_version.id` are stable text slugs. |
| Timestamps | `timestamptz`, stored in UTC. Converted to the user's time zone only on display. Names end in `_at`. |
| Monetary values | `numeric(38,18)`. Never float. Currency stored next to value. |
| Token quantities | `numeric(78,0)` raw base units (fits uint256). Display units derived with `asset.decimals`. |
| Network identifiers | `network.id` slug, plus `chain_id` for EVM. |
| EVM addresses | Lowercase hex, `0x` prefix, 42 characters. Checksum format only on display. |
| Solana addresses | Base58 as provided, validated. Case preserved. |
| Hashes | Lowercase hex for EVM. Base58 signatures for Solana. Content hashes: SHA-256 hex (proposed). |
| Statuses | PostgreSQL enums or text with check constraints. Lowercase snake_case values. |
| JSON | `jsonb`, only for provider-neutral structured data with a documented shape. Never for data that needs constraints or joins. |
| Nullable fields | Null means "not known or not applicable", never zero or "none found". |

## 18. Constraints and Indexing Strategy

All entries are [DB] unless marked [App].

| Entity | PK | Key FKs and deletion | Unique / check / trigger | Indexes for |
|---|---|---|---|---|
| app_user | id | | | |
| wallet | id | app_user restrict | (user_id, ecosystem, address) where removed_at null; (id, ecosystem); immutable trigger | (user_id) ownership list |
| wallet_connection | id | wallet restrict | (wallet_id) where status connected; disconnected_at null iff connected | |
| network | id | | (id, ecosystem); chain_id check | |
| wallet_network | id | composite (wallet_id, ecosystem) restrict; composite (network_id, ecosystem) restrict | (wallet_id, network_id); (id, network_id); (id, network_id, ecosystem); active ⇒ last success; immutable trigger | (next_scheduled_check_at) where monitoring_selected and status schedulable |
| user_session | id | app_user restrict | token_hash | (user_id) where not revoked |
| user_password | user_id | app_user restrict | | |
| oauth_identity | id | app_user restrict | (provider, subject) and (user_id, provider) where unlinked_at null; immutable trigger | |
| auth_token | id | app_user restrict | token_hash | (user_id, purpose) where used_at null |
| rate_limit_bucket | (key, window_start) | | | |
| monitoring_run | id | wallet_network restrict, job set null | finished ≥ started | (wallet_network_id, scheduled_for desc) |
| asset | id | network restrict | (network_id, contract_address) where token; (network_id) where native; (id, network_id); kind/address check | |
| price_observation | id | asset restrict | price ≥ 0 | (asset_id, data_timestamp desc) |
| balance_snapshot | id | composite (wallet_network_id, network_id) restrict; composite (asset_id, network_id) restrict | raw_amount ≥ 0; valuation ≥ 0 | (wallet_network_id, asset_id, retrieved_at desc) |
| security_check | id | check_definition restrict; network restrict; composite (wallet_network_id, network_id) restrict; composite (transaction_analysis_id, network_id) restrict | run_key; (id, network_id); (id, wallet_network_id); status/outcome check; scope ≤ 1 check; immutable trigger | (target_type, target_ref, network_id, created_at desc); (wallet_network_id, created_at desc) |
| security_check_evidence | pair | composite (security_check_id, network_id) cascade; composite (evidence_id, network_id) restrict | scope trigger | (evidence_id) |
| check_definition | (id, version) | | | |
| security_finding | id | composite (first_check_id, network_id), (latest_check_id, network_id) restrict; composite (wallet_network_id, network_id) restrict; composite (transaction_analysis_id, network_id) restrict | (finding_key, wallet_network_id, transaction_analysis_id) nulls not distinct where open; seen-time check; scope ≤ 1 check; match trigger | (wallet_network_id, status, severity) |
| scoring_version | id | | frozen-once-used trigger | |
| scoring_category_range | (version, category) | scoring_version restrict | range check; no-overlap exclusion (btree_gist); [App] full coverage | |
| risk_assessment | id | scoring_version restrict; composite (wallet_network_id, network_id) restrict; composite (transaction_analysis_id, network_id) restrict | score 0..100; (id, network_id); scope ≤ 1 check; category-matches trigger; immutable trigger | (target_type, target_ref, network_id, calculated_at desc); (transaction_analysis_id, calculated_at desc) |
| risk_assessment_check | pair | composite (risk_assessment_id, network_id) cascade; composite (security_check_id, network_id) restrict | context trigger; role trigger | (security_check_id) |
| incident | id | app_user restrict; network restrict; composite (wallet_network_id, network_id) → wallet_network restrict; composite (investigation_id, user_id) and (investigation_id, network_id) → investigation restrict | exactly one origin check; (wallet_network_id, dedup_key) where open; (user_id, network_id, dedup_key) where open and investigation origin (proposed); (id, wallet_network_id); (id, network_id); (id, user_id, network_id); `incident_owner` trigger; immutable trigger | (wallet_network_id, status, detected_at desc); (user_id, status, detected_at desc); (investigation_id) |
| incident_check | pair | composite (incident_id, network_id) and (incident_id, wallet_network_id) cascade; composite (security_check_id, network_id) and (security_check_id, wallet_network_id) restrict | classifiable trigger; scope trigger `incident_check_scope` (insert and update) | |
| transaction | id | network restrict | (network_id, hash); (id, network_id) | |
| wallet_network_transaction | pair | composite to wallet_network and transaction on network_id, both restrict | | (transaction_id) |
| transaction_analysis | id | app_user restrict; network restrict; composite (transaction_id, network_id) restrict | (id, network_id); immutable trigger | (user_id, created_at desc) |
| simulation_record | id | transaction_analysis restrict; provider restrict | | (transaction_analysis_id) |
| approval | id | composite (wallet_network_id, network_id, ecosystem) restrict; composite (asset_id, network_id) restrict | (wallet_network_id, asset_id, spender, kind); (id, wallet_network_id); kind/ecosystem check; amount ≥ 0 | (wallet_network_id, state) |
| approval_change | id | approval cascade; transaction restrict | transaction-network trigger; append-only grants | (approval_id, observed_at) |
| protective_action | id | composite (approval_id, wallet_network_id) restrict | idempotency_key; open action per approval; canonical-pattern checks on `prepared_intent` and `submitted_payload`; comparison columns both-or-none; terminal status matches comparison and `onchain_status`; no signature keys in `submitted_tx_details`; hashes and `payload_mismatch` computed by BEFORE trigger `protective_action_hash` (PO-4); BEFORE triggers: eligibility, immutable, validate_insert (insert must be `prepared`), validate_transition, hash; AFTER triggers: event_on_insert, event_on_status_change; tx_hash and verified_at checks | (wallet_network_id, status) |
| protective_action_event | id | protective_action restrict (immediate) | runtime INSERT only through the two SECURITY DEFINER AFTER triggers (owned by `cupa_event_writer`, the dedicated NOLOGIN event-writer role and the only role granted INSERT; not a runtime application role); runtime application roles SELECT only; exception: `cupa_migrate` holds inherent owner privileges (trusted, never used at runtime); actor from `cupa.actor` (rejected if missing or invalid); detail object and size check | (protective_action_id, occurred_at) |
| investigation | id | app_user restrict; composite (parent_investigation_id, user_id) restrict; network restrict | (id, user_id); (id, network_id); immutable trigger (user_id; network_id once set) | (user_id, created_at desc) |
| investigation_tool_call | id | investigation cascade | | (investigation_id) |
| investigation_incident | (investigation_id, incident_id) | composite (investigation_id, user_id) and (investigation_id, network_id) → investigation restrict; composite (incident_id, user_id, network_id) → incident restrict | PK blocks duplicates; trigger `investigation_incident_not_origin` | (incident_id) |
| investigation_evidence | id | investigation cascade, others restrict | exactly-one-of-five check; owner trigger | (investigation_id) |
| notification | id | app_user restrict, incident restrict | (user_id, dedup_key); incident-owner trigger (`incident.user_id`) | (user_id, read_at, created_at desc); (incident_id) |
| notification_preference | id | app_user restrict | (user_id, channel) | |
| notification_delivery | id | notification cascade | | (notification_id) |
| provider | id | | | |
| provider_coverage | (provider, network, capability) | provider restrict; network restrict | | |
| provider_request | id | provider restrict; network restrict; job set null | (id, network_id); immutable trigger | (provider_id, requested_at desc) |
| evidence | id | composite (provider_request_id, network_id) restrict; composite (transaction_analysis_id, network_id) restrict | (id, network_id); immutable trigger | (target_type, target_ref, network_id) |
| job | id | | dedup_key where pending or running; attempts checks; lock columns iff running | (priority desc, available_at) where pending; (lock_expires_at) where running |
| audit_log | id | none (ids only) | append-only trigger | (target_type, target_id, occurred_at); (subject_user_id, occurred_at) |

Every foreign key to `app_user`, `wallet`, `wallet_network` and `transaction_analysis` is ON DELETE RESTRICT. No foreign key in this schema uses SET NULL on a scope or ownership column. Every other foreign key not marked CASCADE or SET NULL is RESTRICT; no foreign key relies on the default NO ACTION. The CASCADE actions are only from a parent to its own dependent rows (`security_check_evidence`, `risk_assessment_check`, `incident_check`, `investigation_evidence`, `investigation_tool_call`, `notification_delivery`, `approval_change`), which have the same owner as the parent and never change any record's scope. `investigation_incident` is not cascaded from either parent. The only SET NULL actions are `monitoring_run.job_id` and `provider_request.job_id`, on non-scope columns. Deletion follows sections 19.1 and 19.2.

### 18.1 High-growth tables

These grow with every run or provider call: `monitoring_run`, `security_check`, `security_check_evidence`, `evidence`, `provider_request`, `balance_snapshot`, `price_observation`, `notification` and `job`.

**Partitioning is not implementation-ready.** PostgreSQL rules conflict with the current design:

- On a partitioned table, every primary key and unique constraint must include the partition key. `security_check.run_key` and `evidence.id` could no longer be globally unique on their own.
- Foreign keys that reference a partitioned table must reference a unique constraint that includes the partition key. `security_check` is referenced by `security_finding`, `incident_check`, `risk_assessment_check`, `security_check_evidence` and `investigation_evidence`. Each would need the partition column (for example `created_at`) copied into it and added to the key.
- `provider_request` is referenced by `evidence` in the same way.
- Prisma has no native declarative partitioning. Partitioned tables need hand-written SQL, and Prisma migrations may try to recreate them.

**First-release position (proposed):** no partitioned tables. Growth is handled by:

- Indexes on time columns, so time-based archival and deletion can run in batches.
- Archiving succeeded `job` rows to an archive table on a schedule. Failed jobs stay visible until reviewed.
- Stable finding identity (section 9.2), so findings and incident links do not grow with every run.

**Later options (open):** partition only leaf tables that nothing references (`monitoring_run`, `notification_delivery`, a job archive table), or adopt a composite-key design for `security_check` and `evidence` before data volume makes the change costly. Either needs its own design review. Archival and deletion periods follow D-10. No period is set here.

### 18.2 Composite-key pattern

Network, ecosystem and ownership consistency is enforced with one pattern: the parent exposes a unique key that includes the shared column (`(id, network_id)`, `(id, ecosystem)` or `(id, wallet_network_id)`), and the child copies that column and references the pair. The copied column is a key, not a second source of truth: the foreign key forces it to equal the parent's value.

Where a nullable reference is part of a composite key (for example `security_check.wallet_network_id`), PostgreSQL's default MATCH SIMPLE skips the check when the reference is null. That is intended: a null wallet network means a shared public-data record.

Rules that need data from more than one parent, or a lookup through several tables (ownership through `wallet.user_id`, connection status, check outcomes, scoring ranges), are triggers.

### 18.3 Relationship integrity register

Every relationship that joins records from different users, wallets, networks, scopes or targets. "I/U" says whether the rule holds on INSERT and UPDATE. A composite foreign key holds on both by definition. A trigger holds on the events named. A rule on a column that is immutable in its own table cannot be broken by updating that table.

| # | Child → parent(s) | Matching columns | Database mechanism | I/U | Application-only remainder |
|---|---|---|---|---|---|
| 1 | wallet_network → wallet, network | ecosystem | composite FKs, RESTRICT; immutable trigger | both | none |
| 2 | wallet_connection → wallet | wallet_id | FK; one connected row per wallet | both | none |
| 3 | balance_snapshot → wallet_network, asset | network_id | composite FKs | both | price_observation is for the same asset |
| 4 | price_observation → asset | asset_id | FK | both | none (public data) |
| 5 | approval → wallet_network, asset | network_id, ecosystem | composite FKs; kind/ecosystem check | both | none |
| 6 | approval_change → approval, transaction | network_id via approval | trigger `approval_change_network` | both | none |
| 7 | wallet_network_transaction → wallet_network, transaction | network_id | composite FKs | both | none |
| 8 | transaction_analysis → app_user, transaction | user_id; network_id | FK; composite FK; immutable trigger | both | none |
| 9 | simulation_record → transaction_analysis | transaction_analysis_id | FK; owned through the analysis | both | none |
| 10 | security_check → wallet_network or transaction_analysis | network_id; scope | composite FKs, RESTRICT; scope ≤ 1 check; immutable trigger (no null exception); column grants | both, and delete | none |
| 11 | security_check_evidence → security_check, evidence | network_id; analysis scope | composite FKs; trigger `security_check_evidence_scope` | both | that the evidence is relevant to the check |
| 12 | evidence → transaction_analysis, provider_request | network_id (non-null on both sides); scope | composite FKs, RESTRICT; immutable trigger; null request network cannot match | both, and delete | adapter records the request network |
| 13 | security_finding → first and latest check, wallet_network or transaction_analysis | network_id; scope; check_id and target; order | composite FKs, RESTRICT; scope check; trigger `security_finding_matches_check` | both, and delete | none |
| 14 | risk_assessment → wallet_network or transaction_analysis, scoring_version | network_id; scope; score and category | composite FKs, RESTRICT; scope check; category trigger; immutable trigger | both, and delete | none |
| 15 | risk_assessment_check → risk_assessment, security_check | network_id; scope; target when same type; role and outcome | composite FKs; triggers `risk_assessment_check_context`, `risk_assessment_check_role` | both | relevance of public checks about other targets |
| 16 | incident → wallet_network or investigation, app_user, network | exactly one origin; user_id; network_id | check; composite FKs, RESTRICT; trigger `incident_owner`; immutable trigger | both, and delete | none |
| 17 | incident_check → incident, security_check | network_id; wallet_network_id; check scope; classification | composite FKs; triggers `incident_check_scope`, `incident_check_classifiable` | both | none |
| 18 | protective_action → approval, wallet_network | wallet_network_id; connection; lifecycle | composite FK; BEFORE triggers eligibility, immutable, validate_insert, validate_transition | both | fresh permission retrieval before preparation (SECURITY_MODEL.md 9.3); canonical comparison form (PO-3) |
| 19 | protective_action_event → protective_action | action id | FK (immediate); written only by the SECURITY DEFINER AFTER triggers owned by `cupa_event_writer`; runtime roles have no INSERT, UPDATE or DELETE; actor and detail checks in those functions | insert only | truth of `cupa.actor`; detail redaction; transaction-local use of the settings (11.2) |
| 20 | notification → app_user, incident | user_id = incident.user_id | trigger `notification_incident_owner` | both | none |
| 21 | notification_delivery → notification | notification_id | FK | both | none |
| 22 | investigation → app_user, parent investigation, network | user_id; parent owner | FK; composite FK (parent_investigation_id, user_id); network FK; immutable trigger | both, and delete | none |
| 23 | investigation_tool_call → investigation | investigation_id | FK | both | arguments redacted |
| 24 | investigation_evidence → investigation and one cited record | owner of cited record = investigation user | exactly-one check; trigger `investigation_evidence_owner` | both | none |
| 25 | monitoring_run → wallet_network, job | wallet_network_id | FKs (wallet_network RESTRICT, job SET NULL) | both | job payload refers to the same wallet network |
| 26 | audit_log.subject_user_id | owner at write time | none (no FK by design) | n/a | set by server; not a boundary (16.1) |
| 27 | wallet → app_user | user_id (owner of everything below) | FK, RESTRICT; trigger `wallet_immutable` | both, and delete | none |
| 28 | provider_request → provider, network | network_id, may be null | FKs; immutable trigger | both | none |
| 29 | balance_snapshot, approval, monitoring_run → wallet_network (deletion) | wallet_network_id | RESTRICT | delete | none |
| 30 | user_session, user_password, oauth_identity, auth_token → app_user | user_id | FK, RESTRICT; `oauth_identity_immutable` trigger | both, and delete | none |
| 31 | notification_preference → app_user | user_id | FK, RESTRICT | both, and delete | none |
| 32 | notification → incident (deletion) | incident_id | FK, RESTRICT | delete | none |
| 33 | security_finding → wallet_network (uniqueness) | finding_key per scope | partial unique, nulls not distinct | both | none |
| 34 | investigation_incident → investigation, incident | user_id; network_id; not the origin | composite FKs, RESTRICT; PK; trigger `investigation_incident_not_origin` | both, and delete | relevance of the incident to the investigation |
| 35 | protective_action comparison → stored intent | `prepared_intent`, `submitted_payload`, `onchain_status`, status | canonical-pattern checks; trigger-computed hashes and `payload_mismatch` (PO-4); status checks (section 11.1); set-once rule in `protective_action_validate_transition`; worker-only column grants | both | correct extraction of the five fields from the retrieved transaction (section 11.4) |

**Deletion interaction.** No deletion changes a record's scope. Every scope foreign key is RESTRICT, so deleting a wallet network, wallet or analysis that still scopes any record fails. The scope triggers reject any change to a scope column, including to null. A private record can only stop existing (through the retention procedure, section 19.1). It can never become public.

**Trigger recursion.** All BEFORE integrity triggers only read other tables. The only triggers that write are the AFTER triggers `protective_action_event_on_insert` and `protective_action_event_on_status_change`, which insert into `protective_action_event` and nothing else. They never update `protective_action`, and `protective_action_event` has no trigger, so there is no recursion. They run as `cupa_event_writer`, which holds INSERT on `protective_action_event` and no other table privilege, so they cannot write to any other table and cannot update or delete events (section 20.2).

### 18.4 Record scope and ownership

`security_check`, `security_finding`, `risk_assessment` and `evidence` share one scope model:

| Scope | Columns set | Owner | Who may cite it |
|---|---|---|---|
| Public | none | none | any user, on the same network |
| Wallet | `wallet_network_id` | `wallet_network → wallet.user_id` | that user only (evidence has no wallet scope) |
| Analysis | `transaction_analysis_id` | `transaction_analysis.user_id` | that user only |

[DB] At most one scope column is set. [DB] Scope columns are immutable after insert, with no exception for null. [DB] Scope foreign keys are ON DELETE RESTRICT. [DB] Ownership columns above them (`wallet.user_id`, `wallet_network.wallet_id`, `transaction_analysis.user_id`) are immutable. A record's owner is therefore fixed for its whole life, and the only way it leaves its scope is by being deleted. A private record may rest on public records. A public record never rests on private ones (enforced for evidence links and assessment links). Network IDs are matched everywhere but are never used as proof of ownership.

## 19. Data Retention and Deletion

Retention and deletion are open (D-10). No period is set here.

| Data | Retention |
|---|---|
| User account data | Pending D-10 |
| Wallet metadata | Pending D-10. Removal sets `removed_at` and stops monitoring. |
| Monitoring records | Pending D-10 |
| Findings and checks | Pending D-10 |
| Evidence | Pending D-10 |
| Raw provider responses (if retained) | Pending D-10. Shortest period consistent with explaining stored findings. |
| Provider request metadata | Pending D-10 |
| Investigation history | Pending D-10 (PRD 10.3 requires retention rules) |
| Notifications | Pending D-10 |
| Job records | Pending D-10. Succeeded jobs may be purged earlier than failed ones once D-10 sets periods. |
| Audit records | Pending D-10. Deleted only by the controlled retention role. |

### 19.1 Wallet-network and scope deletion policy

**Principle.** If ownership cannot be preserved, deletion is blocked. No record is ever declassified to make a deletion succeed.

**Options evaluated.**

| Option | Effect | Assessment |
|---|---|---|
| A. RESTRICT while scoped records exist | Deleting a parent fails until its records are handled | Adopted for every scope and ownership FK. Safe. Makes hard deletion an explicit act. |
| B. Soft deletion | Parent row kept; `wallet.removed_at` set, monitoring stops | Adopted for normal use. Keeps history and ownership. Retention of the kept rows is pending D-10. |
| C. Cascading deletion of private records | Parent deletion removes scoped records | Rejected as a database action. A cascade would remove evidence and audit-linked records implicitly, and the retention rules (D-10) are not decided. |
| D. Controlled deletion procedure | A privileged process deletes records explicitly in order | Adopted for hard deletion, run only by `cupa_retention` once D-10 defines what may be deleted. |
| SET NULL (v0.4) | Scope column cleared | Removed. It turned private records public. |

**Policy.**

1. **Blocks deletion of a `wallet_network`:** every row that references it directly: `security_check`, `security_finding`, `risk_assessment`, `incident`, `approval`, `balance_snapshot`, `monitoring_run`, `wallet_network_transaction`, `protective_action`. All are RESTRICT. (`incident_check` references the wallet network only through its incident and check.)
2. **Cascades:** only dependent rows from their own parent: `security_check_evidence` and `risk_assessment_check` from their check or assessment, `incident_check` from its incident, `investigation_evidence` and `investigation_tool_call` from their investigation, `notification_delivery` from its notification, `approval_change` from its approval. These cascades run only when the retention procedure deletes the parent. None changes another record's scope.
3. **Keeps ownership:** soft removal (`wallet.removed_at`, `monitoring_selected = false`) keeps every row, scope column and owner unchanged. Removed wallets' records stay private to their owner.
4. **May be retained:** all of the above, for periods pending D-10. Whether audit records are kept, anonymised or deleted is also part of D-10.
5. **Soft versus hard:** soft removal is the only user-facing operation. Hard deletion is not available to `cupa_api` or `cupa_worker`. It is only performed by `cupa_retention`, in the leaf-to-parent order in section 19.2.
6. **Database protection:** RESTRICT foreign keys make any out-of-order deletion fail. Scope triggers stop scope columns being cleared first. Column-level grants stop application roles updating scope columns at all (section 20.1).
7. **Orphans and exposure:** a deletion cannot leave a private record pointing at nothing, because RESTRICT rejects it. It cannot leave a private record without scope, because scope cannot be cleared. Public evidence that only supported deleted private checks remains public evidence: it was public data before and contains no private input (analysis-scoped evidence is private and is deleted with its analysis's records).

The same policy applies to `transaction_analysis` and its analysis-scoped checks, findings, assessments, evidence and simulation records.

### 19.2 Deletion dependency register

This register lists, for every table, what blocks its hard deletion and where it sits in the order. It sets no retention period. **Every hard deletion below is blocked until D-10 defines what may be deleted and when.** Until then the only deletion in normal use is soft removal (section 19.1). The register exists so the retention procedure, once approved, cannot leave orphans or declassify records.

Columns: **Parent and FK action** (what the row references, and the action on delete of that parent). **Blocked by** (rows that must be gone first). **Class:** *restricted* (deletion fails while children exist), *cascade* (removed with its parent by the database), *controlled* (deleted only by `cupa_retention` in order). **D-10** is the retention question that governs it. **Exposure** is the private-data risk if it is mishandled. **History** says whether the row is part of a user-visible or security history.

| Table | Parent and FK action | Blocked by (delete first) | Class | D-10 | Exposure | History |
|---|---|---|---|---|---|---|
| app_user | none | wallet, transaction_analysis, investigation, incident, notification, notification_preference, user_session, user_password, oauth_identity, auth_token | controlled, last | account data | name, email | no |
| user_session | app_user RESTRICT | none | controlled | session records | token hash | no |
| user_password, oauth_identity, auth_token | app_user RESTRICT | none | controlled | account credentials and tokens | hashes, Google subject and email | no |
| rate_limit_bucket | none | none | controlled | short-lived counters | hashed keys | no |
| wallet | app_user RESTRICT | wallet_connection, wallet_network | controlled | wallet metadata | address linked to a user | no |
| wallet_connection | wallet RESTRICT | none | controlled | connection history | connector and times per user | yes |
| wallet_network | wallet, network RESTRICT | security_check, security_finding, risk_assessment, incident, approval, balance_snapshot, monitoring_run, wallet_network_transaction, protective_action | controlled | monitoring records | ownership root of wallet scope | no |
| monitoring_run | wallet_network RESTRICT; job SET NULL | none | controlled | monitoring records | low | monitoring health |
| balance_snapshot | wallet_network, asset, price_observation RESTRICT | none | controlled | monitoring records | holdings per user | portfolio |
| wallet_network_transaction | wallet_network, transaction RESTRICT | none | controlled | monitoring records | user's activity link | yes |
| approval | wallet_network, asset RESTRICT | protective_action | controlled | monitoring records | permissions per user | yes |
| approval_change | approval CASCADE; transaction RESTRICT | none | cascade with approval | monitoring records | low | yes |
| incident | wallet_network or investigation (origin), app_user, network RESTRICT | notification (incident_id), investigation_incident | controlled | monitoring and investigation records | user's alerts | yes |
| incident_check | incident CASCADE; security_check RESTRICT | none | cascade with incident | monitoring records | none alone | yes |
| security_check (wallet or analysis scope) | wallet_network or transaction_analysis RESTRICT; network, check_definition RESTRICT | security_finding (first or latest), risk_assessment_check, incident_check, investigation_evidence | controlled | findings and checks | private check results | yes |
| security_check (public) | network, check_definition RESTRICT | same as above, from any user | controlled | findings and checks | none (public data) | shared |
| security_check_evidence | security_check CASCADE; evidence RESTRICT | none | cascade with check | evidence | none alone | yes |
| security_finding | security_check RESTRICT (both); scope RESTRICT | investigation_evidence | controlled | findings and checks | private for wallet or analysis scope | yes |
| risk_assessment | scope RESTRICT; scoring_version RESTRICT | investigation_evidence | controlled | findings and checks | private for wallet or analysis scope | yes |
| risk_assessment_check | risk_assessment CASCADE; security_check RESTRICT | none | cascade with assessment | findings and checks | none alone | yes |
| evidence (analysis scope) | transaction_analysis, provider_request RESTRICT | security_check_evidence, investigation_evidence | controlled | evidence | submitted transaction data | yes |
| evidence (public) | provider_request RESTRICT | same, from any user | controlled | evidence | none (public data) | shared |
| provider_request | provider, network RESTRICT; job SET NULL | evidence | controlled | provider request metadata | none (no user data) | provider health |
| transaction_analysis | app_user, network RESTRICT; transaction RESTRICT | security_check, security_finding, risk_assessment, evidence (analysis scope), simulation_record, investigation_evidence | controlled | investigation and analysis history | submitted transaction data | yes |
| simulation_record | transaction_analysis, provider RESTRICT | none | controlled | investigation and analysis history | simulated effects of a user's transaction | yes |
| protective_action | approval and wallet_network (composite) RESTRICT | protective_action_event | controlled | protected-action history | unsigned payload per user | yes |
| protective_action_event | protective_action RESTRICT | none | controlled | protected-action history | low | yes (owner-visible) |
| investigation | app_user RESTRICT; parent investigation (composite on user_id) RESTRICT; network RESTRICT | child investigations (follow-ups), investigation_incident, investigation-originated incidents | controlled | investigation history (PRD 10.3) | redacted request text, model output | yes |
| investigation_tool_call | investigation CASCADE | none | cascade with investigation | investigation history | redacted arguments | yes |
| investigation_incident | investigation, incident RESTRICT | none | controlled | investigation history | link between a user's investigation and alert | yes |
| investigation_evidence | investigation CASCADE; cited record RESTRICT | none | cascade with investigation | investigation history | none alone | yes |
| notification | app_user, incident RESTRICT | none (deliveries cascade) | controlled | notifications | alert text per user | yes |
| notification_delivery | notification CASCADE | none | cascade with notification | notifications | none until D-7, D-8 | yes |
| notification_preference | app_user RESTRICT | none | controlled | account data | settings | no |
| job | none | none (referrers SET NULL) | controlled | job records | ids only, no secrets | operational |
| audit_log | none (ids only) | none | controlled; trigger allows only `cupa_retention` | audit records: keep, anonymise or delete is open | `subject_user_id`, detail | security record |
| network, asset, price_observation, provider, provider_coverage, check_definition, scoring_version, scoring_category_range, transaction | reference data, all RESTRICT | every referencing row | not deleted by the user procedure | public or reference data | none | shared |

**Hard deletion order for one user** (blocked until D-10; run only by `cupa_retention` in one transaction or resumable batches). Each step lists only the user's own rows, found through `user_id`, `wallet → wallet_network` or `transaction_analysis.user_id`:

1. `user_session`, `auth_token`, `oauth_identity`, `user_password`.
2. `notification` (its `notification_delivery` rows cascade), then `notification_preference`.
3. `investigation_incident` (never cascaded).
4. `incident`, both origins (`incident_check` cascades). Notifications citing them are already gone (step 2).
5. `investigation`, follow-ups before parents (`investigation_tool_call` and `investigation_evidence` cascade). This releases every citation of the user's records and of public records.
6. `protective_action_event`, then `protective_action`.
7. `risk_assessment` in wallet and analysis scope (`risk_assessment_check` cascades).
8. `security_finding` in wallet and analysis scope.
9. `security_check` in wallet and analysis scope (`security_check_evidence` cascades).
10. `evidence` in analysis scope.
11. `simulation_record`, then `transaction_analysis`.
12. `approval` (`approval_change` cascades), `balance_snapshot`, `monitoring_run`, `wallet_network_transaction`.
13. `wallet_network`.
14. `wallet_connection`, then `wallet`.
15. `app_user`.

`audit_log` rows with this `subject_user_id` are handled separately, by the D-10 decision on audit records. Public records (public checks, public evidence, `provider_request`, `transaction`, reference data) are not deleted with the user. They hold no private input.

**Why no other user's record can block this order.** Every link from one user's record to a private record is checked to have the same owner: incident details (`incident_check` keys and `incident_check_scope`), assessment links (scope trigger), evidence links (analysis scope trigger), investigation citations (owner trigger), investigation-incident links (shared keys on user and network), incidents (origin keys and `incident_owner`), notifications (incident-owner trigger). Public records never reference private ones. So after step 5 nothing outside the user's own rows references them.

**Database guarantees.** An out-of-order step fails on a RESTRICT key and the transaction rolls back. No step can clear a scope column. Steps that touch append-only tables (`protective_action_event`, `audit_log`) need DELETE granted to `cupa_retention` only (section 20.1).

**Operations that stay blocked until D-10:** any hard deletion in this register, purge of succeeded jobs, archival of high-growth tables (18.1), raw-response deletion, backup expiry and the audit-record decision. `app_user.status = deletion_pending` and `deleted_at` may be set (proposed), but nothing is deleted.

## 20. Database Security

- **Credentials.** Database credentials are server-side secrets in environment variables or an approved secrets manager (SECURITY_MODEL.md 12.1). Never in the repository.
- **Connection security.** TLS required for all connections.
- **Role separation (Proposed).** The exact grants are in the privilege matrix, section 20.3.
  - `cupa_api`: read and write on user-facing tables. No UPDATE or DELETE on `audit_log`, `protective_action_event`, `approval_change`. No INSERT on `protective_action_event` (section 20.2).
  - `cupa_worker`: queue tables, check, evidence, monitoring and notification writes. Same audit restrictions, including no INSERT on `protective_action_event`.
  - `cupa_event_writer`: NOLOGIN dedicated event-writer role, not a runtime application role. Owns only the two protective-action event-writing functions. The only role explicitly granted INSERT on `protective_action_event`, and it holds no other table privilege. It is not the only principal able to insert: `cupa_migrate` can, as table owner (section 20.2).
  - `cupa_migrate`: trusted migration and schema-owner principal. It creates and manages database objects and runs migrations. Because it owns the application tables, it is an elevated principal: ownership gives it every privilege on those tables (including SELECT, INSERT, UPDATE, DELETE and TRUNCATE), the right to alter, disable or drop their triggers and constraints, and the right to grant privileges on them, none of which grants can remove. It is not a runtime application role. Its credentials are not available to API requests or background workers, and it is used only through controlled migration and deployment procedures. Only it can disable or drop triggers among the roles listed here. Application roles are not table owners, are not superusers and cannot set `session_replication_role`, so they cannot bypass triggers.
  - `cupa_retention`: deletion under D-10 rules once defined, in the order of section 19.2. Holds DELETE (and SELECT) on the tables it deletes, including `protective_action_event` and `audit_log`. No INSERT or UPDATE on scoped tables. Not used until D-10 is resolved.
  - The investigator never connects to the database. Its tool calls run as application services under `cupa_api`, with service-level checks that only Approval Guardian prepares actions and only the Risk Assessment Service writes scores.
- **Cross-user isolation.** User-scoped reads of checks, findings, evidence and assessments go through `wallet_network → wallet.user_id`, or through `investigation.user_id`, never through a `target_ref` lookup alone. `security_check`, `risk_assessment` and `evidence` rows about tokens and contracts are shared public-data records with no owner.
- **Sensitive fields.** No private keys, seed phrases, recovery phrases, raw provider credentials or plaintext authentication secrets (SECURITY_MODEL.md 14.3). Session tokens, if used, stored as hashes.
- **Provider credentials** are never stored in application tables.
- **Encryption.** Encryption at rest through managed PostgreSQL. Field-level encryption for any personal contact data introduced by D-7 or D-8: to be decided with those decisions. The account email (D-9) is stored in plaintext because sign-in looks it up; it relies on encryption at rest and is never logged.
- **Backups.** Encrypted, access-restricted, retention pending D-10.
- **Query parameterisation.** All queries parameterised. No string-built SQL.
- **Migration permissions.** Only `cupa_migrate` may alter schema.
- **Logging.** Query logs never contain parameter values that hold personal data or tokens.

### 20.1 Trigger and privilege model

The claim that application roles cannot bypass integrity rules holds only if all of these are true. Each is a deployment requirement:

- `cupa_api`, `cupa_worker`, `cupa_retention` and `cupa_event_writer` are not table owners and hold only the privileges explicitly granted to them. `cupa_migrate` is the exception: it owns the tables and holds owner privileges, so it is a trusted elevated principal outside the runtime threat model. The four other roles are not superusers and not members of any managed-service administrator role (for example a provider's `*_superuser` role). Only `cupa_migrate` owns tables.
- No application role holds the `TRIGGER` privilege, `ALTER` on any table, or `SET` on `session_replication_role` (PostgreSQL 15 allows granting `SET` on parameters; it must not be granted).
- `UPDATE` is granted per column. Scope and ownership columns (`wallet.user_id`, `wallet_network.wallet_id`, `wallet_network.network_id`, `transaction_analysis.user_id`, and `wallet_network_id`, `transaction_analysis_id`, `network_id` on scoped tables) are never in an application role's `UPDATE` grant. The triggers are a second layer.
- `DELETE` on scoped and owning tables is granted only to `cupa_retention`. Referential CASCADE and SET NULL actions run with the privileges of the referencing table's owner, not the deleting role, so grants alone do not stop them. This is why CASCADE is limited to same-owner dependent rows and SET NULL to non-scope columns (section 18), and why `approval_change` history can disappear only when the retention role deletes its approval.
- `audit_log_append_only` identifies the retention role by `current_user`. No application role may be granted membership in `cupa_retention`.
- Every trigger function runs as the invoking role (`SECURITY INVOKER`) and only reads tables that role can already read, except the two protective-action event-writing functions. Those are `SECURITY DEFINER`, owned by `cupa_event_writer`, and specified in section 20.2.
- Custom settings such as `cupa.actor` and `cupa.event_detail` are not protected by grants: any connected role can set them. They are attribution context, not an authorization input, and no trigger uses them to decide whether a change is allowed. Only trusted backend services hold database credentials (section 20). The attribution boundary is in section 11.2. No other `SECURITY DEFINER` function exists. Any future one needs the same controls as section 20.2: a non-superuser NOLOGIN owner with minimum privileges, a fixed `search_path`, schema-qualified references and no EXECUTE for PUBLIC.
- Trigger functions set an explicit `search_path` so a role cannot shadow the tables they read.

A superuser or the table owner can still disable triggers. That access is limited to `cupa_migrate` and operations staff and is outside the application's threat model.

**NULL handling.** Every trigger treats null scope as "public" only when the column was null at insert. A change from a value to null, or from null to a value, is rejected. Composite foreign keys with a null part are not checked by PostgreSQL (MATCH SIMPLE). This is relied on only for scope columns that are null from insert and cannot change.

**Concurrency.** Ownership and scope columns cannot change, so a trigger's ownership lookup cannot be invalidated by a concurrent update. A concurrent delete of a parent is prevented by the foreign key, which locks the referenced row (`FOR KEY SHARE`) during the child insert. The protective-action eligibility trigger reads the `wallet` row and the current `wallet_connection` row with `FOR SHARE`, so a concurrent disconnection or change to watch-only waits or the insert fails. Trigger reads without such a lock rely on immutable columns only.

### 20.2 Protective-action event writer

Runtime roles must not be able to write lifecycle events directly. The database, not code review, enforces this.

**Role.** `cupa_event_writer` is created `NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS`. It is a member of no role. No runtime role (`cupa_api`, `cupa_worker`, `cupa_retention`) is a member of it, so none can `SET ROLE` to it or inherit its privileges. It owns no table, and its password is never set.

**Privileges.**

| Object | `cupa_api`, `cupa_worker` | `cupa_retention` | `cupa_event_writer` | `cupa_migrate` |
|---|---|---|---|---|
| `protective_action_event` | SELECT | SELECT, DELETE (D-10 only) | INSERT only. No SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES or TRIGGER. | Owner: every privilege by ownership, not by grant |
| `protective_action_event` id sequence, if a sequence is used | none | none | USAGE | Owner |
| Two event-writing functions | no EXECUTE | no EXECUTE | Owner | EXECUTE during migration (below) |
| Application schema | USAGE, no CREATE | USAGE, no CREATE | USAGE, no CREATE after migration | Owner |

`INSERT` without `RETURNING` does not need SELECT. The foreign-key check against `protective_action` runs with the referenced table owner's privileges, so the writer needs no SELECT on `protective_action`. If `id` is a uuid with a default such as `gen_random_uuid()`, no sequence grant is needed.

**Functions.** `protective_action_event_on_insert()` and `protective_action_event_on_status_change()`:

1. are `SECURITY DEFINER`, owned by `cupa_event_writer`, and declared `RETURNS trigger`;
2. set `search_path = pg_catalog, pg_temp` in the function definition (`pg_temp` last, so a temporary object can never shadow a catalog or table name);
3. reference only the schema-qualified table, for example `<app_schema>.protective_action_event`, and schema-qualified types; the application schema name is set at implementation;
4. contain one static `INSERT` into that table: no dynamic SQL, no `EXECUTE`, no table name taken from input;
5. read only `NEW` and `OLD` from the triggering `protective_action` row and the two settings `cupa.actor` and `cupa.event_detail`;
6. validate the actor and the detail as section 11.2 requires, raising on any failure;
7. never update or delete `protective_action`, `approval` or any other table, and never prepare, sign, submit or execute anything. The owner's privileges make any such statement fail even if the code were wrong;
8. map fields as section 11.2 states and return `NULL` (the return value of an AFTER trigger is ignored).

Any exception inside them aborts the triggering statement, so the action insert or status change rolls back with it.

**Why the search path and qualified names matter.** A `SECURITY DEFINER` function runs with its owner's privileges. If it resolved names through a search path that included a schema a runtime role could write to, that role could create a same-named table, function or operator there and have the definer run it. The fixed path holds only `pg_catalog` and `pg_temp`, and the one table is named with its schema, so name resolution never reaches an object a runtime role created. Runtime roles have no CREATE on the application schema, and `PUBLIC` has no CREATE on any schema (PostgreSQL 15 removed it from `public` by default; it is also revoked explicitly).

**EXECUTE privileges.** `PUBLIC` has EXECUTE on new functions by default. The migration revokes it: `REVOKE EXECUTE ... FROM PUBLIC`, and `ALTER DEFAULT PRIVILEGES ... REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC` for future functions. Runtime roles never receive EXECUTE. They do not need it: PostgreSQL checks EXECUTE on a trigger function only when `CREATE TRIGGER` runs, not when the trigger fires. A function declared `RETURNS trigger` also cannot be called directly, only as a trigger.

**Migration sequence.** Performed by `cupa_migrate`, the trusted migration principal:

1. Create `cupa_event_writer` with the attributes above (needs a role with CREATEROLE, run by operations if `cupa_migrate` lacks it).
2. Create `protective_action_event` owned by `cupa_migrate`. Revoke all privileges on it from `PUBLIC`. Grant SELECT to `cupa_api` and `cupa_worker`, SELECT and DELETE to `cupa_retention`, INSERT to `cupa_event_writer`. Grant INSERT to no runtime application role.
3. Create the two functions as `cupa_migrate`, then revoke EXECUTE from `PUBLIC`.
4. Transfer ownership with `ALTER FUNCTION ... OWNER TO cupa_event_writer`. PostgreSQL allows this only if `cupa_migrate` can act as the new owner (membership in `cupa_event_writer`) and the new owner has CREATE on the function's schema. So `cupa_migrate` is made a member of `cupa_event_writer`, CREATE on the schema is granted to `cupa_event_writer` for this step only and revoked straight after. Ownership persists after the revoke. If the hosting provider's administrator role performs the transfer instead, `cupa_migrate` needs no membership.
5. Grant EXECUTE on the two functions to `cupa_migrate` (the owner `cupa_event_writer` already has it), so `cupa_migrate`, as owner of `protective_action`, can run `CREATE TRIGGER`.
6. Create the two AFTER triggers on `protective_action`.
7. Optionally revoke `cupa_migrate`'s EXECUTE and its membership in `cupa_event_writer`. The triggers keep working, because EXECUTE is not checked when a trigger fires. They must be re-granted for any later migration that replaces the functions or triggers.

**Why the writer cannot change events.** It holds INSERT only. It is NOLOGIN, so nobody connects as it. Its privileges are reachable only through the two functions, whose code contains a single INSERT. It is not the table owner, so it cannot alter, disable triggers on, or grant on the table.

**Limits.** These controls do not protect against a superuser, the managed-service administrator, `cupa_migrate` as owner of the tables, or any member of `cupa_event_writer`. Those principals are trusted and limited to migration and operations (section 20.1). `cupa_migrate`'s membership in `cupa_event_writer` during step 4 is part of that trust. `cupa.actor` remains attribution supplied by trusted backend code (section 11.2); the definer functions validate its form, not its truth.

### 20.3 Runtime privilege matrix

This matrix is the complete grant list. Anything not listed is not granted. It agrees with sections 11.3, 12.4, 19.2, 20, 20.1 and 20.2; where they summarise, this table governs.

**Rules for every table.**

- `PUBLIC` has no privilege on any table, sequence or function in the application schema. Default privileges revoke EXECUTE on functions from `PUBLIC`.
- No runtime role (`cupa_api`, `cupa_worker`, `cupa_retention`) or `cupa_event_writer` has TRUNCATE, REFERENCES or TRIGGER on any table, CREATE on any schema, ownership of any object, or `SET` on `session_replication_role`. Only `cupa_migrate` owns objects and runs DDL.
- No runtime role has EXECUTE on any trigger function. Triggers fire without it (verified locally, section 20.4, item V-2). `cupa_migrate` holds EXECUTE only while it creates triggers (section 20.2).
- Primary keys are uuid with a database default, so no sequence grant is needed. If a sequence is ever used, the inserting role gets USAGE on it only.
- `UPDATE` lists below are exact column lists. A column set by a BEFORE trigger (for example `status_changed_at`) needs no grant, because column privileges are checked only on the columns named in the statement.
- Each SECURITY INVOKER trigger reads only tables the writing role can SELECT here. A trigger read that fails for lack of SELECT is a deployment defect, caught by test (section 23).
- `cupa_retention` holds SELECT and DELETE only on the tables in the section 19.2 order, and no INSERT or UPDATE anywhere. Its grants are created by migration (section 20.2 step 2 grants it SELECT and DELETE on `protective_action_event`), but no procedure uses the role until D-10 is resolved.
- `cupa_migrate` owns every table and therefore holds every privilege on all of them by ownership. It is a trusted migration principal and is never used at runtime. It is not repeated in the rows.

Legend: S = SELECT, I = INSERT, U(...) = UPDATE on the listed columns only, D = DELETE, "none" = no privilege.

| Table | `cupa_api` | `cupa_worker` | `cupa_retention` (after D-10) |
|---|---|---|---|
| app_user | S, I, U(`status`, `deleted_at`, `updated_at`, `name`, `email_verified_at`) | S | S, D |
| user_session | S, I, U(`revoked_at`, `last_seen_at`) | none | S, D |
| user_password | S, I, U(`password_hash`, `updated_at`) | none | S, D |
| oauth_identity | S, I, U(`email`, `unlinked_at`) | none | S, D |
| auth_token | S, I, U(`used_at`) | none | S, D |
| rate_limit_bucket | S, I, U(`count`) | none | S, D |
| wallet | S, I, U(`access_type`, `label`, `removed_at`, `updated_at`) | S | S, D |
| wallet_connection | S, I, U(`status`, `disconnected_at`, `updated_at`) | S | S, D |
| network, check_definition, scoring_version, scoring_category_range, provider | S | S | none |
| asset | S | S, I, U(`symbol`, `name`, `decimals`, `metadata_source`, `metadata_retrieved_at`, `updated_at`) | none |
| price_observation | S | S, I | none |
| provider_coverage | S | S, U(`coverage_status`, `verified_at`, `last_success_at`, `last_failure_at`, `failure_reason`, `notes`) | none |
| wallet_network | S, I, U(`monitoring_selected`, `updated_at`) | S, U(`monitoring_status`, `coverage`, `coverage_reason`, `expected_delay_seconds`, `last_successful_check_at`, `last_attempted_check_at`, `next_scheduled_check_at`, `checkpoint`, `last_error_type`, `last_error_at`, `last_error_message`, `status_reason`, `updated_at`) | S, D |
| monitoring_run, balance_snapshot | S | S, I | S, D |
| security_check, security_check_evidence, evidence | S | S, I | S, D |
| provider_request | none | S, I | none |
| security_finding | S | S, I, U(`latest_check_id`, `classification`, `severity`, `title`, `uncertainty_note`, `status`, `last_seen_at`, `resolved_at`, `updated_at`) | S, D |
| risk_assessment, risk_assessment_check | S | S, I | S, D |
| incident | S | S, I, U(`severity`, `status`, `revision`, `updated_at`, `resolved_at`) | S, D |
| incident_check | S | S, I | S, D |
| transaction | S | S, I, U(`status`, `block_ref`, `block_time`, `retrieved_at`) | none |
| wallet_network_transaction | S | S, I | S, D |
| transaction_analysis | S, I, U(`status`, `completed_at`) | S, U(`status`, `completed_at`, `transaction_id`) | S, D |
| simulation_record | S | S, I | S, D |
| approval | S | S, I, U(`amount_raw`, `is_unlimited`, `coverage`, `source`, `retrieved_at`, `state`) | S, D |
| approval_change | S | S, I | S, D |
| protective_action | S, I, U(`status`, `tx_hash`, `updated_at`) | S, U(`status`, `verified_at`, `submitted_payload`, `payload_compared_at`, `onchain_status`, `submitted_tx_details`, `updated_at`) | S, D |
| protective_action_event | S | S | S, D |
| investigation | S, I, U(`status`, `result`, `explanation`, `target_type`, `target_ref`, `network_id`, `model_provider`, `model_name`, `completed_at`) | same as `cupa_api` | S, D |
| investigation_tool_call | S, I, U(`status`, `finished_at`, `error_type`) | same as `cupa_api` | S, D |
| investigation_evidence, investigation_incident | S, I | S, I | S, D |
| notification | S, U(`read_at`) | S, I | S, D |
| notification_delivery | S | S, I, U(`status`, `attempt`, `attempted_at`, `error_type`) | S, D |
| notification_preference | S, I, U(`enabled`, `settings`, `updated_at`) | S | S, D |
| job | S, I | S, I, U(`status`, `attempts`, `available_at`, `locked_by`, `locked_at`, `lock_expires_at`, `last_error`, `completed_at`, `updated_at`) | S, D |
| audit_log | S, I | S, I | S, D |

| Role | Login | Tables | Functions | Schema |
|---|---|---|---|---|
| `cupa_api` | yes | as above | no EXECUTE | USAGE |
| `cupa_worker` | yes | as above | no EXECUTE | USAGE |
| `cupa_retention` | yes, used only by the D-10 procedure | as above, after D-10 | no EXECUTE | USAGE |
| `cupa_event_writer` | NOLOGIN | INSERT on `protective_action_event` only | owns the two event-writing functions | USAGE |
| `cupa_migrate` | yes, migrations only | owner of all | owner of all other functions; EXECUTE on the event functions during migration | owner |

**Notes.**

- No UPDATE grant contains a scope or ownership column (section 20.1). `investigation.network_id` is the only `network_id` in a grant: it is not a scope column of a scoped table, it is set once from null by trigger rule (section 12.1), and the composite keys from `investigation_incident` make it RESTRICT on update once linked.
- `cupa_api` and `cupa_worker` have no INSERT, UPDATE or DELETE on `protective_action_event`, and no UPDATE or DELETE on `audit_log` or `approval_change`.
- No application role can write `prepared_intent_hash`, `submitted_payload_hash` or `payload_mismatch`. No grant includes them, and the `protective_action_hash` trigger overwrites them on every insert and update (PO-4). Only `cupa_worker` writes the comparison and execution columns.
- Investigation-originated incidents are created by the investigation job under `cupa_worker` (section 16.2). `cupa_api` has no INSERT on `incident`.
- **Implementation dependency.** The split between `cupa_api` and `cupa_worker` follows ARCHITECTURE.md 2 and 14: long-running checks, monitoring, scoring and notifications run as worker jobs; user requests run in the API. If implementation runs a check, scoring or simulation synchronously in the API, the matching INSERT grant moves to `cupa_api` by reviewed migration. No change may add an UPDATE on a scope or ownership column, or any privilege on `protective_action_event`.

### 20.4 PostgreSQL verification plan

These behaviours were tested once on a disposable local PostgreSQL 16.15 cluster in this environment (no project database, no migration; the cluster was stopped afterwards). The schema's proposed minimum is PostgreSQL 15. Every item must be run again on the selected hosting provider and version during backend setup. Local results do not verify the hosting provider.

| ID | Behaviour | SQL operation or test | Expected result | Result | If it fails | Blocks |
|---|---|---|---|---|---|---|
| V-1 | Foreign-key check from a SECURITY DEFINER function whose owner has no SELECT on the referenced table | As `cupa_api`, set `cupa.actor` transaction-locally, insert a `protective_action`; the AFTER trigger owned by `cupa_event_writer` (INSERT only) inserts an event referencing it | Insert succeeds; one event row | Passed | Writer needs SELECT on `protective_action`; grant review | Backend implementation |
| V-2 | EXECUTE is checked at CREATE TRIGGER, not when the trigger fires | (a) `CREATE TRIGGER` by a role without EXECUTE or membership; (b) with EXECUTE; (c) revoke EXECUTE, then fire the trigger as `cupa_api` | (a) permission denied; (b) created; (c) fires | Passed. Note: while `cupa_migrate` is a member of `cupa_event_writer` it inherits EXECUTE, so step 5 of section 20.2 is needed only after membership is revoked | Runtime roles would need EXECUTE; matrix change | Backend implementation |
| V-3 | Role membership and schema CREATE for `ALTER FUNCTION ... OWNER TO cupa_event_writer` | As `cupa_migrate`: without membership; with membership, no CREATE; with both | Error "must be able to SET ROLE"; then "permission denied for schema"; then success | Passed on 16 (local) and on Neon PostgreSQL 18.7. PostgreSQL 15 not tested; not needed while the provider runs 18 | Use the provider's admin role for the transfer (section 20.2 step 4) | Backend implementation |
| V-4 | `NULLS NOT DISTINCT` in a partial unique index | Create the open-finding index; insert two `open` rows with null scope; insert a `resolved` duplicate | Second `open` insert fails; `resolved` insert succeeds | Passed | Open-finding uniqueness needs another design (section 9.2) | Backend implementation |
| V-5 | `btree_gist` available and usable for the scoring-range exclusion | `CREATE EXTENSION btree_gist`; create the exclusion; insert overlapping ranges | Extension created; overlap rejected | Passed locally. **Not verified on any hosting provider (not decided)** | Replace the exclusion with a trigger | Production deployment |
| V-6 | Runtime roles cannot reach the writer | As a real `cupa_api` login: `SET ROLE cupa_event_writer`; direct INSERT, UPDATE, DELETE on events; `has_function_privilege` on the event function; call it directly | All denied; `false`; "trigger functions can only be called as triggers" | Passed | Security boundary broken; stop | Backend implementation |
| V-7 | Transaction-local settings revert on COMMIT, ROLLBACK and failed transactions; empty-string behaviour | Set `cupa.actor` and `cupa.event_detail` with `set_config(..., true)`; commit, roll back, and abort with an error; read with `current_setting(..., true)` | Empty string after each; next transaction without actor is rejected by the event trigger | Passed | Attribution leakage; section 20.5 strategy invalid | Backend implementation |
| V-8 | `DISCARD ALL` inside a transaction | `BEGIN; DISCARD ALL;` | Error | Passed (error raised) | none | Informs section 20.5 |
| V-9 | Session-level setting leaks to later transactions on the same connection | `set_config(..., false)`, then a new transaction reads it | Value visible (leak), cleared by `RESET ALL` | Passed (leak confirmed) | none | Informs section 20.5 |
| V-10 | Prisma emits RESTRICT and composite keys as specified | Generate the migration SQL and compare with section 18 | Matches; otherwise hand-written SQL (section 21) | Run for `job` (backend foundation, Prisma 6.19.3, PostgreSQL 16.15): empty diff. Run for `app_user`, `network`, `wallet`, `wallet_connection` and `wallet_network` (Wallet Intelligence, 7 December 2026, local PostgreSQL 16): `prisma migrate diff` from the hand-written migration to `schema.prisma` is empty, including both composite foreign keys on `wallet_network` (ON DELETE RESTRICT) that share the `ecosystem` column. Run for `user_password`, `oauth_identity`, `user_session`, `auth_token`, `rate_limit_bucket` and the new `app_user` columns (authentication, local PostgreSQL 16): empty diff. Not yet run on Neon, and not run for the remaining composite-key tables | Hand-written foreign keys | Backend implementation |
| V-11 | Managed provider limits: no superuser, parameter privileges, extension list, role attributes | Run V-1 to V-9 on the chosen provider with its admin role | Same results | **Run on Neon, 6 December 2026** (GitHub Actions run #1, disposable `verify` branch, **PostgreSQL 18.7**, admin role `createrole=true`, `superuser=false`): V-1 to V-9 passed, including V-3 and V-5 (`btree_gist` created). Transaction-local `cupa.actor` works through the Neon pooler. `roles.sql` ran with the provider admin after adding `GRANT cupa_migrate TO CURRENT_USER`. Job-queue database tests passed 9/9 direct and 9/9 pooled. V-12 failed as it did locally | Redesign around provider limits | Production deployment |
| V-12 | Generated columns and checks for the canonical comparison (section 11.4) | Create `protective_action` with the generated hash expressions and the pattern and status checks; insert matching, mismatching, upper-case and malformed intents; try to write a generated column | Table created (`sha256` and `convert_to` accepted in a generated column); checks behave as in section 11.1; writes to generated columns rejected | **Failed** on local PostgreSQL 16.15 (6 December 2026, `backend/scripts/verify-provider.js`): "generation expression is not immutable", because `convert_to` is STABLE. The same holds on PostgreSQL 17. Fallback tested and passed locally: a BEFORE INSERT OR UPDATE trigger computes both hashes and `payload_mismatch`, overrides supplied values and leaves the flag null until compared. Same failure on Neon PostgreSQL 18.7; the trigger fallback passed there too. **Resolved by PO-4: fallback adopted** | Compute the hashes in a BEFORE trigger instead; checks unchanged | Backend implementation |

### 20.5 Connection-pool session reset

Stack: Node.js with Prisma ORM (ARCHITECTURE.md 2, AGENTS.md). Prisma Client keeps its own connection pool and does not expose a hook on connection checkout or return, so a reset command on return cannot be relied on. Prisma also reuses prepared statements on a connection, which `DISCARD ALL` would deallocate. A pooler in transaction mode (for example a provider's PgBouncer) shares one server connection between clients, so any session-level state would leak across clients. The strategy therefore does not depend on a reset command.

**Strategy.**

1. **Transaction-local only.** `cupa.actor` and `cupa.event_detail` are set only with `set_config(name, value, true)`, inside the same interactive transaction (`prisma.$transaction(async (tx) => ...)`) as the protective-action write, through the transaction client `tx`. Never with `SET`, `SET SESSION`, `set_config(..., false)`, or outside a transaction. A `set_config` outside the transaction client runs on another connection or in autocommit and is forbidden.
2. **Revert is automatic.** PostgreSQL discards transaction-local values at COMMIT and at ROLLBACK, including a transaction aborted by an error (verified locally, V-7). After that the settings read as an empty string.
3. **Fail closed.** The event triggers reject a missing or empty `cupa.actor` (section 11.2), so a transaction that forgets to set it cannot inherit a value: it rolls back. An empty `cupa.event_detail` is stored as null, never as another request's detail.
4. **Entry guard.** [App] At the start of each such transaction, before setting values, the code reads both settings with `current_setting(name, true)` and aborts if either is non-empty. A non-empty value means session-level state exists, which is a defect.
5. **No reset inside a transaction.** `DISCARD ALL` cannot run inside a transaction block (V-8), and `RESET ALL` inside one is transactional and would also undo the values just set. Neither is part of the request path. `RESET ALL` may be used only by a pool that offers a connection-return hook outside any transaction; Prisma offers none, so it is not used.
6. **Failed transactions.** On any error the transaction rolls back; the values go with it. The connection returns to the pool with no value set. No retry reuses values from a failed attempt: each attempt sets them again from server-side state.
7. **Worker reuse.** The worker process uses the same rule per job. A job never carries actor or detail across jobs; each job's transaction sets them from the job's own server-side context (`system`).
8. **Redaction.** `cupa.event_detail` is validated and redacted before `set_config` (section 11.2). Because the value lives only for one transaction, redacted detail from one request cannot appear in another's event.
9. **Code review and lint.** A repository check rejects `SET cupa.`, `SET SESSION`, and `set_config(` with a third argument other than `true`.

**Test requirement** (section 23): two operations run back-to-back on a pool of size one, for different users and actors, with event detail on the first only; the second's event has its own actor and a null detail. A transaction that omits the actor after a successful one is rejected.

## 21. Migration and Schema Evolution

- **Naming.** Timestamp-prefixed, descriptive names. Generated by the ORM's migration tooling.
- **Versioning.** Migrations are committed and applied in order. The applied set is recorded in the database.
- **Backward compatibility.** Expand then contract: add new columns or tables, deploy code that writes both, backfill, switch reads, then remove old structures in a later release.
- **Safe changes.** Avoid long locks on large tables. Build indexes concurrently where supported. Add non-null columns in steps.
- **Rollback.** Each migration states whether it is reversible. Irreversible migrations need a tested backup before applying.
- **Production controls.** Reviewed before merge, applied by the migration role only, never from a developer machine against production.
- **Data migrations.** Validated with row counts and constraint checks before and after.

**Constraints Prisma cannot declare.** Roles, function ownership, `SECURITY DEFINER` functions, function `search_path` settings, EXECUTE revokes, default privileges, partial unique indexes, `NULLS NOT DISTINCT`, partial indexes, check constraints (including `num_nonnulls`), exclusion constraints, the `btree_gist` extension, the hash trigger for `prepared_intent_hash`, `submitted_payload_hash` and `payload_mismatch` (PO-4), triggers, column-level grants and the `SKIP LOCKED` claim query are not expressible in the Prisma schema language. Composite foreign keys that share a column with another relation (for example `network_id` in `balance_snapshot`) are expressible with Prisma `@relation(fields: [...], references: [...])` on a compound `@@unique`, but must be checked after `prisma migrate` generates them. **Migration ordering.** Create parent tables and their compound unique keys before any child composite foreign key; create trigger functions before triggers; create `cupa_event_writer`, transfer the two event-writing functions to it and revoke their EXECUTE from `PUBLIC` before creating their triggers (section 20.2); apply column-level grants and revokes after all tables exist; revoke default `PUBLIC` privileges first. No migration exists yet, so the v0.4 SET NULL actions and the v0.5 change of `notification.incident_id` need no migration; the first migration declares RESTRICT directly.

**Referential actions in Prisma.** Prisma declares `onDelete` actions (`Restrict`, `Cascade`, `SetNull`, `NoAction`) per relation. Whether the adopted Prisma version emits RESTRICT correctly for every composite relation here must be verified against the generated SQL. Column-level grants are not expressible in Prisma and are hand-written.

Several tables use one key column in two composite relations (for example `network_id` in `security_check_evidence` and `risk_assessment_check`). Whether the adopted Prisma version accepts a scalar shared across relations with different referential actions must be verified before implementation. If it does not, those foreign keys are hand-written SQL and Prisma declares only the simple relations. The column-list `ON DELETE SET NULL` used in v0.4 is removed and no longer a reason for the version floor. The minimum PostgreSQL version stays 15 (proposed) because the open-finding index uses `NULLS NOT DISTINCT` (section 9.2) and section 20.1 relies on PostgreSQL 15 parameter privileges. The exclusion constraint needs the `btree_gist` extension to be available on the managed database; this must be confirmed with the hosting provider, which is not decided. They must be written as hand-written SQL inside migrations, and listed in a migration checklist so a regenerated migration never drops them. Composite foreign keys, composite primary keys, enums, `jsonb`, `numeric` and `@@map` table names are supported by Prisma directly.

No migration or schema file is created by this document.

## 22. Open Decisions and Schema Dependencies

| Decision | Effect on the schema |
|---|---|
| D-1 | `wallet_connection.connector` values |
| D-2 | `wallet_network.checkpoint` shape, `monitoring_run` cadence, provider rows |
| D-3 | Which `price_observation` sources exist |
| D-4, D-5 | `investigation.model_provider`, `model_name`, tool-call records |
| D-6 | `check_definition` rows and which use providers |
| D-7, D-8 | Notification channel values, delivery records, any recipient contact fields |
| D-10 | All retention periods, raw-response retention, audit deletion, backup retention |
| D-11, D-24 | `simulation_record.provider_id`, unavailable reasons |
| D-12 | None directly. Which capabilities block release decides which verification items in section 20.4 must pass before release. |
| D-14, D-21 | `transaction_analysis.intake_method`, `input_reference` shape |
| D-15, D-16 | `protective_action.action_type` values: `evm_approval_revocation` and, pending owner approval of D-16, `solana_delegate_revocation`. Migration `20261208000005` adds `security_target_type` `token_account`, `monitoring_event_type` `delegate_observed` and `delegate_removed`, and two `check_definition` rows. Migration `20261208000006` adds `approval.token_mint` (Solana only, immutable) and makes the challenge, intent and tx hash constraints depend on the ecosystem or action type. |
| D-18, D-22 | `expected_delay_seconds`, monitoring scope |
| D-19 | `scoring_version.provisional`, thresholds |
| D-20 | None. Success-metric targets (PRD 15) need no schema field until metrics are defined. |
| D-23 | `notification_preference.settings`, incident notification rules |

**Product-owner decisions recorded in this schema.**

Status values: **Approved** (decided by the product owner and implemented in this schema), **Unresolved** (needs a product-owner decision; not implemented).

| ID | Status | Decision or question | Section | Resolves |
|---|---|---|---|---|
| PO-1 | Approved | Incidents are linked to investigations through a dedicated many-to-many table `investigation_incident`, not through `investigation_evidence`. Same user and same network enforced in the database. | 12.4 | Audit finding H-3 (PRD 7.9) |
| PO-2 | Approved | Incidents have exactly one origin: a wallet network (monitoring) or an investigation. Investigation-originated incidents inherit owner and network from the investigation; no networkless incident. `investigation_incident` holds additional related investigations only. | 12.4, 16.2 | PRD 4 incident definition; FR-022; PRD 7.9 |
| PO-3 | Approved | Canonical execution intent is `chainId`, `from`, `to`, `value`, `data`. Supporting fields are evidence only. A mismatch forces `verified_failed`; `verified_successful` needs a match and a successful receipt; inconclusive stays `unverified`. | 11.1, 11.4 | SECURITY_MODEL.md T-13, 9.6, 19 |
| PO-4 | Approved | `prepared_intent_hash`, `submitted_payload_hash` and `payload_mismatch` are computed by a SECURITY INVOKER BEFORE INSERT OR UPDATE trigger (`protective_action_hash`) that overwrites supplied values, not by generated columns, because `convert_to` is not immutable (V-12). Same expressions, same comparison rules. | 11.1, 11.2, 20.4 | V-12 |
| PO-5 | Approved | Production database: Neon, PostgreSQL 18.7 (minimum stays 15). Preview uses separate Neon branches with no production data. | 20.4, DEPLOYMENT.md | V-11 |

**Schema items requiring product-owner approval.** These are not PRD decisions and have no decision ID. Each is unresolved. The schema shows a labelled proposed approach only.

| Item | Section | Proposed approach | Related documents |
|---|---|---|---|
| `not_started` monitoring status | 6.2 | Initial status until first successful check | SECURITY_MODEL.md 13.2, ARCHITECTURE.md 9, PRD A-7 |
| Status when `monitoring_selected = false` | 6.2 | Excluded from scheduling, never `active` | SECURITY_MODEL.md 13.2 |
| Prepared-action expiry: whether, how long, what triggers it | 11.1, 11.2 | `expires_at` and `expired` status, no duration | SECURITY_MODEL.md 9.3 |
| Activity history: audit-log view or separate owned record | 16.1 | `subject_user_id` on audit_log; `protective_action_event` owned | ARCHITECTURE.md 8, SECURITY_MODEL.md 9.2, AGENT_SPECIFICATION.md 11.3 |
| Score ranges per category | 9.3 | Loaded from PRD 8.1 as provisional data, versioned | PRD 8.1, D-19 |
| Partitioning approach | 18.1 | None in first release; later options listed | D-10 |
| Confidence scale | 8.3 | `high`, `medium`, `low` | PRD 8.2, 8.3 |
| Severity scale | 9.2, 16.2 | Five levels | PRD 8.3 |
| Finding resolution rules | 9.2 | Rule-defined, never by missing data | PRD 7.9, D-23 |
| Hard-deletion procedure and audit-record handling | 19.2 | Register and order defined; every operation blocked | D-10 |
| Investigation-incident deduplication scope | 16.2 | Open partial unique on (`user_id`, `network_id`, `dedup_key`); key from target and finding key | PRD FR-022, SECURITY_MODEL.md 13.1 |
| Investigation-incident raising and resolution rules | 16.2 | Raised only from completed confirmed or potential-risk checks; resolved by owner action or a later clean completed investigation, never by missing data | PRD 7.9, D-23, finding resolution rules |

D-9 and D-17 are resolved (PRD 18): `app_user` holds name, email and verification time, sessions are server-side, and every user-owned record needs an `app_user` with a verified email (sections 5.1, 5.2, 5.5 to 5.8).

**Implementation dependencies** (not product decisions): the `cupa_api` and `cupa_worker` grant split (section 20.3); Prisma composite-key and RESTRICT output (V-10); the maximum `cupa.event_detail` size (section 11.2); retry and timeout values (API_INTEGRATION.md V-7).

**Verification requirements**: section 20.4, items V-1 to V-12. Neon PostgreSQL 18.7 is the chosen provider (PO-5); V-1 to V-9 and V-11 passed there. V-12 is resolved by PO-4. V-10 passed locally for the Wallet Intelligence and authentication tables; it still blocks the other composite-key tables until each is migrated and compared.

## 23. Implementation Readiness Checklist

- [ ] Entity definitions reviewed against PRD, ARCHITECTURE.md and SECURITY_MODEL.md.
- [ ] Every relationship and deletion rule validated.
- [ ] Ownership path confirmed for every user-owned table.
- [ ] Security review of roles, sensitive fields and audit protections.
- [ ] Indexes tied to real queries.
- [ ] Retention rules applied once D-10 is resolved.
- [ ] Migration strategy and tooling confirmed.
- [ ] Queue tables, claiming and recovery tested, including worker crash.
- [ ] Evidence traceability tested from finding to source.
- [ ] Protected-action payload immutability, transition rules and duplicate prevention tested.
- [ ] Tests confirm unavailable checks cannot carry `no_issue_detected`.
- [ ] Tests confirm watch-only wallets cannot create protective actions, through the API and by direct insert.
- [ ] Tests confirm a protective action cannot reference another wallet network's approval.
- [ ] Tests confirm illegal protective-action transitions are rejected.
- [ ] Tests confirm a finding cannot reference an unavailable or no-issue check.
- [ ] Hand-written SQL constraints and triggers listed and verified after every migration.
- [ ] Tests confirm every composite key in section 18.3 rejects cross-network and cross-user rows.
- [ ] Tests confirm a protective action cannot be inserted with any status other than `prepared`, and that no update can skip `protective_action_validate_transition`.
- [ ] Tests confirm an action insert creates exactly one event with a null `from_status`, each accepted status change creates exactly one event, an update without a status change or a rejected transition creates none, and a failed event insert rolls back the action change.
- [ ] Tests confirm a missing, empty or unsupported `cupa.actor`, and an `cupa.event_detail` that is not a JSON object or is over the size limit, each reject the action change and roll it back.
- [ ] Tests confirm `cupa.event_detail` cannot change the result of any protective-action validation trigger.
- [ ] Review confirms every API handler and worker that changes a protective action sets `cupa.actor` from server-side state, never from client input, and redacts `cupa.event_detail`.
- [ ] Tests confirm `cupa_api` cannot insert directly into `protective_action_event`.
- [ ] Tests confirm `cupa_worker` cannot insert directly into `protective_action_event`.
- [ ] Tests confirm a valid protective-action insert creates exactly one initial event.
- [ ] Tests confirm a valid status transition creates exactly one event.
- [ ] Tests confirm an update without a status change creates no event.
- [ ] Tests confirm an invalid transition creates no event.
- [ ] Tests confirm a missing or invalid actor causes rollback.
- [ ] Tests confirm invalid event detail causes rollback.
- [ ] Tests confirm an event insertion failure rolls back the parent action operation.
- [ ] Tests confirm runtime roles cannot `SET ROLE` to, or inherit privileges of, `cupa_event_writer`, and cannot EXECUTE the event-writing functions.
- [ ] Tests confirm runtime roles cannot update or delete lifecycle events (`cupa_retention` DELETE tested separately under D-10).
- [ ] Tests confirm `cupa_event_writer` cannot update or delete lifecycle events.
- [ ] Tests confirm the event functions cannot write to unrelated tables (`cupa_event_writer` holds no other table privilege).
- [ ] Tests confirm trigger execution does not recurse.
- [ ] Deployment check: both event-writing functions are owned by `cupa_event_writer`, are `SECURITY DEFINER`, have `search_path = pg_catalog, pg_temp`, and grant EXECUTE to no runtime role or `PUBLIC`.
- [ ] Tests confirm a risk assessment with a category outside its version's range is rejected.
- [ ] Tests confirm application roles cannot disable triggers.
- [ ] Tests confirm evidence cannot be linked to a check on another network, and analysis evidence cannot support another analysis's check.
- [ ] Tests confirm `risk_assessment_check` rejects mismatched network, scope and same-type target, on INSERT and UPDATE.
- [ ] Tests confirm a public assessment cannot include a private check.
- [ ] Tests confirm an investigation cannot cite another user's transaction analysis, wallet-scoped or analysis-scoped record, on INSERT and UPDATE.
- [ ] Tests confirm a follow-up investigation cannot reference another user's investigation, on INSERT and UPDATE.
- [ ] Tests confirm `investigation_incident` accepts a link where the investigation and incident have the same user and the same network.
- [ ] Tests confirm `investigation_incident` rejects a link to another user's incident, and a link that names another user's `user_id`.
- [ ] Tests confirm `investigation_incident` rejects a link where the incident is on a different network from the investigation, for either incident origin.
- [ ] Tests confirm `investigation_incident` rejects a link to an investigation with a null `network_id`.
- [ ] Tests confirm `investigation_incident` rejects a duplicate (`investigation_id`, `incident_id`) pair.
- [ ] Tests confirm `investigation_incident` rejects a nonexistent investigation, incident or wallet network.
- [ ] Tests confirm an UPDATE of any `investigation_incident` column that breaks ownership or network consistency is rejected, and application roles have no UPDATE grant.
- [ ] Tests confirm `investigation.network_id` can be set once from null and then cannot change.
- [ ] Tests confirm deleting an investigation or incident with a link fails, the link is never cascaded, and only `cupa_retention` can delete a link.
- [ ] Tests confirm scope columns and evidence content cannot be updated.
- [ ] Tests confirm deleting a wallet network, wallet or transaction analysis that scopes any record fails, and no scope column becomes null.
- [ ] Tests confirm a scope column cannot be changed from a value to null or from null to a value, by any application role.
- [ ] Tests confirm application roles lack UPDATE on scope and ownership columns and lack DELETE on scoped tables.
- [ ] Tests confirm evidence cannot reference a provider request with a null or different network.
- [ ] Deployment check: no application role is an owner, superuser or managed admin, or holds TRIGGER or SET on session_replication_role.
- [ ] Tests confirm two users monitoring the same address each get their own open finding.
- [ ] Tests confirm the section 19.2 order deletes a test user with no RESTRICT failure, and any out-of-order step fails.
- [ ] Tests confirm a running job without lock columns, or a pending job with them, is rejected.
- [ ] Tests confirm every API `errorType` maps to the `unavailable_reason` in API_INTEGRATION.md 6.9.1, and an unknown error stores an `unavailable` check with `provider_error`.
- [ ] Tests confirm `simulation_record.unavailable_reason` rejects values outside the `security_check` set.
- [ ] Tests confirm each monitoring status assignment rule in section 6.2, including that a missed interval with a working provider sets `degraded` and total provider failure sets `unavailable`.
- [ ] Deployment check: actual grants equal the section 20.3 matrix exactly (compare `information_schema.role_table_grants` and `column_privileges`), and `PUBLIC` holds nothing.
- [ ] Tests confirm each role can run every SECURITY INVOKER trigger its writes fire, with only the section 20.3 grants.
- [ ] Section 20.4 items V-1 to V-9 re-run on the target PostgreSQL version; V-5 and V-11 on the chosen hosting provider.
- [ ] Tests confirm, on a pool of one connection, that actor and event detail from one operation never appear in the next (section 20.5), and that the entry guard aborts on a non-empty setting.
- [ ] PO-2: a monitoring-originated incident (wallet network set, investigation null, owner and network from the wallet network) is accepted.
- [ ] PO-2: an investigation-originated incident (investigation set, wallet network null, owner and network from the investigation) is accepted.
- [ ] PO-2: an incident with both origins set is rejected.
- [ ] PO-2: an incident with neither origin set is rejected.
- [ ] PO-2: an incident whose `user_id` differs from its investigation's or wallet's owner is rejected.
- [ ] PO-2: an incident whose `network_id` differs from its investigation's or wallet network's network is rejected.
- [ ] PO-2: an incident from an investigation with a null `network_id` is rejected.
- [ ] PO-2: a second open incident with the same (`wallet_network_id`, `dedup_key`), or the same (`user_id`, `network_id`, `dedup_key`) for investigation origin, is rejected; a retried creation job finds the existing incident.
- [ ] PO-2: an `investigation_incident` link to another user's or another network's incident is rejected, and a link naming the incident's originating investigation is rejected.
- [ ] PO-2: a notification for an incident of either origin is rejected unless `notification.user_id = incident.user_id`.
- [ ] PO-2: the Threat Centre query by `incident.user_id` returns the user's investigation-originated incidents in their own group and no other user's incidents.
- [ ] PO-2: `incident_check` rejects a wallet-scoped check, another user's analysis-scoped check, or a check on another network for an investigation-originated incident.
- [ ] PO-2: origin, owner, network and dedup columns of `incident` cannot be updated, and deleting an investigation that originated an incident fails.
- [ ] PO-3: matching canonical intents give `payload_mismatch = false`.
- [ ] PO-3: a different `chainId` gives a mismatch.
- [ ] PO-3: a different `from` gives a mismatch.
- [ ] PO-3: a different `to` gives a mismatch.
- [ ] PO-3: a different `value` gives a mismatch.
- [ ] PO-3: different `data` gives a mismatch.
- [ ] PO-3: different gas fields with a matching intent give no mismatch.
- [ ] PO-3: a different nonce with a matching intent gives no mismatch.
- [ ] PO-3: a submitted transaction with a missing intent field stores no comparison and can only end `unverified`.
- [ ] PO-3: an intent with upper-case hex, odd-length calldata, leading zeros, whitespace or another key order is rejected by the canonical-pattern check.
- [ ] PO-3: a mismatch with any receipt result allows only `verified_failed`.
- [ ] PO-3: a match with a successful receipt allows only `verified_successful`.
- [ ] PO-3: a match with a reverted receipt allows only `verified_failed`.
- [ ] PO-3: a match with no conclusive receipt allows only `unverified`.
- [ ] PO-3: model output and the investigator's tools cannot change any comparison column, status or hash.
- [ ] PO-3, PO-4: a supplied value for `prepared_intent_hash`, `submitted_payload_hash` or `payload_mismatch` is overwritten by the trigger, and no grant allows writing them; `cupa_api` cannot write the comparison or execution columns or `verified_at`.
- [ ] PO-3: `submitted_tx_details` with a signature key is rejected.
- [ ] Open decisions in section 22 resolved or explicitly deferred.
