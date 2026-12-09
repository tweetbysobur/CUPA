# External Dependencies

Status on 9 December 2026. No credential is invented. Each item says what is built, what is needed from you and what stays disabled until then.

| Capability | Provider (proposed) | Needed from you | Built without it | Behaviour until configured |
|---|---|---|---|---|
| AI Investigator model | Your choice. Any provider with tool calling. Adapter is provider-independent. | INVESTIGATOR_MODEL_PROVIDER, INVESTIGATOR_MODEL, INVESTIGATOR_API_KEY, optional INVESTIGATOR_BASE_URL | Tool registry, guards, orchestrator, history, UI | Investigator reports "model not configured". Deterministic tools still run. |
| Email | Resend or Postmark (HTTPS API, no new framework) | Provider choice, API key, verified sending domain, EMAIL_FROM | Adapter interface, templates, delivery log | Delivery recorded as unavailable. Password accounts cannot verify email. |
| Telegram | Telegram Bot API | Bot token from BotFather, bot username | Adapter, link flow, delivery | Channel shown as unavailable |
| Transaction simulation | Alchemy simulation (same key as RPC), Solana simulateTransaction | Confirm the Alchemy plan includes simulation | Adapter, Safe Trade integration | Simulation reported unavailable |
| WalletConnect | WalletConnect Cloud | Project ID | Nothing | Injected and Wallet Standard wallets only |
| Slither | Open source, runs in the worker image | Approval to add Python and solc to backend/Dockerfile | Job, parser, finding mapping | Contract analysis reported unavailable |
| Solana address reputation | No reliable provider confirmed | A provider decision | Adapter slot | Reported unavailable, never safe |

Rules: no key reaches the browser. Keys live in the host environment. Missing data is never shown as safe.
