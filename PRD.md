# CUPA

## Product Requirements Document

| | |
|---|---|
| Version | 1.2.2 |
| Status | Draft for review |
| Last updated | 6 December 2026 |
| Source | CUPA PRD draft v1.0, consolidated as v1.1 (5 December 2026) |

---

## 1. Product Definition

CUPA is an **Autonomous Security & Intelligence Agent**. It helps users protect digital assets through continuous monitoring, threat detection, risk investigation, and controlled security operations.

CUPA analyses wallet activity, investigates suspicious tokens, evaluates smart contract risks, identifies dangerous permissions, and assesses transaction and trade risk. Users interact with CUPA through natural language to investigate security concerns, monitor portfolios, understand risks, and initiate authorised protective actions.

CUPA combines blockchain intelligence, market data, deterministic security analysis, and language-model reasoning. Deterministic checks produce the security evidence. Language-model reasoning orchestrates tools and explains results. Reasoning never replaces the checks.

### 1.1 Meaning of "autonomous"

Autonomy in CUPA covers investigation, continuous monitoring, classification, alerting, reporting, transaction and trade risk analysis, and the preparation of protective actions. Autonomy does not cover signing or executing anything. CUPA never signs or executes a transaction or trade. The wallet owner approves and signs every protected action in their own wallet (see section 7.8 and section 10).

### 1.2 Vision

Make advanced digital asset security accessible through a system that understands threats, investigates risks, and helps users make safer decisions.

### 1.3 Mission

Give individuals a reliable security system that continuously evaluates wallet exposure, identifies suspicious activity, and supports informed security decisions.

### 1.4 Product principles

1. Security findings are evidence-based and explainable.
2. Users retain control over transactions and wallet permissions.
3. Language-model reasoning does not replace deterministic security checks.
4. Missing or unavailable data is never presented as proof of safety.
5. Every action has a clear status and an auditable outcome.
6. The product communicates uncertainty honestly.
7. CUPA never collects or exposes private keys or seed phrases.
8. The product never shows data it cannot back. Unfinished capabilities are removed or marked as unavailable, never simulated.

---

## 2. Terminology

These terms are used consistently throughout this document and must be used consistently in the product.

| Term | Meaning |
|---|---|
| Confirmed finding | A condition verified by a completed check, with evidence, source, and timestamp. |
| Potential risk | A condition suggested by indirect, partial, or heuristic evidence that has not been confirmed. |
| Unavailable check | A check that could not be completed or is not supported for this asset or network. It is neither a finding nor evidence of safety. |
| Deterministic check | A rule-based check that returns the same result for the same input data. |
| Language-model reasoning | Interpretation, orchestration, and explanation performed by a language model. It is the only place AI terminology applies. |
| Protected action | Any action that changes user assets or permissions (see section 7.8). CUPA may analyse or prepare a protected action. Only the wallet owner signs it. |
| Basic monitoring | The monitoring baseline defined in section 7.6, included in the initial release. |
| Pre-signing risk report | The report CUPA presents before the wallet owner signs a transaction or trade (see section 7.5). |
| Investigation | A recorded run of checks against a wallet, token, contract, or transaction. |
| Incident | A security event raised by monitoring or by an investigation, with severity and evidence. |

---

## 3. Problem Statement

Digital asset users interact with wallets, tokens, decentralised applications, and smart contracts across several networks. The risks are hard to evaluate consistently:

- Malicious or impersonated tokens.
- Unsafe smart contracts.
- Hidden token restrictions.
- Unlimited or outdated approvals.
- Wallet-draining permissions.
- Suspicious transactions.
- Low-liquidity assets.
- Unsafe trade parameters.
- Fragmented security information.
- Delayed awareness of suspicious wallet activity.

Users need one system that investigates these risks, explains the evidence, monitors relevant activity, and helps them take controlled protective action.

---

## 4. Target Users

**Primary users**

- Individual digital asset holders.
- Active token traders.
- DeFi users.
- Users managing multiple wallets.
- Users who interact with unfamiliar tokens and contracts.
- Users who need ongoing visibility into wallet security.

**Secondary users**

- Web3 developers.
- Security-conscious communities.
- Advanced users managing several blockchain accounts.

**User needs**

- Understand wallet security.
- Investigate tokens and contracts.
- Identify risky permissions.
- Assess transactions before signing.
- Monitor wallet activity and receive relevant alerts.
- Ask security questions in natural language.
- Review evidence.
- Approve or reject protective actions.

---

## 5. Goals and Non-Goals

### 5.1 Goals

1. Support wallet intelligence across selected EVM networks and Solana.
2. Provide wallet and portfolio visibility.
3. Assess token and contract risks.
4. Identify risky approvals and permissions.
5. Evaluate transaction risks before execution.
6. Monitor supported wallet activity.
7. Provide a natural-language security investigator.
8. Prepare protective actions for explicit user approval.
9. Notify users about relevant security events.
10. Maintain an auditable record of investigations and actions.

### 5.2 Non-goals for the initial release

- Custody user assets.
- Request or store seed phrases or private keys.
- Sign any transaction. Signing always happens in the wallet owner's own wallet, after explicit approval.
- Guarantee that a token, contract, or transaction is safe.
- Replace professional smart contract audits.
- Support every blockchain from the first release.
- Execute or submit trades or transactions on the user's behalf.
- Treat market data as a substitute for security verification.
- Provide advanced monitoring capabilities beyond the basic baseline in section 7.6, unless a later decision makes them essential.

---

## 6. Supported Networks

**Initial EVM networks**

- Ethereum
- Base
- BNB Smart Chain
- Arbitrum
- Polygon
- Monad (chain 143, added 19 December 2026 at the owner's request; coverage in API_INTEGRATION.md 7.4)

**Initial Solana network**

- Solana Mainnet

EVM and Solana are the only ecosystems in scope for the initial release.

For each network, the following must be defined and documented before the network is offered to users:

- Chain identifier.
- Native currency.
- RPC or data-provider configuration.
- Token and contract data availability.
- Wallet activity retrieval method.
- Transaction simulation availability.
- Approval or delegate inspection method.
- Supported security checks.
- Known coverage limitations.

A network must not be marked as fully supported until its core read and security capabilities have been tested. Coverage differences between networks must be visible to the user.

---

## 7. Core Product Modules

CUPA has nine modules. Section 12 maps each module to its functional requirements.

### 7.1 Wallet Intelligence

**Purpose:** Give users a clear view of wallet assets, activity, and security exposure.

**Requirements**

- Connect supported wallets through established wallet connection standards.
- Allow users to add public wallet addresses for watch-only use.
- Support multiple wallets and supported networks.
- Retrieve token and native asset balances.
- Display portfolio valuation where reliable pricing data is available.
- Show relevant transaction history.
- Identify asset concentration and notable portfolio changes.
- Link wallet findings to relevant security investigations.
- Make connected and watch-only addresses available to Wallet Guardian for basic monitoring (section 7.6).
- Distinguish unavailable data from zero balances or confirmed absence of activity.

Watch-only addresses support reading, investigation, and monitoring. Protective actions require a connected wallet that the owner controls.

### 7.2 Portfolio Intelligence

**Purpose:** Help users understand the composition and changes in their holdings.

**Requirements**

- Display total portfolio value where pricing coverage permits.
- Group assets by wallet and network.
- Show token balances and available market values.
- Display allocation and concentration.
- Highlight significant balance changes.
- Balance history comes from daily snapshots. A wallet with more holdings than one read covers gets a PARTIAL snapshot of its top 500 token holdings by USD value, with the discovered and captured counts recorded. A partial snapshot never feeds a portfolio total or portfolio percentage. An asset missing from a partial snapshot is "not captured", never removed, and an asset first seen after a partial snapshot is not called new. Coverage and timestamps are shown in the interface.
- Identify assets with missing, stale, or unreliable pricing.
- Link portfolio assets to token investigations.

Portfolio valuation is informational. It must not be presented as a security verdict.

### 7.3 Token and Contract Intelligence

**Purpose:** Investigate token and contract characteristics before users interact with them.

**Requirements**

- Accept a token or contract address and a network.
- Validate address format and network compatibility.
- Retrieve available token metadata.
- Retrieve market and liquidity information where supported.
- Evaluate trading activity and liquidity conditions.
- Inspect holder concentration when reliable data is available.
- Identify verified or unverified source status where supported.
- Inspect ownership and privileged roles where supported.
- Detect minting, pausing, blacklist, transfer restriction, or upgradeability capabilities where technically applicable.
- Identify proxy contracts and implementation details where supported.
- For Solana assets, inspect mint authority, freeze authority, delegates, token program, and relevant token extensions.
- Present evidence, severity, confidence, data source, and timestamp for each finding.
- Classify every result as a confirmed finding, a potential risk, or an unavailable check.

### 7.4 Approval Guardian

**Purpose:** Help users identify and manage risky wallet permissions.

**EVM requirements**

- Retrieve token allowances for supported assets and spenders.
- Identify unlimited or unusually large allowances.
- Identify approvals associated with flagged contracts where evidence exists.
- Explain the asset, spender, allowance, and potential exposure.
- Prepare approval revocation transactions.
- Require wallet-owner approval and signing.
- Verify the resulting on-chain state after execution.

**Solana requirements**

- Inspect relevant token delegates and authorities.
- Identify permissions that may allow another account to move or control tokens.
- Explain the scope of the permission.
- Prepare supported revocation or authority-change instructions.
- Require wallet-owner approval and signing.
- Verify the resulting state.

CUPA must not claim that all permissions have been inspected when network or indexer coverage is incomplete.

### 7.5 Safe Trade Engine

**Purpose:** Help users assess transaction and trade risks before they sign. Transaction and trade risk analysis is part of the initial release.

**Requirements**

- Inspect transaction details, including network, target, function or instruction, token and amount, and approval amount.
- Inspect the token and relevant contracts involved.
- Assess contract interactions and identify potential threats.
- Evaluate available liquidity and trading activity.
- Estimate price impact where supported.
- Evaluate slippage settings.
- Identify suspicious or restrictive token behaviour where detectable.
- Simulate the transaction where a supported provider makes it possible. Where simulation is not available for the network or transaction, report it as an unavailable check.
- Present a pre-signing risk report before the user signs.
- Explain important warnings in plain language.
- Classify every item in the report as a confirmed finding, a potential risk, or an unavailable check.
- Require the user's explicit approval and signing in the connected wallet.
- Track and verify transactions that the wallet owner submits. Verification compares the submitted transaction's execution intent (chain ID, sender, destination, value and calldata) with the prepared action. A difference is a failed verification, even if the transaction succeeded on-chain.

**Authorisation boundary.** CUPA never independently signs, submits, or executes a trade or transaction. The wallet owner retains control over approval and signing. A completed risk report is not an approval and does not authorise anything.

CUPA must not describe a trade or transaction as safe or guaranteed. It reports the checks performed, the findings, and the remaining uncertainty. A simulation result is evidence of simulated behaviour only. It does not guarantee the outcome of the real transaction.

How a transaction or trade reaches CUPA for analysis is not yet decided (D-14, D-21).

### 7.6 Wallet Guardian

**Purpose:** Continuously monitor connected and watch-only wallet addresses for relevant security events. Basic continuous monitoring is part of the initial release.

**Basic monitoring baseline (initial release)**

For each supported connected or watch-only address, CUPA monitors:

- Balance changes.
- Inbound and outbound transactions.
- Token activity, including receipt of new tokens.
- Interactions with flagged contracts, where evidence is available.
- Approval or permission changes, where supported.
- Other security threats that the deterministic checks can detect on supported networks.

**Requirements**

- Generate incidents with severity, evidence, and detection time.
- Classify each incident detail as a confirmed finding, a potential risk, or an unavailable check.
- Maintain incident history.
- Deliver in-app notifications for incidents (section 7.9).
- Deliver email or Telegram notifications according to alert preferences, where those channels are included (D-8).
- Disclose per-wallet and per-network monitoring status, coverage, and delay.
- Show when monitoring is paused, degraded, or unavailable. A wallet with no alerts and degraded monitoring must not look the same as a wallet with no alerts and healthy monitoring.

Monitoring may use provider subscriptions, indexed data, or scheduled polling. The interface must disclose monitoring coverage and delays.

**Outside the initial release.** Advanced monitoring capabilities are not part of the initial release unless a later decision makes them essential. The initial release does not promise monitoring of conditions outside the baseline above. Which capabilities count as advanced is not yet decided (D-22).

### 7.7 AI Security Investigator

**Purpose:** Let users investigate security questions through natural language. This is the module that uses language-model reasoning.

**Example requests**

- "Check whether this token has suspicious contract permissions."
- "Why is this wallet marked high risk?"
- "Show me approvals that I should review."
- "Investigate this transaction."
- "Explain the risks before I trade this token."
- "Summarise the security events affecting my wallet."

**Requirements**

- Interpret the user's request.
- Identify the relevant network, wallet, token, contract, or transaction.
- Select from approved investigation tools only.
- Retrieve structured data from trusted integrations.
- Coordinate deterministic security checks.
- Interpret findings without inventing evidence.
- Distinguish confirmed findings, potential risks, and unavailable checks.
- Explain reasoning and supporting evidence.
- Ask for missing information when necessary.
- Require explicit wallet-owner approval before protected actions.
- Report action status and verification results.
- Present pre-signing risk reports from the Safe Trade Engine and incident evidence from Wallet Guardian without altering them.
- Maintain relevant conversation context without storing secrets.

The investigator coordinates tools and explains results. It must not override security rules, assign the final risk score, or bypass wallet authorisation requirements.

### 7.8 Autonomous Response Engine

**Purpose:** Automate investigation and preparation while preserving user control over sensitive actions.

**Permitted automated activities**

- Continuous wallet monitoring (basic baseline, section 7.6).
- Scheduled or event-triggered scans.
- Security investigations.
- Risk classification.
- Alert generation.
- Report generation.
- Recommendations.
- Transaction and trade risk analysis, including simulation where supported.
- Preparation of unsigned protective transactions.

**Protected actions (explicit wallet-owner authorisation required)**

- Revoking approvals.
- Changing token or account permissions.
- Transferring assets.
- Executing trades.
- Interacting with contracts in ways that change state.
- Any other transaction that affects user assets or permissions.

CUPA does not sign or execute any protected action. For each one, CUPA analyses it and, where supported, prepares it. The wallet owner approves and signs it in their own wallet. Whether CUPA prepares any protected action other than approval and permission revocation is not yet decided (D-15).

**Required action flow**

1. Detect or receive a security event.
2. Investigate the event.
3. Determine severity and supporting evidence.
4. Recommend an appropriate response.
5. Prepare transaction or action details where supported.
6. Present the action, network, target, parameters, and expected effect.
7. Obtain explicit approval through the user's wallet.
8. Track execution.
9. Verify the resulting on-chain state.
10. Record the outcome in the activity history.

The system must prevent duplicate or conflicting actions where possible. No step after step 6 may proceed without the approval in step 7, and the signature in step 7 is always the wallet owner's, never CUPA's.

### 7.9 Threat Centre and Notifications

**Purpose:** Give users one place to review security events.

**Requirements**

- Display active and resolved incidents.
- Group incidents by severity and affected wallet. Incidents raised by an investigation that involves no wallet form their own group, labelled with the investigation, network and target.
- Show the event, evidence, detection time, and status.
- Provide recommended next steps.
- Link incidents to relevant investigations.
- Support in-app notifications, including monitoring alerts. In-app notifications are part of the initial release.
- Support email and Telegram notifications where configured.
- Allow users to configure alert preferences.
- Avoid repeated alerts for the same unresolved event unless its status changes materially.

---

## 8. Risk Assessment Framework

### 8.1 Risk score

CUPA uses a security risk score from 0 to 100. A higher score indicates higher assessed risk. The score must be explainable and based on documented signals.

| Category | Score range | Meaning |
|---|---|---|
| Critical | 80 to 100 | Severe indicators requiring immediate attention |
| High | 60 to 79 | Significant risk indicators |
| Medium | 35 to 59 | Relevant concerns requiring review |
| Low | 1 to 34 | Limited risk indicators detected |
| Informational | 0 | No risk indicators identified by completed checks |

These ranges are provisional. They must be calibrated through testing before they are treated as production thresholds.

### 8.2 Scoring requirements

- Use deterministic rules for measurable security signals.
- Document the contribution of each signal.
- Avoid double-counting correlated signals.
- Account for severity, confidence, and evidence quality.
- Distinguish missing data from a negative finding.
- Display completed and unavailable checks.
- Record scoring version and assessment timestamp.
- Test scores against labelled scenarios.
- Do not allow a language model to invent or arbitrarily assign the final score.

Approved 9 December 2026 as D-19 (D23_SCORING_AUDIT.md section K), implementation in progress: report coverage separately from the score, never label a zero as clean when coverage is partial, count each underlying issue once, give one severity per fact whatever the source, include open findings that were not re-checked in a run (until resolved or 30 days after last seen), and keep every v1 weight and range. An assessment with no confirmed finding cannot be Critical (cap at High). Structural unsupported capabilities are not applicable, not unavailable. Scoring stays per network. Version v2-provisional is built beside v1, which stays loadable. D-23 stays alert relevance. The default minimum notification severity for new accounts is Medium.

A score of zero must not imply a guarantee of safety. It means only that completed checks identified no risk indicators. The interface must show the unavailable checks beside it.

### 8.3 Finding classification

Every item shown to a user belongs to exactly one class.

| Class | Requirements to display |
|---|---|
| Confirmed finding | Evidence, severity, confidence, source, timestamp |
| Potential risk | The indirect evidence, the reason it is unconfirmed, source, timestamp |
| Unavailable check | The check name, the reason it is unavailable, and what that means for the assessment |

An unavailable check is never counted as a negative result.

---

## 9. Data Sources and Integrations

All integrations below are planned or potential. None is committed until it passes the evaluation in section 9.3. The product must not claim coverage that has not been validated.

### 9.1 CoinGecko

CoinGecko is a market and blockchain intelligence provider. It is not the sole source for security verification.

**Planned uses**

- Token and asset metadata.
- Market prices and valuation.
- Market capitalisation and trading volume.
- Historical market information.
- Supported on-chain token and market data.
- Supported trade and OHLCV information.
- WebSocket streams where available and permitted by the account plan.

**Integration requirements**

- Use the owner's Analyst plan credentials.
- Keep API keys on the server.
- Store credentials in environment variables or a secrets manager.
- Never expose API keys in frontend code or client responses.
- Implement rate-limit handling, retries, caching, and request logging.
- Validate endpoint availability, network coverage, and plan permissions before implementation.
- Track source and retrieval timestamps.
- Do not use CoinGecko as the sole source for security verification.

Documentation: https://docs.coingecko.com/

### 9.2 Blockchain data providers

RPC and indexing providers supply blockchain state and wallet activity.

- Support network-specific provider configuration.
- Use a provider abstraction so services can be replaced.
- Handle rate limits and provider outages.
- Validate returned chain identifiers and addresses.
- Record data freshness and retrieval errors.
- Support the basic monitoring baseline in section 7.6, using provider subscriptions, indexed data, or scheduled polling. The choice per network is not yet decided (D-2, D-18).

### 9.3 Security data providers

Potential integrations:

- GoPlus, for supported token and contract security signals.
- Slither, for static analysis of supported Solidity source code.
- Tenderly, for supported transaction simulation and debugging. Simulation depends on a supported provider being selected (D-11) and on that provider covering the network.

Each integration must be evaluated for coverage, accuracy, terms, reliability, and cost before adoption. External security signals are evidence inputs, not unquestionable verdicts. A provider outage, an unsupported asset, or an unsupported network produces an unavailable check, never a negative result.

### 9.4 Wallet connectivity

Potential integrations:

- WalletConnect, for supported EVM wallets.
- Solana Wallet Adapter, for supported Solana wallets.

Wallet connections follow least-privilege principles. Public address monitoring must remain possible without requesting transaction permissions.

### 9.5 Notifications

In-app notifications are an internal CUPA service and part of the initial release (section 14). They do not depend on an external provider.

Potential external integrations: an email provider (D-7) and the Telegram Bot API (D-8). Notification credentials remain server-side.

---

## 10. Security, Privacy, and Authorisation

### 10.1 Key principles

- CUPA never requests seed phrases.
- CUPA never requests private keys.
- Secrets do not appear in logs.
- API keys remain server-side.
- User data access follows least privilege.
- Protected actions require explicit user approval.
- Transaction details are displayed before signing.
- All security-sensitive actions are auditable.

### 10.2 Transaction authorisation

CUPA may prepare unsigned transactions. The connected wallet remains responsible for signing.

Before a user signs, CUPA must display:

- Network.
- Target contract or recipient.
- Function or action.
- Token and amount, where applicable.
- Approval amount, where applicable.
- Estimated fees, where available.
- Relevant security warnings.
- Expected effect.
- Known limitations.

### 10.3 Privacy

- Collect only data required for product functionality.
- Explain what wallet data is monitored.
- Allow users to disconnect wallets.
- Provide clear notification preferences.
- Define retention rules for investigation and activity records.
- Protect account and integration credentials.
- Avoid sending secrets or unnecessary personal data to model providers.

### 10.4 Audit trail

Built 9 December 2026: an account audit history the user can read at Settings, Account activity (`GET /v1/account/audit`). It records authentication and session events, wallet connection, disconnection and removal, ownership verification, monitoring changes, protective action preparation and outcomes, notification configuration and the security assessment request. Events are append-only, kept one year and never hold secrets or wallet addresses. Recording is best effort.

Record:

- Investigation requests.
- Data sources consulted.
- Security findings.
- Risk assessment version.
- Recommendations.
- User approval or rejection.
- Transaction identifiers.
- Execution status.
- Verification results.
- Relevant errors.

---

## 11. User Experience and Navigation

### 11.1 Primary navigation

1. Overview
2. Wallets
3. Portfolio
4. Security Scanner
5. Transactions
6. Approvals
7. AI Investigator
8. Threat Centre
9. Settings

Navigation may change after information architecture and usability validation.

### 11.2 Overview dashboard

- Overall CUPA security risk score.
- Connected wallets.
- Portfolio value, where available.
- Active security alerts.
- Recent wallet activity.
- Risk distribution.
- Recent investigations.
- Pending user actions.
- Monitoring status and data freshness.

Urgent incidents and pending approvals must be easy to identify.

### 11.3 Investigation experience

Every investigation shows:

- The user request or investigation trigger.
- The relevant wallet, token, contract, transaction, or network.
- Checks performed.
- Findings and evidence, classified per section 8.3.
- Risk category and score, where applicable.
- Data sources and timestamps.
- Checks that could not be completed.
- Recommended next steps.
- Any action requiring user approval.

### 11.4 Empty, loading, and error states

Major views provide clear states for:

- No wallet connected.
- No assets found.
- No alerts.
- Scanning in progress.
- Partial data.
- Provider unavailable.
- Unsupported network.
- Invalid address.
- Failed transaction.
- Pending transaction.
- Successful transaction.
- Incomplete verification.

The interface must never display fabricated sample results as live security findings.

---

## 12. Functional Requirements

Priority definitions: **Must** is required for the initial usable release. **Should** is important but may follow the first release. **Could** is a valuable future capability.

| ID | Requirement | Priority | Module |
|---|---|---|---|
| FR-001 | Connect supported EVM wallets | Must | 7.1 |
| FR-002 | Connect supported Solana wallets | Must | 7.1 |
| FR-003 | Add public addresses for watch-only use, including monitoring | Must | 7.1 |
| FR-004 | Retrieve supported wallet balances | Must | 7.1 |
| FR-005 | Display portfolio information | Must | 7.2 |
| FR-006 | Investigate token and contract risks | Must | 7.3 |
| FR-007 | Inspect EVM token approvals | Must | 7.4 |
| FR-008 | Inspect supported Solana delegates and authorities | Must | 7.4 |
| FR-009 | Prepare approval revocation actions | Must | 7.4, 7.8 |
| FR-010 | Require wallet-owner approval and signing in the owner's wallet for every protected action | Must | 7.5, 7.8 |
| FR-011 | Analyse transaction and trade risks and present a pre-signing risk report before signing | Must | 7.5 |
| FR-012 | Provide natural-language security investigations | Must | 7.7 |
| FR-013 | Basic continuous monitoring of connected and watch-only wallet addresses (section 7.6) | Must | 7.6 |
| FR-014 | Provide in-app security notifications, including monitoring alerts | Must | 7.9 |
| FR-015 | Support email and Telegram notifications | Should | 7.9 |
| FR-016 | Maintain investigation and action history | Must | 7.7, 7.8, 10.4 |
| FR-017 | Provide explainable risk assessments | Must | 8 |
| FR-018 | Simulate transactions where a supported provider makes it possible, and report simulation as an unavailable check otherwise | Must | 7.5 |
| FR-019 | Provide portfolio concentration insights | Should | 7.2 |
| FR-020 | Support additional networks through an extensible design | Could | 6, 13 |
| FR-021 | Never sign, submit, or execute transactions or trades on the user's behalf | Must | 7.5, 7.8 |
| FR-022 | Generate incidents and alerts from monitoring and from security investigations, with severity, evidence, and deduplication of unchanged unresolved events. Every incident has exactly one origin, one owner and one network. | Must | 7.6, 7.7, 7.9 |
| FR-023 | Disclose monitoring status, coverage, and delay per wallet and network | Must | 7.6 |

Module 7.6 (Wallet Guardian) maps to FR-013, FR-022, and FR-023. Module 7.9 depends on incidents raised by FR-013 and by investigations (FR-006, FR-012). Module 7.5 (Safe Trade Engine) maps to FR-010, FR-011, FR-018, and FR-021. Every module maps to at least one requirement.

---

## 13. Non-Functional Requirements

**Reliability**

- Handle unavailable data providers gracefully.
- Avoid presenting stale data as current.
- Retry transient provider failures safely.
- Preserve investigation records when external services fail.
- Prevent duplicate execution attempts where possible.
- Surface monitoring gaps, such as provider outage or missed intervals, to the user as degraded monitoring status. Do not report them as an absence of events.

**Performance**

- Keep common dashboard interactions responsive.
- Run long investigations asynchronously where appropriate.
- Show progress for scans and investigations.
- Cache suitable market and metadata responses.
- Apply timeouts to external provider requests.

Specific performance targets will be defined during architecture and implementation planning.

**Scalability and extensibility**

- Separate network-specific data access from product logic.
- Use modular provider adapters.
- Support additional chains without rewriting core modules.
- Separate monitoring jobs from interactive API requests.
- Design for background processing and event-driven workflows.

**Observability**

- Structured application logs.
- Error tracking.
- Provider health monitoring.
- Investigation traces.
- Transaction status monitoring.
- Usage and cost tracking for external APIs and model providers.

---

## 14. Initial Release Scope

The first release prioritises a coherent security workflow over broad but incomplete coverage.

**Initial capabilities**

1. Wallet connection and watch-only public address support.
2. Basic portfolio and asset visibility.
3. Basic continuous monitoring of connected and watch-only addresses, with monitoring alerts and in-app notifications.
4. Token and contract investigation.
5. EVM approval inspection.
6. Supported Solana authority and delegate inspection.
7. Transaction and trade risk analysis with a pre-signing risk report, and transaction simulation where a supported provider makes it possible.
8. Explainable security findings and risk assessments.
9. Natural-language security investigation.
10. Preparation of user-authorised protective actions.
11. Investigation and incident history.
12. Secure integration with CoinGecko and selected blockchain data providers.

**Explicitly outside the initial release**

- Advanced monitoring capabilities beyond the baseline in section 7.6, unless a later decision makes them essential (D-22).
- Any signing, submission, or execution of transactions or trades by CUPA. This is a permanent non-goal, not a deferral.
- Networks other than the EVM networks and Solana Mainnet in section 6.

**Readiness gate.** A capability is ready only when:

- Its supported networks are documented.
- Its data sources are identified.
- Its limitations are visible.
- Its security behaviour is tested.
- Its error states are implemented.
- Its user-facing claims match actual functionality.
- Protected actions follow the authorisation requirements.
- Monitoring status, coverage, and delay are visible for the networks it covers.

---

## 15. Success Metrics

- Wallets successfully connected.
- Supported wallet scans completed.
- Token and contract investigations completed.
- Risky approvals identified.
- Percentage of findings with traceable evidence.
- Investigation completion rate.
- Alert delivery success rate.
- Monitoring uptime and alert latency, per network.
- Percentage of pre-signing risk reports that list completed and unavailable checks.
- False-positive rate on labelled security test cases.
- False-negative rate on labelled security test cases.
- Transaction simulation success rate, where supported.
- Percentage of protected actions with complete authorisation and verification records.
- User retention and repeat investigation activity.

Security quality metrics take priority over raw scan volume. Targets are not set in this version.

---

## 16. Risks and Dependencies

| Risk or dependency | Potential impact | Mitigation |
|---|---|---|
| Incomplete chain data coverage | Inaccurate or partial assessments | Document coverage and expose unavailable checks |
| RPC or indexing provider outages | Delayed scans and monitoring | Provider abstraction, retries, and health checks |
| False-positive security findings | Loss of user trust | Evidence-based rules and labelled testing |
| False-negative security findings | User exposure to threats | Layered checks and explicit uncertainty |
| Unsupported model claims | Misleading investigations | Structured tools, deterministic checks, and evidence validation |
| API rate limits or plan restrictions | Interrupted data retrieval | Caching, backoff, usage monitoring, and plan validation |
| Unsafe transaction preparation | Asset or permission loss | Transaction previews, wallet signing, simulation where supported, and verification |
| Network-specific behaviour | Incorrect security assumptions | Chain-specific adapters and tests |
| Monitoring provider gaps or delays | Missed or late alerts, false sense of security | Disclose coverage and delay, surface degraded status, and never present silence as safety |
| No supported simulation provider for a network | Pre-signing report lacks simulated behaviour | Report simulation as an unavailable check and state the remaining uncertainty |
| Simulation differs from real execution | Users over-trust a simulated result | State that simulation is evidence of simulated behaviour only |
| Alert volume | Alert fatigue and ignored incidents | Deduplicate unresolved events and let users set preferences |

**Dependencies**

- Basic monitoring depends on the blockchain data provider decisions (D-2) and on the monitoring method per network (D-18).
- Simulation depends on a supported simulation provider (D-11) and on its network coverage.
- Notifications beyond in-app depend on D-7 and D-8.
- Transaction analysis depends on how transactions reach CUPA (D-14, D-21).

---

## 17. Assumptions

These assumptions were made while consolidating the draft. Each one needs confirmation.

- **A-1.** "Basic" monitoring means the baseline in section 7.6. Anything beyond that baseline is out of the initial release.
- **A-2.** The CoinGecko Analyst plan is held by the product owner. Its endpoint and chain coverage is not yet verified (D-3).
- **A-3.** The module name "AI Security Investigator" and the navigation label "AI Investigator" are retained from the approved draft. The term "AI" is used only for this module, because it is the only module that uses language-model reasoning.
- **A-4.** The nine navigation items are provisional and map to modules as follows: Wallets (7.1), Portfolio (7.2), Security Scanner (7.3), Transactions (7.5), Approvals (7.4), AI Investigator (7.7), Threat Centre (7.9). Overview and Settings are cross-cutting. Wallet Guardian (7.6) and the Autonomous Response Engine (7.8) surface through the Overview, Threat Centre, and Approvals.
- **A-5.** `AGENTS.md` exists in the repository root and governs how coding agents work. It must stay consistent with this PRD. Its technology preferences (Next.js, Node.js with Express.js, JavaScript, PostgreSQL with Prisma) are engineering conventions, not product requirements, and are recorded in `AGENTS.md`.
- **A-6.** Solana protective actions are limited to SPL Token and Token-2022 delegate revocation (D-16, resolved 8 December 2026). CUPA cannot revoke or change mint, freeze or other issuer authorities, or permanent delegates, and must not imply that it can.
- **A-7.** Basic monitoring covers every supported network, subject to the per-network coverage documented under section 6. A network with no monitoring method yet is shown as unmonitored, not as quiet.
- **A-8.** Transaction and trade risk analysis applies to transactions the user brings to CUPA or that reach CUPA through a mechanism to be decided (D-21). It does not imply that CUPA constructs the transaction.

---

## 18. Open Decisions

None of these may become an implementation assumption until resolved and recorded here.

**Resolved**

| ID | Decision | Resolved in |
|---|---|---|
| D-13 | Basic continuous wallet monitoring, monitoring alerts, and in-app notifications are in the initial release. Advanced monitoring is outside it unless essential. | v1.2 |
| PO-2 | Incidents originate from wallet monitoring or from a security investigation, never both. Investigation-originated incidents belong to the investigation's owner and network. | DATABASE_SCHEMA.md 0.5 |
| PO-3 | Protective-action verification compares the canonical execution intent (chain ID, sender, destination, value and calldata). A mismatch is `verified_failed`. Success needs a match and a successful on-chain result. Inconclusive results stay unverified. | DATABASE_SCHEMA.md 0.5 |
| D-9 | Email and password (Argon2id, verified email required) and Google sign-in (OpenID Connect, Authorization Code with PKCE). Server-side sessions in an HttpOnly cookie. Wallet signatures are not a sign-in method. Accounts are never merged automatically: Google is linked to an existing account only from account settings. | Product owner, 6 December 2026 |
| D-9 (amended) | Wallet sign-in is added. New people can join with Google or a Solana or EVM wallet, and one identity never has two accounts. Users can link a wallet in Settings, and Overview has a shortcut to link one after a Google sign-up. A wallet signs one non-transactional message. Email and password stays built and switched off until an email provider exists. For D-17, a sign-in wallet counts as a verified account. Status: live in production. | Product owner, 12 December 2026 |
| D-17 | A signed-in account with a verified email is required to add or monitor wallets and to hold any user-owned record. The public network list stays open without an account. | Product owner, 6 December 2026 |
| D-14 (original) | Transaction and trade risk analysis, with simulation where a supported provider makes it possible, is in the initial release. CUPA never signs or executes trades. The wallet owner retains approval and signing. | v1.2 |
| D-4 | Superseded 9 December 2026: Phase 7 is in scope. See D-4 (reversed). | Product owner, 9 December 2026 |
| D-7, D-8 | Notifications are in-app only for now. No email provider and no Telegram in this release. | Product owner, 8 December 2026 |
| D-11, D-14, D-21 | Safe Trade analyses transaction data the user pastes. CUPA does not construct trades and runs no simulation, so simulation is always reported as unavailable. | Product owner, 8 December 2026 |
| D-1, D-15 | EVM wallets connect through an injected browser wallet or WalletConnect (Reown AppKit). Solana uses the Wallet Standard. The only protective action is approval revocation (approve to zero). | Product owner, 8 December 2026 |
| D-1 (Solana) | Solana wallets connect through the Wallet Standard: any wallet that registers `solana:mainnet`, `solana:signMessage` and `solana:signAndSendTransaction`. Rationale: no added dependency, and it covers the common wallets. Limitation: Phantom, Solflare and Backpack stay marked unverified until each is tested with its real extension. Status: built, tested in a browser with a Wallet Standard test wallet only. | Product owner, 8 December 2026 |
| D-2 | Alchemy provides EVM and Solana RPC. CoinGecko provides indexed wallet data (balances, prices, token transfers, DEX trades). Monitoring uses polling. Rationale: one RPC key for both ecosystems, all paths verified live. Limitation: polling adds delay up to the polling interval, and there is no webhook or push monitoring. Status: built and verified against live providers. | Product owner, 8 December 2026 |
| D-16 | The only Solana protective action is SPL Token and Token-2022 delegate revocation (`Revoke`). Rationale: it is the one action the token owner can always sign alone, and its result can be re-read on-chain. Limitation: CUPA cannot revoke issuer authorities (mint, freeze) or permanent delegates; those are reported as findings with no action. Status: built and tested, not yet sent on-chain from a real wallet. | Product owner, 8 December 2026 |
| D-4 (confirmed, superseded) | The AI Security Investigator stays deferred. Superseded on 9 December 2026 by D-4 (reversed). | Product owner, 8 December 2026 |
| D-4 (reversed) | The AI Security Investigator is in the required product scope and FR-012 is in the initial release. It orchestrates approved tools, correlates evidence and explains results. It cannot invent blockchain facts, fabricate findings, override deterministic checks or determine risk scores. The model provider is a user-supplied configuration, disabled by default. Status: in progress. | Product owner, 9 December 2026 |
| D-7 (release) | Google-only sign-in is accepted for the initial release. Limitation, disclosed to users: email and password accounts cannot be used in production until an email provider is configured, because they cannot verify their email. Status: Google sign-in live in production. | Product owner, 8 December 2026 |

**Carried over from the draft**

| ID | Decision |
|---|---|
| D-3 | Which CoinGecko endpoints are available under the current Analyst plan, and for which chains? |
| D-4 | Which model provider and model power the investigator initially? |
| D-5 | Which model tasks require tool calling, structured output, or background execution? |
| D-6 | Which security checks are implemented internally and which use external providers? |
| D-7 | Which email provider is used? |
| D-8 | Is Telegram included in the initial release? |
| D-10 | What data retention and deletion policies apply? Decided for balance snapshots: daily snapshots kept 90 days, then pruned by `scripts/retention.js` as `cupa_retention` (override `RETENTION_BALANCE_SNAPSHOT_DAYS`). Partial snapshots (top 500 holdings) are approved and follow the same 90 days. Account audit history is kept one year (365 days), enforced by a database trigger that only `cupa_retention` can pass, and only for older rows. Monitoring events are kept 90 days (approved), enforced by a database trigger. Other data classes stay open. |
| D-11 | Which transaction simulation provider is used? |
| D-12 | Which capabilities are release blockers? |

**Raised while consolidating the draft and the v1.2 decisions**

| ID | Decision |
|---|---|
| D-14 | Does CUPA construct swap or trade transactions for the user to sign, or does it only analyse transactions supplied to it? |
| D-15 | Does the initial release prepare any protected action other than approval and permission revocation, such as an asset transfer or another contract interaction? |
| D-18 | What monitoring latency and coverage disclosure is acceptable for the initial release? |
| D-19 | Who owns calibration of the risk thresholds, and what labelled scenario set is used? Audit completed 9 December 2026 and approved with Q3 changed (D23_SCORING_AUDIT.md section K). Engineering maintains the labelled scenario set. Product and security approve expected outcomes. Calibration of the numbers is still open. Not complete. |
| D-20 | What are the target values for the success metrics in section 15? |
| D-21 | How does a transaction or trade reach CUPA for pre-signing analysis: pasted or supplied transaction data, a wallet-integrated flow, or another mechanism? |
| D-22 | Which monitoring capabilities count as advanced, and which of them, if any, are essential for the initial release? |
| D-23 | What thresholds make a balance change, token receipt, or transaction "relevant" enough to alert, and are they user-configurable? |
| D-24 | If no supported simulation provider covers a network, does that block the release for that network, or is simulation an unavailable check there? |

---

## 19. Acceptance Criteria

The initial release is ready for controlled use when:

- Users can connect supported wallets without sharing private keys or seed phrases.
- Users can add public wallet addresses for watch-only use, without granting transaction permissions.
- Basic continuous monitoring runs for connected and watch-only addresses on supported networks and generates incidents with evidence.
- Monitoring alerts reach users in-app, and unchanged unresolved events do not alert repeatedly.
- Monitoring status, coverage, and delay are visible, and degraded or unavailable monitoring is never shown as a quiet wallet.
- Supported wallet balances and portfolio information display with clear data freshness.
- Users can investigate supported tokens and contracts.
- Security findings include evidence and source information.
- Findings are classified as confirmed findings, potential risks, or unavailable checks.
- Missing checks are clearly identified.
- Supported EVM approvals can be inspected.
- Supported Solana permissions can be inspected.
- Protective transactions are prepared for user review.
- A pre-signing risk report is shown before the user signs a transaction or trade, with confirmed findings, potential risks, and unavailable checks.
- Where a supported provider covers the network, the report includes simulation. Where none does, simulation is shown as an unavailable check.
- CUPA never signs, submits, or executes a transaction or trade.
- The wallet owner explicitly signs every protected transaction.
- Transaction outcomes are tracked and verified where possible.
- Natural-language investigations use approved tools and return evidence-based results.
- The final risk score is produced by deterministic rules and not by a language model.
- Users can review alerts and investigation history.
- Critical errors and provider failures do not produce misleading success states.

---

## 20. Documentation Ownership

This PRD defines what CUPA is intended to do and why. It is the product requirements source of truth. Supporting documents must stay consistent with it, and changes to product scope or behaviour must be reflected here.

Supporting documents. `AGENTS.md`, `ARCHITECTURE.md`, `SECURITY_MODEL.md`, `AGENT_SPECIFICATION.md`, `API_INTEGRATION.md` and `DATABASE_SCHEMA.md` exist as drafts for review. `ROADMAP.md` and `TESTING_STRATEGY.md` are planned and not yet created. No implementation exists:

- `AGENTS.md`: instructions for coding agents and repository workflow.
- `ARCHITECTURE.md`: system components, boundaries, and data flows.
- `SECURITY_MODEL.md`: threat model, trust boundaries, permissions, and safeguards.
- `AGENT_SPECIFICATION.md`: investigator behaviour, tools, policies, and action lifecycle.
- `API_INTEGRATION.md`: external APIs, endpoints, credentials, and provider coverage.
- `DATABASE_SCHEMA.md`: data entities, relationships, and retention.
- `ROADMAP.md`: delivery phases and priorities.
- `TESTING_STRATEGY.md`: unit, integration, security, and end-to-end testing.

---

## 21. Change Log

| Version | Date | Changes |
|---|---|---|
| 1.0 | 5 December 2026 | Initial product requirements draft |
| 1.1 | 5 December 2026 | Consolidated draft into this document. Added terminology and finding classification, a definition of autonomy, a module to requirement mapping, assumptions, and open decisions D-13 to D-20. Removed generic AI wording from the product definition. Fixed the malformed FR-020 row. No approved product decision changed. |
| 1.2 | 5 December 2026 | Included basic continuous wallet monitoring, monitoring alerts, and in-app notifications in the initial release (FR-013 raised to Must). Included transaction and trade risk analysis with a pre-signing risk report, and simulation where a supported provider makes it possible (FR-018 raised to Must as a conditional requirement). Added the explicit rule that CUPA never signs, submits, or executes transactions (FR-021). Added FR-022 and FR-023. Updated modules 7.1, 7.5, 7.6, 7.7, 7.8, 7.9, release scope, non-goals, dependencies, risks, assumptions, and acceptance criteria. Resolved D-13 and rewrote D-14. Added D-21 to D-24. Risk scoring methodology unchanged. |
| 1.2.1 | 5 December 2026 | Editorial. Recorded that `AGENTS.md` now exists (A-5, section 20). No product requirement or decision changed. |
| 1.2.2 (version unchanged) | 6 December 2026 | Resolved D-9 (authentication method) and D-17 (account requirement) in section 18. No other decision or requirement changed. |
| 1.2.2 | 6 December 2026 | Editorial. Corrected the decision reference in assumption A-6 from D-6 to D-16. Clarified in section 9.5 that in-app notifications are an internal service already in the initial release, and that email and Telegram remain potential external integrations (D-7, D-8). D-16, D-7 and D-8 remain open. No product requirement or decision changed. |
| 1.4 | 9 December 2026 | Direction change. Every agreed capability is completed before branding and UI/UX design. D-4 reversed: the AI Security Investigator is in scope and FR-012 is in the initial release. Previously deferred capabilities are back in scope. |
| 1.3 | 8 December 2026 | Resolved D-1 (Solana), D-2 and D-16. Confirmed D-4 (deferred) and accepted Google-only sign-in for release under D-7. Updated A-6. FR-012 is out of the initial release. |
