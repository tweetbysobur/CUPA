# CUPA Architecture

| | |
|---|---|
| Status | Draft for approval |
| Last updated | 6 December 2026 |
| Product source of truth | `PRD.md` v1.2.1 |
| Agent rules | `AGENTS.md` |

This document describes CUPA's system components, boundaries and data flows. It does not change product scope. Where it touches an open product decision, it names the decision and leaves it open. Nothing here selects a provider, SDK or library. Proposals that need approval are marked **Proposed**.

---

## 1. Overview

CUPA starts as a modular monolith with an independently running background worker.

| Part | Technology | Owns |
|---|---|---|
| Frontend | Next.js, JavaScript, Tailwind CSS | Presentation and user interaction |
| API server | Node.js, Express.js, JavaScript | Business logic, authorisation, the only route to data and providers |
| Worker | Node.js, same codebase as the API | Long-running and scheduled jobs |
| Database | PostgreSQL with Prisma ORM | Application state, evidence, audit records |
| Job queue | Durable queue with retry and deduplication | Handing work from the API and schedules to the worker |
| Provider layer | Adapters inside the backend | All calls to blockchain, intelligence, model and notification providers |

The API and the worker share the same application modules and database access layer. They deploy and scale independently.

This gives clear separation of responsibilities without distributed infrastructure. Services are split out only when a measured need appears.

---

## 2. System structure

```
User
 |
 v
Next.js frontend ------------------------------+
 |  HTTPS, REST                                | Wallet app (user's own)
 v                                             | signs approved actions
Express API                                    |
 |                                             |
 +-- Authentication                            |
 +-- Application services                      |
 |     Wallet, Portfolio, Intelligence,        |
 |     Security Analysis, Risk Assessment,     |
 |     Approval Guardian, Safe Trade,          |
 |     Monitoring, Investigation,              |
 |     Notification, Audit                     |
 |                                             |
 +-- Provider layer (adapters)                 |
 |     EVM, Solana, Intelligence, Market,      |
 |     Model, Notification                     |
 v                                             |
PostgreSQL  <--------  Worker  <--- Job queue  |
                        |                      |
                        +-- Monitoring         |
                        +-- Scheduled scans    |
                        +-- Investigations     |
                        +-- Risk updates       |
                        +-- Notification delivery
                        +-- Transaction status tracking
```

The user's wallet app sits outside CUPA. CUPA hands it an unsigned, prepared action. The wallet owner signs and submits it from the wallet. CUPA then tracks and verifies the result.

The AI Security Investigator runs inside the Investigation Service. It calls approved application services only. It has no direct access to providers, the database or any wallet.

---

## 3. Module map

How the backend modules map to the PRD modules and functional requirements.

| Backend module | PRD module | Requirements |
|---|---|---|
| Authentication | Cross-cutting | Section 10. Google, and wallet sign-in with a Solana or EVM wallet (D-9, amended 12 December 2026). Email and password is built and off until an email provider exists. Verified account required for user-owned records (D-17). |
| Wallet | 7.1 Wallet Intelligence | FR-001, FR-002, FR-003, FR-004 |
| Portfolio | 7.2 Portfolio Intelligence | FR-005, FR-019 |
| Intelligence | 7.3 Token and Contract Intelligence | FR-006 |
| Security Analysis | 7.3, 7.4, 7.5, 7.6 | FR-006, FR-007, FR-008, FR-017 |
| Risk Assessment | 8 Risk Assessment Framework | FR-017 |
| Approval Guardian | 7.4 Approval Guardian, 7.8 Response Engine | FR-007, FR-008, FR-009, FR-010 |
| Safe Trade | 7.5 Safe Trade Engine | FR-010, FR-011, FR-018, FR-021 |
| Monitoring | 7.6 Wallet Guardian | FR-013, FR-022, FR-023 |
| Investigation | 7.7 AI Security Investigator | FR-012, FR-016 |
| Notification | 7.9 Threat Centre and Notifications | FR-014, FR-015, FR-022 |
| Audit | 10.4 Audit trail | FR-016 |

The Autonomous Response Engine (PRD 7.8) is not a separate module. Its action lifecycle is owned by the protected-action flow in section 8 of this document and is used by Approval Guardian and Safe Trade.

Each module exposes a documented internal interface. Modules do not read each other's tables directly.

---

## 4. Frontend

The frontend owns presentation and interaction. It holds no business rules that affect security outcomes.

Areas, following PRD 11.1 (navigation is provisional):

| Area | Backed by |
|---|---|
| Authentication | Authentication |
| Overview | Several services, read-only aggregates |
| Wallets | Wallet, Monitoring |
| Portfolio | Portfolio |
| Security Scanner | Intelligence, Security Analysis, Risk Assessment |
| Transactions (Safe Trade) | Safe Trade |
| Approvals | Approval Guardian |
| AI Investigator | Investigation |
| Threat Centre and notifications | Monitoring, Notification |
| Settings | Authentication, Notification, Wallet |

Responsibilities:

- Display wallet, portfolio, findings, risk assessments and monitoring status, with data freshness.
- Submit investigation requests.
- Present prepared actions and pre-signing reports.
- Hand prepared, unsigned actions to the user's wallet for signing.
- Receive in-app notifications.

Rules:

- Never hold provider API keys. All provider calls go through the API.
- Never request seed phrases or private keys.
- Wallet connections request the public address only (PRD 9.4).
- Validate input for usability. The API validates again and is the authority.
- Authentication and authorisation are enforced by the API, not the frontend.
- Never display an unavailable check as a clean result.

---

## 5. Backend modules

| Module | Responsibility |
|---|---|
| Authentication | Server-side sessions, Google sign-in and linking, wallet sign-in and linking (a signed, single-use, 10 minute message for a Solana or EVM wallet), CSRF protection, rate limits and authorisation (D-9, D-17; SECURITY_MODEL.md 5.1). Email and password with verification and reset is built and switched off in production. |
| Wallet | Connected wallets and watch-only addresses, their networks and metadata. Records whether each address is connected or watch-only. |
| Portfolio | Balances, holdings and valuation. Marks missing, stale or unreliable prices. Valuation is informational, never a security verdict. |
| Intelligence | Token, contract and market data retrieval through adapters. |
| Security Analysis | Runs deterministic checks and normalises their results (section 7). |
| Risk Assessment | Calculates explainable scores from check results with versioned rules (section 7). |
| Approval Guardian | Inspects EVM allowances and Solana delegates and authorities. Prepares supported revocations. Its verification worker compares the submitted transaction's canonical execution intent with the prepared intent and records the outcome (`DATABASE_SCHEMA.md` 11.4). Solana action scope is open (D-16). |
| Safe Trade | Analyses supplied transactions and produces pre-signing risk reports. How transactions reach CUPA is open (D-14, D-21). |
| Monitoring | Coordinates monitoring per address and network, records coverage, delay and gaps, generates and deduplicates incidents. |
| Investigation | Runs investigations and hosts the AI Security Investigator. Raises investigation-originated incidents from deterministic check results, owned by the investigation's user and on its network (`DATABASE_SCHEMA.md` 16.2). |
| Notification | In-app notifications. Email and Telegram only after D-7 and D-8. |
| Audit | Records investigations, sources, findings, scoring versions, approvals, rejections, transaction identifiers, execution and verification results, and errors (PRD 10.4). |

---

## 6. Blockchain integration

Core logic never depends on a single provider. Each ecosystem has its own adapter. Adapters return normalised records, so services never parse provider-specific responses.

| EVM adapter | Solana adapter |
|---|---|
| Address validation and chain ID checks | Public key validation |
| Native and token balances | SOL and token balances |
| Transaction history | Transaction history |
| Token and contract information | Token accounts, token program and extensions |
| Allowance inspection | Mint authority, freeze authority, delegate inspection |
| Approval revocation preparation | Protective action preparation, limited to the scope D-16 approves |
| Transaction status tracking | Transaction status tracking |

Example normalised permission record, as the Security Analysis Service receives it:

```
{
  network, ecosystem,            // "ethereum", "evm"
  owner, asset, spender,
  kind,                          // "allowance" | "delegate" | "authority"
  amount, isUnlimited,
  source, retrievedAt,
  coverage                       // "complete" | "partial" | "unavailable", with reason
}
```

Every adapter result carries its source, retrieval time and coverage. A failed or partial retrieval is reported as such and becomes an unavailable check downstream. It is never reported as an empty result.

Provider and SDK choices are not made here. They follow the evaluation in PRD 9.3 and the open decisions D-1, D-2, D-3, D-6 and D-11.

---

## 7. Security analysis and risk assessment

### 7.1 Checks

The Security Analysis Service retrieves evidence through adapters and runs deterministic checks. Every check run produces one record:

| Field | Meaning |
|---|---|
| Check identifier and version | Which rule ran |
| Network | Where it ran |
| Target | Wallet, token, contract or transaction |
| Status | `completed` or `unavailable` |
| Outcome (if completed) | `confirmed_finding`, `potential_risk` or `no_issue_detected` |
| Evidence | The data the result rests on |
| Source and timestamp | Where and when the data came from |
| Confidence | Evidence quality and remaining uncertainty |
| Failure reason (if unavailable) | Provider outage, unsupported network or asset, timeout, missing data |

### 7.2 Classification for users

PRD 8.3 says every item shown to a user is exactly one of: confirmed finding, potential risk, unavailable check.

`no_issue_detected` is a check outcome, not a fourth finding class. It is never shown as a finding. It feeds the "checks completed" count and the Informational category, which PRD 8.1 defines as "no risk indicators identified by completed checks". It never implies safety, and it is always shown beside the unavailable checks.

### 7.3 Risk assessment

The Risk Assessment Service consumes check records and applies documented, deterministic, versioned rules (PRD 8.2):

- Each signal's contribution is documented.
- Correlated signals are not double-counted.
- Unavailable checks are never counted as negative results and are listed with every score.
- Category thresholds follow PRD 8.1 and stay provisional until calibrated (D-19).

Each assessment stores its score, category, scoring version, timestamp, the check records it used and the unavailable checks.

A language model never calculates, adjusts or invents a score.

---

## 8. Protected actions

This flow implements PRD 7.8 and section 10.2 for every protected action. Today only approval revocation is approved (FR-009). Other actions wait on D-15 and D-16.

```
1  Event detected or user request
2  Investigation
3  Severity and evidence determined
4  Recommendation
5  Prepare unsigned action (connected wallets only)
6  Present: network, target, function, token and amount,
   approval amount, estimated fees, warnings, expected effect, limitations
7  Wallet owner approves and signs in their own wallet
8  Track the submitted transaction
9  Verify the resulting on-chain state
10 Record the outcome in the audit log
```

Rules enforced in code, not only in the interface:

- No step after 6 runs without the owner's signature from step 7.
- The backend never holds keys and never signs or submits.
- Step 5 is refused for watch-only addresses.
- Duplicate or conflicting prepared actions for the same target are blocked.
- A prepared action is never described as executed.

---

## 9. Background processing

Long-running work runs in the worker, not in API requests.

Initial jobs:

- Wallet activity monitoring
- Scheduled wallet scans
- Token and contract investigations
- Incident generation and deduplication
- Risk assessment updates
- Notification delivery
- Transaction status tracking

Monitoring flow:

```
Activity detected or polling interval reached
 -> Monitoring job
 -> Retrieve transaction evidence
 -> Run relevant checks
 -> Create or update incident (deduplicated, FR-022)
 -> Update risk assessment
 -> Save results and monitoring checkpoint
 -> Notify the user if the incident is new or materially changed
```

Each address and network keeps a monitoring checkpoint: last successful check, current status (active, delayed, degraded, paused, unsupported, unavailable) and the reason. A missed interval or provider outage sets degraded status, or unavailable status when no provider can serve the network (`SECURITY_MODEL.md` 13.2, `DATABASE_SCHEMA.md` 6.2). It is never treated as "no events" (PRD 13, Reliability).

Monitoring method and acceptable latency per network are open (D-2, D-18). The product does not claim real-time monitoring until infrastructure and providers support it.

---

## 10. AI Security Investigator

A controlled orchestration layer inside the Investigation Service.

```
User request
 -> Interpret request
 -> Identify missing information (ask the user if needed)
 -> Select approved tools
 -> Call application services
 -> Receive verified evidence and check records
 -> Generate explanation
 -> Return structured investigation
```

Approved tools are internal service calls with fixed input and output schemas. The investigator cannot reach providers, the database or wallets directly.

It can:

- Interpret natural-language requests
- Coordinate approved tools
- Explain findings and summarise results
- Identify missing information
- Ask Approval Guardian to prepare a supported action, which then follows section 8

It cannot:

- Invent on-chain facts
- Override deterministic results
- Assign or change a risk score
- Sign, submit or execute anything, or move assets

Explanations are stored and displayed separately from verified evidence, so users can always tell them apart. Reports from Safe Trade and incidents from Monitoring are passed through unaltered (PRD 7.7).

The model provider sits behind a configurable adapter. Provider and model are open (D-4). Which tasks need tool calling, structured output or background execution is open (D-5). Secrets and unnecessary personal data are never sent to the model provider.

---

## 11. Data model (conceptual)

A conceptual entity list. The Prisma schema, relationships, constraints, indexes and retention rules belong in `DATABASE_SCHEMA.md`. Retention is open (D-10).

| Entity | Holds |
|---|---|
| User | Account: name, email, verification time. Password hash, Google identities, sessions and single-use tokens in their own tables (DATABASE_SCHEMA.md 5). Preferences. |
| Wallet | Owner, public address, ecosystem, access type (connected or watch-only), label |
| WalletConnection | Connection status and wallet provider for connected wallets |
| WalletNetwork | One row per wallet and network: selected for monitoring, monitoring status, last checkpoint, delay, gap reason |
| Network | Identifier, name, ecosystem, provider configuration reference, documented capabilities |
| Asset | Token address, network, symbol, metadata |
| BalanceSnapshot | Wallet, asset, balance, valuation, price source, timestamp, freshness |
| Transaction | Network, hash, sender, recipient, value, status, timestamp |
| SecurityCheck | Check ID and version, target, status, outcome, evidence, source, timestamp, confidence, failure reason |
| SecurityFinding | Classification, severity, evidence, linked check |
| RiskAssessment | Target, score, category, scoring version, timestamp, linked checks, unavailable checks |
| Approval | Wallet, asset, spender, allowance or delegate, network, retrieved at |
| ProtectiveAction | Type, prepared unsigned data, canonical execution intent, lifecycle status, owner decision, transaction reference, submitted intent and comparison, verification result |
| Investigation | Request, status, tool calls, results, evidence references, model explanation (stored apart from evidence) |
| Incident | Origin (wallet network or investigation, exactly one), owner, network, classification, severity, findings, status, deduplication key |
| Notification | Recipient, incident, channel, delivery status, timestamp |
| AuditLog | Actor, action, target, timestamp, outcome |

Changes from the first draft list: `MonitoredAddress` became `WalletNetwork`. Monitoring status, coverage and delay are reported per wallet and per network (FR-023), and one EVM address spans several networks. Incidents carry a deduplication key (FR-022).

---

## 12. External providers

Every provider sits behind its own adapter. None is committed until evaluated for coverage, accuracy, terms, reliability, rate limits and cost (PRD 9.3).

| Category | Candidates named in the PRD | Decision |
|---|---|---|
| EVM and Solana RPC, indexing | Not named | D-2 |
| Wallet connection | WalletConnect, Solana Wallet Adapter | D-1 |
| Token and contract security | GoPlus, Slither | D-6 |
| Transaction simulation | Tenderly | D-11, D-24 |
| Market data | CoinGecko Analyst API | D-3 |
| Model provider | Not named | D-4 |
| Email | Not named | D-7 |
| Telegram | Telegram Bot API | D-8 |

CoinGecko is never CUPA's only security source. A provider outage, unsupported asset or unsupported network always produces an unavailable check. Credentials stay on the server.

---

## 13. Security boundaries

Enforced by the architecture:

1. No seed phrase or private key collection, anywhere.
2. No server-side signing. The backend holds no wallet keys.
3. No autonomous transaction submission or trade execution.
4. Every protected action needs explicit owner authorisation and a wallet signature.
5. Protected actions are refused for watch-only addresses.
6. All provider responses are validated, including chain IDs and addresses.
7. All protected API routes require authorisation.
8. Sensitive operations write audit records.
9. Provider failures never produce clean results.
10. Model explanations stay distinguishable from verified evidence.
11. Provider and notification credentials stay on the server and out of logs.

`SECURITY_MODEL.md` will hold the threat model and trust boundaries.

---

## 14. Deployment

| Component | Initial form |
|---|---|
| Frontend | Next.js application |
| API | Express.js server |
| Worker | Separate Node.js process from the same codebase |
| Database | Managed PostgreSQL |
| Queue | Durable queue with retries and deduplication |

**First-release direction:** a PostgreSQL-backed queue, so the first release needs no second datastore. It is approved by the product owner as the direction, not yet implemented. It must provide durable job storage, retry and failure handling, job deduplication, controlled concurrency, visibility into pending and failed jobs, and recovery after worker restarts. Redis remains a future scaling option, not a first-release requirement.

Hosting provider: not decided.

---

## 15. Delivery order

Small, testable modules, in this order:

1. Foundation: repository structure, configuration, database, authentication, wallet integration
2. Adapters and the deterministic Security Analysis and Risk Assessment services
3. Approval Guardian and the protected-action flow
4. Monitoring, incidents and in-app notifications
5. Safe Trade (after D-14 and D-21)
6. Investigation orchestration and the AI Security Investigator (after D-4)

No agent behaviour is built on top of unverified security infrastructure.

---

## 16. Supporting documents

| Document | Status |
|---|---|
| `ARCHITECTURE.md` | This draft |
| `SECURITY_MODEL.md` | Draft for review |
| `AGENT_SPECIFICATION.md` | Draft for review |
| `API_INTEGRATION.md` | Draft for review |
| `DATABASE_SCHEMA.md` | Draft for review |
| `TESTING_STRATEGY.md` | Planned |
| `ROADMAP.md` | Planned. Listed in PRD 20. |

All must stay consistent with `PRD.md`.

---

## 17. Open decisions this architecture depends on

| ID | Affects |
|---|---|
| D-1 | Wallet connection adapters |
| D-2 | RPC and indexing adapters, monitoring method |
| D-3 | Market data adapter coverage |
| D-4, D-5 | Model adapter, investigator tooling |
| D-6 | Which checks run internally and which use providers |
| D-7, D-8 | Notification channels beyond in-app |
| D-10 | Retention rules |
| D-11, D-24 | Simulation adapter, behaviour where no simulator exists |
| D-14, D-21 | Safe Trade intake |
| D-15, D-16 | Protected actions beyond EVM revocation |
| D-18, D-22, D-23 | Monitoring latency, scope and alert thresholds |
| D-19 | Score calibration |
