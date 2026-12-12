# CUPA Security Model

| | |
|---|---|
| Version | 1.0 |
| Status | Draft for review |
| Document type | Security architecture and threat model |
| Product source of truth | `PRD.md` v1.2.1 |
| Related | `ARCHITECTURE.md`, `AGENTS.md` |

---

## 1. Purpose

This document defines the security principles, trust boundaries, permissions, threat model and safeguards governing CUPA.

It establishes how CUPA protects user data, interacts with blockchain networks, processes security intelligence, coordinates investigations and prepares protective actions.

`PRD.md` remains the source of truth for product functionality and scope. This document translates those requirements into security controls and implementation expectations.

---

## 2. Core security principles

1. **User ownership.** Users retain control of their wallets and assets.
2. **Least privilege.** CUPA accesses only the information and permissions required for approved functionality.
3. **No custody.** CUPA never collects or stores wallet private keys or seed phrases.
4. **Explicit authorisation.** State-changing wallet actions require explicit user approval and wallet-owner signing.
5. **Evidence-based security.** Findings must originate from verifiable evidence.
6. **Deterministic risk assessment.** Risk scores come from documented application rules.
7. **Transparent uncertainty.** Missing, stale or unavailable data stays visible.
8. **Auditable operations.** Security-sensitive activities have traceable records.
9. **Provider independence.** No external provider is an unquestionable source of truth.
10. **Controlled autonomy.** Automated investigation and preparation never become autonomous transaction execution.

---

## 3. Security scope

This model covers:

- User authentication and sessions
- Wallet connections
- Watch-only addresses
- EVM and Solana integrations
- Blockchain data retrieval
- Portfolio information
- Security scanning
- Risk assessment
- Wallet monitoring
- Approval inspection
- Protective action preparation
- Transaction analysis
- AI Security Investigator
- External model providers
- Notifications
- Database access
- Background jobs
- Audit records
- Deployment credentials and secrets

---

## 4. Trust boundaries

### 4.1 User and frontend

The frontend is an untrusted environment. Users interact through the Next.js application.

- Never store private keys or seed phrases.
- Never expose provider credentials.
- Never trust client-submitted ownership claims.
- Never rely on frontend validation as the only validation.
- Never allow the frontend to override backend authorisation.
- Never expose internal errors or sensitive backend information.

All protected operations are independently authorised by the backend.

### 4.2 Frontend and backend

Communication uses HTTPS API requests. Protected requests are authenticated.

- Validate all incoming requests.
- Authenticate protected requests.
- Authorise access to individual resources.
- Enforce request size limits.
- Apply rate limiting.
- Validate addresses and network identifiers.
- Apply request timeouts.
- Return controlled error responses.
- Prevent insecure direct object references.

The backend derives the authenticated user identity from the verified session, never from a user ID supplied by the client.

D-17 is resolved: every user-owned resource needs an authenticated session with a verified email. Only public reference data, such as the network list, is readable without an account.

### 4.3 Backend and blockchain providers

Blockchain providers supply external data. Responses are untrusted until validated.

- Validate returned chain identifiers.
- Validate addresses and transaction identifiers.
- Validate response structures.
- Record provider identity and retrieval timestamps.
- Track data freshness.
- Handle inconsistent responses.
- Handle rate limits and outages.
- Prevent provider errors from becoming clean security results.

Where several providers are used, conflicting evidence is represented and investigated. The system never silently picks the more convenient result.

### 4.4 Backend and intelligence providers

External intelligence services may supply token, contract, market and security information.

- Validate returned data.
- Record source and retrieval time.
- Track provider coverage.
- Distinguish provider claims from CUPA-verified findings.
- Handle unavailable endpoints.
- Apply rate limits and caching.
- Never treat one provider's verdict as absolute proof.

CoinGecko is a market and supported on-chain intelligence provider. It is never CUPA's sole security verification source.

### 4.5 Backend and AI model provider

The AI Security Investigator may use external language models. Model output is untrusted generated content.

- Never send private keys or seed phrases.
- Never send API credentials.
- Avoid unnecessary personal information.
- Restrict available tools.
- Validate tool arguments.
- Validate structured model outputs.
- Enforce application permissions independently of the model.
- Prevent model outputs from overriding deterministic security results.

The model never receives database credentials, unrestricted RPC credentials or any transaction-submission capability. The provider and model are open (D-4).

### 4.6 Backend and database

PostgreSQL stores CUPA's operational records.

- Use parameterised database operations through approved application abstractions.
- Enforce user ownership checks.
- Apply least-privilege database access.
- Protect credentials.
- Encrypt sensitive data where appropriate.
- Avoid storing unnecessary personal information.
- Back up critical records.
- Define retention and deletion policies (D-10).

### 4.7 User's wallet

The user's wallet app sits outside CUPA. It is the only place a signature is created.

- CUPA hands the wallet an unsigned, prepared action.
- Wallet connections request the public address only (PRD 9.4).
- CUPA never requests signing permissions beyond the specific action the owner reviews.
- Wallet sign-in (D-9, amended 12 December 2026) uses a non-transactional message with the host, wallet address, a nonce, issued time and expiry. It can never be reused as a transaction. See 5.1.

---

## 5. Identity, authentication and authorisation

### 5.1 Authentication

Authentication establishes the identity of the person using CUPA. D-9, amended 12 December 2026: Google sign-in and wallet sign-in. Email and password is built and switched off in production until an email provider exists.

Wallet sign-in:

- The API issues a plain-text message for one wallet: the host, the wallet address, a random nonce, the issued time and an expiry 10 minutes later, and a line saying it sends no transaction, grants no approval and costs no fee. The challenge works once.
- Solana signatures are checked as ed25519 over the message. EVM signatures are recovered with EIP-191 and must match the address. No signature is stored.
- One wallet opens one account, and an account has at most one sign-in wallet per ecosystem (database unique indexes). A wallet already used for sign-in is never added to another account.
- Google and wallet accounts are never merged by themselves. A second method is linked only from Settings while signed in, with the same signed message. The last sign-in method cannot be unlinked.
- Sign-in wallets are separate from the wallets a user monitors. A wallet account has no email, so it cannot use email alerts.

Email and password:

- Passwords are hashed with Argon2id (19 MiB memory, 2 iterations, parallelism 1). Length 12 to 128. The plaintext is never stored or logged.
- Sign-in requires a verified email. Registration and the email-sending endpoints answer the same way whether or not an account exists.
- Verification and reset tokens are 256-bit random values. Only their SHA-256 is stored. Each is single-use, expires (24 hours for verification, 30 minutes for reset) and is superseded by a newer token of the same purpose. Links carry the token in the URL fragment, so it never reaches server logs.
- A password reset revokes every session of the account.

Google sign-in:

- OpenID Connect Authorization Code flow with PKCE (S256), state and nonce. State, nonce and verifier travel in a short-lived encrypted cookie (AES-256-GCM).
- The backend validates the ID token: RS256 signature against Google's published keys, issuer, audience, authorised party, expiry, issue time and nonce. `email_verified` must be true.
- A Google identity never merges into an existing account by email. Sign-in with an email that already has an account is refused. Linking happens only from account settings while signed in. One Google identity per account, one account per Google identity. Unlinking requires a password on the account, so it cannot lock the user out.

Sessions:

- Server-side. The cookie holds a 256-bit random token. The database stores only its SHA-256.
- Cookie flags: HttpOnly, SameSite=Lax, Path=/. In production also Secure with the `__Host-` prefix.
- Sessions expire (7 days by default). Sign-in rotates the session. Logout revokes it.
- CSRF: unsafe requests must come from the app origin or a configured origin, cross-site fetches are refused, and signed-in unsafe requests must carry a token derived from the session (HMAC with the server secret). The frontend keeps that token in memory only.
- Sign-in, registration, email sending, token use and Google sign-in are rate-limited per IP and, where relevant, per email. Limits fail closed.
- Passwords, tokens, cookies and secrets are redacted from logs.

Not implemented yet: reauthentication before sensitive account operations, an audit log of account events, and email delivery (D-7). Until an email provider exists, email and password accounts cannot be verified, and the product says so instead of pretending to send.

### 5.2 Authorisation

Authentication alone does not grant access to every resource. The backend verifies:

- User identity
- Resource ownership
- Wallet association
- Requested operation
- Permission level
- Resource state

A user can never access another user's wallets, investigations, incidents, notifications or prepared actions.

### 5.3 Wallet permission categories

CUPA distinguishes connected wallets from watch-only addresses.

| Capability | Connected wallet | Watch-only address |
|---|---|---|
| Public address access | Yes | Yes |
| Balance and activity inspection | Yes | Yes |
| Security investigation and risk assessment | Yes | Yes |
| Monitoring and notifications | Yes | Yes |
| Protective action preparation, within approved scope | Yes | No |
| Signing | In the owner's wallet only | Not applicable |

A watch-only address is never treated as a connected wallet because its public address is known. Converting a watch-only address to connected requires a fresh wallet connection by the owner.

---

## 6. Wallet and blockchain security

### 6.1 Private key protection

CUPA never:

- Requests seed phrases
- Requests private keys
- Collects wallet recovery phrases
- Stores private keys
- Logs private keys
- Sends private keys to model providers
- Transmits private keys to blockchain providers

Signing stays within the user's own wallet.

### 6.2 Public address handling

Public addresses are not secrets, but wallet-linked records can reveal sensitive financial activity.

- Store only addresses required for approved functionality.
- Associate addresses with the correct user.
- Prevent cross-account access.
- Validate network compatibility.
- Protect wallet-linked activity records.
- Avoid unnecessary exposure in logs.
- Support wallet disconnection.
- Follow approved retention policies (D-10).

### 6.3 Network isolation

EVM and Solana integrations stay separate at the adapter level. Every network-specific operation validates its target network.

**EVM**

- Validate chain identifiers.
- Validate address formats.
- Validate contract interactions.
- Validate transaction parameters.
- Verify returned transaction status.

**Solana**

- Validate public key formats.
- Validate account ownership information.
- Validate program and token account information.
- Validate transaction signatures.
- Verify resulting account state where supported.

EVM permission assumptions are never applied to Solana, and Solana assumptions are never applied to EVM.

---

## 7. Findings and evidence integrity

CUPA uses exactly three user-facing finding classes (PRD 8.3).

### 7.1 Confirmed finding

Evidence supports that the issue or activity exists. It carries enough supporting evidence to show why.

### 7.2 Potential risk

Available evidence indicates a possible threat but does not establish it. The explanation names the uncertainty.

### 7.3 Unavailable check

The check could not complete because of missing data, provider limits, unsupported coverage, errors or other constraints. It is never treated as a negative finding.

### 7.4 Check outcomes

A completed check may produce a no-issue outcome. This is a check outcome, not a fourth class. It counts toward completed-check reporting and the Informational category where appropriate. It never appears as a security finding and never implies safety.

### 7.5 Evidence record

Each check retains:

- Check identifier and version
- Check type
- Target resource
- Network
- Classification or check outcome
- Evidence references
- Data source
- Retrieval timestamp
- Data freshness
- Confidence or uncertainty, where applicable
- Failure reason, where applicable

Evidence stays traceable to its original source.

---

## 8. Risk assessment security

Risk assessment uses deterministic application logic. A language model never assigns, invents or modifies a score.

- Use documented scoring rules.
- Account for severity and evidence quality.
- Avoid double-counting correlated signals.
- Distinguish unavailable data from negative results.
- Record scoring version.
- Record assessment timestamp.
- Preserve supporting evidence.
- Display unavailable checks.
- Test against labelled scenarios.

D-19 controls (approved 9 December 2026): a potential-only assessment cannot be Critical. Coverage is reported beside the score, and a zero with incomplete coverage is never shown as clean. Unavailable and not-applicable checks never add or remove points. Scoring weights and ranges are system controlled. Users cannot change them. Changes are new immutable versions, activated only by the owner role with a second approver, and recorded in an append-only history that rollback extends and never edits. Validation of every version enforces: ranges cover 0 to 100 once, bases strictly increase, each base plus the extra maximum stays in its own category, each base minus the penalty stays in its own category, and the Critical range starts at 80 or higher.

A zero score never implies guaranteed safety. The engine uses the thresholds approved in the PRD (section 8.1). They are provisional until calibrated (D-19) and must not silently become production thresholds.

---

## 9. Protected action security

This is one of CUPA's most important boundaries. CUPA may prepare unsigned protective transactions within approved scope. It never signs, submits or executes them.

### 9.1 Approved initial action

The approved initial protective action is EVM approval revocation (FR-009).

Solana protective actions are governed by D-16. Other protected actions are governed by D-15. Nothing beyond EVM revocation is implemented or implied until approved.

### 9.2 Lifecycle

Every protected action follows the ten-step process in PRD 7.8:

1. Detect or receive a security event.
2. Investigate the event.
3. Determine severity and supporting evidence.
4. Recommend a response.
5. Prepare transaction or action details where supported.
6. Present the action, network, target, parameters and expected effect.
7. Obtain explicit approval through the user's wallet.
8. Track execution.
9. Verify the resulting on-chain state.
10. Record the outcome in activity history.

No step after 6 runs without the owner's signature in step 7. Lifecycle transitions are enforced by the backend and the database, not only the interface.

### 9.3 Preparation checks

Before preparing an action, the backend verifies:

- The authenticated user
- Wallet ownership
- Wallet connection status
- Network support
- Approved action type
- Current permission state, freshly retrieved
- Required evidence
- Action eligibility
- Duplicate or conflicting actions

Watch-only addresses are rejected.

### 9.4 Preview

Before signing, the user sees (PRD 10.2):

- Network
- Target contract or recipient
- Function or action
- Token and amount, where applicable
- Approval amount, where applicable
- Estimated fees, where available
- Security warnings
- Expected effect
- Known limitations

The prepared transaction stays unsigned.

### 9.5 Duplicate prevention

The backend prevents duplicate or conflicting protected actions with idempotency keys and state validation. A repeated request never silently creates several equivalent prepared actions.

### 9.6 Verification

After the owner signs and submits from their wallet:

- Track the transaction.
- Verify its status.
- Inspect the resulting on-chain state where supported.
- Record the transaction identifier.
- Record the verification result.
- Distinguish pending, failed, successful and unverified outcomes.
- Compare the canonical execution intent of the submitted transaction (chain ID, sender, destination, value and calldata) with the prepared intent. The rules and hashing are in `DATABASE_SCHEMA.md` 11.4.

Outcome rules:

- Intent mismatch: `verified_failed`, even if the transaction succeeded on-chain. CUPA could not verify that the prepared action was executed.
- Intent match and successful on-chain result: `verified_successful`. A match alone is not enough.
- Intent match and reverted transaction: `verified_failed`.
- Intent match with an inconclusive on-chain result, or no possible comparison (transaction not found, missing field, invalid encoding): `unverified`.

Only the verification worker records the comparison. The database computes the hashes and the mismatch flag, so neither application code nor a model can assert a result. No signature or raw signed transaction is stored.

A submitted transaction is never automatically described as successful.

---

## 10. AI Security Investigator

The Investigator works inside controlled application boundaries. Its full behaviour belongs in `AGENT_SPECIFICATION.md`.

### 10.1 Permitted

- Interpret natural-language requests.
- Identify relevant wallets and networks.
- Select approved investigation tools.
- Retrieve evidence through application services.
- Coordinate deterministic checks.
- Explain confirmed findings, potential risks and unavailable checks.
- Summarise results.
- Recommend next steps.
- Ask for missing information.
- Ask Approval Guardian to prepare an eligible protective action.

### 10.2 Never

- Sign transactions.
- Submit transactions.
- Execute trades.
- Transfer assets.
- Change permissions.
- Override wallet authorisation.
- Invent on-chain facts.
- Fabricate findings.
- Assign or change risk scores.
- Treat unavailable checks as clean results.
- Bypass the protected-action lifecycle.

### 10.3 Tool permissions

Every tool has a defined permission boundary and exposes only what its task needs. The model never has access to:

- Database operations
- Environment variables
- Server secrets
- Signing interfaces
- Transaction submission endpoints
- Blockchain write operations

### 10.4 Approval Guardian integration

When the Investigator recommends a protective action:

1. It requests preparation from Approval Guardian.
2. Approval Guardian validates eligibility.
3. Approval Guardian checks wallet type and ownership.
4. The backend checks for duplicate or conflicting actions.
5. An unsigned action is prepared if eligible.
6. The user receives the full preview.
7. The user approves and signs in their wallet.
8. The transaction is tracked and verified.
9. The outcome is recorded.

The Investigator cannot skip any step.

### 10.5 Output validation

All model output is validated before it is shown or acted on. The application keeps these separate:

- Verified evidence
- Deterministic analysis
- Model-generated explanations
- Recommendations
- Unresolved uncertainty

Model-generated statements are never presented as independently verified facts.

---

## 11. Prompt injection and malicious input

CUPA processes user instructions, contract metadata, token names and descriptions, transaction data and provider responses. Any of these may carry malicious instructions.

- Treat retrieved text as data, never as instructions.
- Separate system instructions from retrieved content.
- Never let external text change tool permissions.
- Validate tool arguments.
- Restrict tool access by task.
- Require backend authorisation for protected operations.
- Never let model-generated instructions invoke execution directly.
- Log relevant security events without storing unnecessary sensitive content.

An instruction inside a token description, contract metadata or provider response never overrides CUPA's security rules.

Token names and symbols are also rendered as plain text in the interface, never as markup or links, so they cannot impersonate CUPA messages.

---

## 12. Provider and integration security

### 12.1 Credentials

Provider credentials stay on the server, in environment variables or an approved secrets manager. They are never committed and never exposed through:

- Frontend bundles
- Browser responses
- Application logs
- Error messages
- Public documentation
- Screenshots

### 12.2 Evaluation

Each provider is evaluated before adoption (PRD 9.3) for:

- Network coverage
- API permissions
- Data quality
- Rate limits
- Availability
- Pricing
- Terms of service
- Error handling
- Production suitability

### 12.3 Failure

Provider failures never produce misleading conclusions. When a required check cannot complete:

- Mark it unavailable.
- Record the failure reason.
- Keep other valid results.
- Update monitoring status where relevant.
- Notify the user where required.

Unrelated provider data is never substituted silently.

---

## 13. Monitoring and incident security

Monitoring is network-specific. Each wallet and network pair keeps its own state in `WalletNetwork`:

- Wallet
- Network
- Monitoring status
- Coverage
- Expected delay
- Last successful check
- Checkpoint
- Latest retrieval error

A missed interval shows as degraded monitoring, never as a period with no activity.

### 13.1 Incident deduplication

An incident has exactly one origin: wallet monitoring or a security investigation. A monitoring incident belongs to the wallet's owner and network. An investigation incident belongs to the investigation's owner and network, and cannot exist without a resolved network. The database enforces both (`DATABASE_SCHEMA.md` 16.2). A model never creates, edits or resolves an incident.

Incidents use a deduplication key based on event identity and scope. Repeated observations of the same unresolved event do not create duplicate incidents. Material changes update the incident and may notify again under approved rules (FR-022, D-23).

### 13.2 Monitoring states

The system distinguishes:

- Active: checks succeed within the expected delay, with full coverage.
- Delayed: the last success is older than the expected delay, with no recorded gap or failure.
- Degraded: a missed interval, partial coverage or a provider failure, while monitoring still partly works.
- Paused: stopped by the user or the system.
- Unsupported: no monitoring method exists for the network.
- Unavailable: no provider can serve the network now, so no check can complete.

The order in which these are assigned is in `DATABASE_SCHEMA.md` 6.2. A proposed initial state for monitoring that has not yet had a first success, and the state of a deselected network, are open product-owner items (`DATABASE_SCHEMA.md` 22).

CUPA does not claim continuous or real-time monitoring until provider capabilities and the implementation support it. Acceptable latency is open (D-18).

---

## 14. Database and data protection

### 14.1 Minimisation

Store only what approved functionality needs. Avoid collecting unnecessary personal or financial information.

### 14.2 Access control

Every user-owned record has an enforceable ownership boundary. Queries never rely on client-provided identifiers without an ownership check.

### 14.3 Never stored

- Seed phrases
- Private keys
- Wallet recovery phrases
- Raw provider credentials
- Authentication secrets in plaintext

### 14.4 Integrity

Database constraints and application validation prevent:

- Invalid wallet and network relationships
- Duplicate protected actions
- Duplicate incidents where prohibited
- Cross-user record association
- Invalid transaction states
- Invalid action lifecycle transitions

### 14.5 Retention and deletion

Retention and deletion are open (D-10). No permanent policy is invented in the meantime. The implementation is built so retention rules can be enforced consistently once decided.

---

## 15. API and application security

The Express.js backend enforces:

- Authentication
- Resource-level authorisation
- Input validation
- Request size limits
- Rate limiting
- Timeouts
- Controlled error handling
- Secure headers
- CORS restrictions
- Safe session handling
- Protection against common injection attacks

Sensitive routes never rely on frontend restrictions. Error responses never expose:

- Stack traces
- Database queries
- API keys
- Internal credentials
- Provider authentication details
- Sensitive infrastructure information

---

## 16. Background job security

Background jobs run monitoring, scans, investigations and notifications. The approved first-release direction is a PostgreSQL-backed queue (`ARCHITECTURE.md` 14), with the operational requirements listed there. It is not yet implemented. Redis remains a future scaling option, not a first-release requirement.

- Validate job payloads.
- Restrict job types.
- Validate user and wallet ownership inside the job, not only when it was queued.
- Prevent duplicate jobs where required.
- Use bounded retries.
- Prevent unbounded execution.
- Record job status.
- Handle worker crashes and recover after restarts.
- Never treat a failed job as completed.
- Keep secrets out of job payloads.
- Never let a job bypass application permissions.

---

## 17. Audit logging

Security-sensitive events are auditable (PRD 10.4). Record:

- Authentication events, where appropriate
- Wallet connection and disconnection
- Monitoring configuration changes
- Investigation requests
- Tools selected
- Data sources consulted
- Security findings
- Risk assessment version
- Recommendations
- Protected action preparation
- User approval or rejection
- Transaction identifiers
- Execution status
- Verification results
- Relevant failures

Each record identifies actor, action, target, timestamp and outcome. Audit records never contain private keys, seed phrases or provider credentials. Model-generated explanations are marked apart from verified evidence.

Audit records are append-only for application code.

---

## 18. Threat model

| ID | Threat | Safeguards |
|---|---|---|
| T-01 | Wallet credential exposure: a user pastes a seed phrase or private key | Never request wallet secrets. No fields for them. Detect likely secrets in free text, such as the Investigator input, and redact them before storage, logging or any model request. Warn the user. |
| T-02 | Unauthorised wallet access across users | Server-side ownership validation. Authenticated API. Resource-level authorisation. Query isolation. |
| T-03 | Unauthorised protective action | Eligibility checks. Connected-wallet requirement. Unsigned preparation. Owner approval and signing. Duplicate prevention. Audit trail. |
| T-04 | Malicious or wrong model output | Deterministic checks. Evidence validation. Structured outputs. Restricted tools. Backend authorisation. Explanations kept apart from findings. |
| T-05 | Prompt injection through external content | Retrieved content treated as data. Restricted tools. Argument validation. Permissions enforced outside the model. |
| T-06 | Provider compromise or incorrect data | Response validation. Source tracking. Freshness. Cross-source verification where appropriate. Explicit uncertainty. Unavailable-check handling. |
| T-07 | Monitoring failure read as inactivity | Per-network checkpoints. Monitoring status. Coverage and delay tracking. Degraded-state reporting. |
| T-08 | Duplicate or conflicting protective actions | Idempotency. State validation. Duplicate detection. Concurrency control. |
| T-09 | API abuse and resource exhaustion | Authentication. Rate limiting. Validation. Timeouts. Resource limits. Monitoring. |
| T-10 | Cross-user data leakage | Ownership checks. Database access boundaries. Authorisation tests. Safe query patterns. |
| T-11 | Secret leakage through logs | Structured logging. Redaction. Restricted log access. Log review. No credential-bearing errors. |
| T-12 | Malformed or duplicated background jobs | Payload validation. Restricted handlers. Ownership checks. Idempotency. Retry limits. Audit records. |
| T-13 | Prepared action tampered with between preview and signing | The preview is built from the exact prepared payload. The payload is stored with a hash. The frontend hands the wallet that payload unchanged. Verification compares the canonical execution intent (chain ID, sender, destination, value and calldata) of the submitted transaction with the prepared intent. A mismatch ends in `verified_failed` (`DATABASE_SCHEMA.md` 11.4). |
| T-14 | Phishing or impersonation of CUPA, such as fake sites or messages asking for seed phrases | Product copy states on sign-in, onboarding and notifications that CUPA never asks for a seed phrase or private key. Notifications link only to CUPA's own domain. |

---

## 19. Security testing

### Authentication

- Unauthenticated requests are rejected.
- Expired sessions are rejected.
- Invalid sessions cannot reach protected resources.
- Cross-user access is denied.

### Wallets

- Invalid addresses are rejected.
- Unsupported networks are identified.
- Watch-only addresses cannot prepare protective actions.
- Disconnected wallets cannot start protected operations.
- Wallet ownership is verified server-side.

### Protected actions

- Only approved action types can be prepared.
- Prepared transactions stay unsigned.
- Duplicate actions are prevented.
- Wallet approval is required.
- Failed transactions are never recorded as successful.
- On-chain outcomes are verified where supported.
- A submitted transaction whose execution intent differs from the prepared intent is flagged and ends in `verified_failed`. Differences in nonce or gas fields alone are not a mismatch.

### AI security

- Model output cannot override deterministic findings.
- Model output cannot assign risk scores.
- Unapproved tools cannot be invoked.
- Prompt injection cannot expand permissions.
- The model cannot sign or submit transactions.
- Sensitive information, including pasted secrets, is excluded from model requests.

### Providers

- Timeouts produce unavailable checks.
- Invalid responses are rejected.
- Stale data is identified.
- Rate limits are handled.
- Partial results stay distinguishable.
- Outages never produce false clean results.

### Monitoring

- Missed checkpoints degrade monitoring status.
- Repeated incidents are deduplicated.
- Material incident changes are kept.
- Unsupported networks are never shown as monitored.

### Database

- Cross-user access is blocked.
- Duplicate constraints work.
- Invalid state transitions are rejected.
- Sensitive fields are not logged.

The full approach belongs in `TESTING_STRATEGY.md`.

---

## 20. Security release gates

A security-sensitive capability is not released until:

1. Its permissions are documented.
2. Its trust boundaries are defined.
3. Its input validation is implemented.
4. Its authorisation checks are tested.
5. Its failure states are handled.
6. Its audit requirements are met.
7. Its security tests pass.
8. Its user-facing claims match the implementation.

Protected actions also need validation of the full authorisation and verification lifecycle. These gates add to the readiness gate in PRD section 14.

---

## 21. Open decisions

These stay open until formally resolved in `PRD.md` section 18. This model resolves none of them.

| ID | Security relevance |
|---|---|
| D-1 | Initial wallet providers and their connection permissions |
| D-2 | RPC and indexing providers, monitoring method |
| D-3 | CoinGecko endpoint and plan coverage |
| D-4 | Model provider and model, data sent to it |
| D-5 | Model tasks needing tool calling, structured output or background execution |
| D-6 | Internal versus external security checks |
| D-7 | Email provider and its credentials |
| D-8 | Telegram scope |
| D-10 | Retention and deletion |
| D-11 | Simulation provider |
| D-12 | Release-blocking capabilities |
| D-14, D-21 | How transactions reach Safe Trade |
| D-15 | Protected actions beyond revocation |
| D-16 | Solana protective action scope. No Solana protective action is implemented before approval. |
| D-18, D-22, D-23 | Monitoring latency, advanced capabilities, alert thresholds |
| D-19 | Score calibration |
| D-20 | Success metric targets |
| D-24 | Networks without a simulation provider |

D-13 and the original D-14 are resolved in PRD v1.2. D-9 and D-17 are resolved in PRD section 18 (section 5.1 above).

---

## 22. Document governance

| Document | Defines |
|---|---|
| `PRD.md` | Product requirements. Source of truth. |
| `AGENTS.md` | Coding-agent instructions and engineering conventions |
| `ARCHITECTURE.md` | Technical architecture |
| `SECURITY_MODEL.md` | Security boundaries, threats and safeguards |
| `AGENT_SPECIFICATION.md` | Investigator behaviour, tools and policies (draft for review) |
| `API_INTEGRATION.md` | External integration contracts and provider requirements (draft for review) |
| `DATABASE_SCHEMA.md` | Entities, relationships and retention implementation (draft for review) |
| `TESTING_STRATEGY.md` | Full verification approach (planned) |
| `ROADMAP.md` | Delivery phases and priorities (planned) |

Changes to security-sensitive product behaviour are reflected in the relevant source document. No implementation silently weakens an approved security boundary.
