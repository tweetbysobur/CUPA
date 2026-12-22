# CUPA Agent Instructions

## 1. Project purpose

CUPA is an Autonomous Security & Intelligence Agent for digital assets.

Its purpose is to help users protect digital assets through continuous monitoring, threat detection, risk investigation, reporting, notifications, and controlled security operations.

The approved product requirements document, PRD.md, is the source of truth for product scope, requirements, terminology, priorities, release decisions, and acceptance criteria.

## 2. Required workflow

Before making changes:

1. Read the PRD.md sections your change touches, plus section 18 (decisions). Read all of PRD.md only when the change affects scope.
2. Read the relevant technical and design documentation.
3. Inspect the existing codebase and identify its current architecture and conventions.
4. Identify the exact requirements affected by the proposed change.
5. Report ambiguities or conflicts before making assumptions.

Work in small, reviewable steps. Do not start implementation when the user has asked for planning, product review, branding, or design only.

Do not invent product decisions. Keep unresolved decisions visible and ask for clarification when they block correct implementation.

## 3. Product boundaries and safety

- CUPA must never sign, submit, or execute transactions or trades.
- The wallet owner retains control of transaction approval and signing.
- Never request, collect, store, expose, or log seed phrases or private keys.
- Never implement unauthorized asset movement, transaction signing, or permission changes.
- Any protected action prepared by CUPA must remain unsigned and require the wallet owner's explicit approval and signing.
- Do not describe a prepared action as executed.
- Do not imply that a transaction is safe merely because available checks found no issue.
- Prepare only the protected actions that PRD.md approves. Approval revocation is the only one (FR-009, D-15): approve to zero on EVM, SPL Token and Token-2022 delegate revocation on Solana (D-16). CUPA does not construct trades (D-14). Anything else needs a new decision in PRD.md section 18.
- Watch-only addresses support reading, investigation, and monitoring. Do not prepare protected actions for them without a connected wallet that the owner controls.

## 4. Supported ecosystems

The initial product direction covers EVM networks and Solana.

Use PRD.md for the currently approved network list and release scope. Do not add networks or claim provider coverage without verification and approval.

## 5. Findings, checks, and risk scoring

Use these distinctions consistently:

- Confirmed finding: evidence supports that the issue or activity exists.
- Potential risk: available evidence indicates a possible threat, but does not confirm it.
- Unavailable check: the check could not be completed because of missing data, provider limitations, unsupported networks, errors, or other constraints.

An unavailable check must never be represented as a clean result or counted as a negative finding.

A zero risk score must not hide unavailable checks. Clearly disclose which checks could not run.

Risk scores must be deterministic, explainable, and based on documented evidence and rules. Do not let a language model invent, guess, or arbitrarily assign a risk score. Follow the scoring method and category thresholds in PRD.md. The thresholds are provisional until calibrated (PRD.md section 8.1, D-19). Do not treat them as production thresholds and do not change them without an approved product decision and documented calibration.

Record the scoring version and assessment timestamp with every assessment. Show evidence, severity, confidence, source, and timestamp for each finding. Show completed and unavailable checks beside every score.

## 6. AI and language-model use

Use a language model only for capabilities explicitly assigned to it in PRD.md, including the AI Security Investigator where applicable.

Do not use a language model as the source of truth for:

- On-chain facts.
- Transaction execution status.
- Wallet balances.
- Contract verification status.
- Security-check results.
- Deterministic risk calculations.

Validate factual claims against trusted data sources and deterministic application logic. Clearly distinguish model-generated explanations from verified findings.

Keep model providers configurable where practical. The model provider is user-supplied configuration, disabled by default (D-4). Do not hard-code secrets or provider credentials. Do not send secrets or unnecessary personal data to model providers.

## 7. Integrations and external providers

Treat integrations as planned or potential until their availability, API behavior, permissions, pricing, rate limits, network coverage, and production suitability have been verified.

CoinGecko may provide market and blockchain intelligence. It must not be treated as CUPA's sole security source.

Keep API keys and secrets on the server. Never expose them in browser code, client bundles, logs, error messages, or committed files.

If a provider cannot perform a required check, report the check as unavailable. Do not fabricate a result or silently substitute unrelated data.

## 8. Engineering conventions

Follow the existing architecture. `frontend/` is the Next.js app. `backend/` holds the Express API and the worker (`src/worker.js`), with features in `src/modules/`. Propose new structure or libraries and wait for approval before adding them.

Preferred stack and conventions:

- Frontend: Next.js.
- Styling: Tailwind CSS where already adopted by the project.
- Backend: Node.js with Express.js.
- Language: JavaScript. Do not introduce TypeScript unless the user explicitly approves it.
- Database: PostgreSQL with Prisma ORM.
- EVM and Solana: use the libraries and abstractions already in the repo (ethers and Reown AppKit for EVM wallets, Wallet Standard for Solana).

Before adding a dependency, check whether the project already has a suitable dependency. Avoid unnecessary packages and duplicated abstractions.

Do not rewrite working architecture or replace libraries without explaining the reason and receiving approval when the change affects project direction.

## 9. Security and privacy engineering

- Validate all external input and provider responses.
- Apply authentication and authorization on the server for protected resources.
- Enforce rate limits and sensible request timeouts.
- Use least-privilege access.
- Avoid logging personal data, wallet-linked sensitive details, credentials, or secrets unnecessarily.
- Store only data required for approved product functionality.
- Handle provider failures, stale data, partial results, and network outages explicitly.
- Never treat a timeout or failed request as evidence that a wallet, token, contract, or transaction is safe.
- Do not expose internal stack traces or secrets to users.
- Authentication is decided (D-9, amended 12 December 2026 in PRD.md 18): Google sign-in and wallet sign-in (Solana or EVM, one signed message), with server-side sessions. Email and password is built and switched off until an email provider exists. One identity opens one account. A verified account (a Google-verified email or a sign-in wallet) is required for user-owned records. Do not add automatic account merging without approval.
- Keep an audit trail of investigation requests, data sources consulted, findings, risk assessment version, recommendations, user approval or rejection, transaction identifiers, execution status, verification results, and relevant errors (PRD.md section 10.4).

## 10. Monitoring and notifications

Follow the baseline monitoring scope in PRD.md.

Monitoring must disclose its status and limitations. Distinguish active monitoring from delayed, degraded, paused, unsupported, or unavailable monitoring.

Deduplicate repeated incidents and alerts according to the approved requirements. Do not create noisy repeated notifications for the same unresolved incident.

Do not claim continuous or real-time monitoring unless the implementation and provider capabilities support that claim.

Monitoring latency, advanced monitoring capabilities, and alert thresholds are open decisions (D-18, D-22, D-23). Do not implement or promise them until resolved.

## 11. Transaction and simulation analysis

CUPA analyses transaction data the user pastes and prepares a pre-signing risk report (D-21). The user signs in their own wallet.

Simulation depends on provider support. If it cannot run, show it as unavailable and explain why. A simulation result is evidence of simulated behaviour only. It does not guarantee the real outcome.

Whether a network without a simulation provider blocks release is open (D-24).

## 12. User experience and product language

Use clear, precise language. Avoid overstating security, certainty, coverage, or autonomy.

Use AI terminology only for functionality that uses a language model, such as the AI Security Investigator. Do not describe CUPA or deterministic checks as AI-powered.

Prefer:

- "Confirmed finding" when evidence confirms an issue.
- "Potential risk" when evidence is suggestive but inconclusive.
- "Unavailable check" when a check could not run.
- "Prepared for your review" for unsigned actions.

Do not say:

- "CUPA secured your wallet" unless a specific, verified protective outcome occurred.
- "No risks found" when material checks were unavailable.
- "Transaction executed" when CUPA only prepared or analysed it.

Do not add hackathon, competition, event, prize, or reward references to product content, documentation, or code.

## 13. Testing and verification

- Add or update tests for the behavior you change. Cover failure, partial-data and unavailable-provider paths where relevant.
- While working, run the tests for what you changed, once. At the end, run the full suite once, plus the frontend build if frontend code changed. Do not re-run passing tests or benchmark unless asked.
- Exception: check as much as you need for wallet authorization, protective actions, risk scoring, authentication, migrations and bugs that are hard to reproduce.
- Backend: `npm test` in `backend/`. Frontend: `npm test`, `npm run lint` and `npm run build` in `frontend/`.
- `npm run test:db` deletes rows in most tables. Run it only against a disposable database.
- Report the commands you ran, their results and any check you could not complete. Never claim a test passed unless you ran it and it passed.

## 14. Documentation and change control

- Keep PRD.md as the product source of truth.
- Put architecture, API contracts, data models, threat models, integration details, and implementation decisions in the supporting documents listed in PRD.md section 20.
- Update documentation when implementation changes affect documented behavior.
- Do not silently alter approved product requirements.
- Do not resolve open decisions by assumption.
- Keep commits focused and explain meaningful changes.
- Do not include credentials, private keys, or local environment files in commits.

## 15. Communication and reporting

Before substantial work, say in one or two sentences what you plan to change, plus any blocking ambiguity. Give a short update when you start a major part, change the plan or launch something slow.

After work, report what changed, test results, known limits, and any deviation from PRD.md.

Do what was asked. List other work worth doing at the end and leave it alone.

If a request conflicts with PRD.md or these instructions, stop and explain the conflict instead of choosing silently.
