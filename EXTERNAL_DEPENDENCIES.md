# External Dependencies

Status on 9 December 2026. No credential is invented. Each item says what is built, what is needed from you and what stays disabled until then.

| Capability | Provider (proposed) | Needed from you | Built without it | Behaviour until configured |
|---|---|---|---|---|
| AI Investigator model | Your choice. Any provider with tool calling. Adapter is provider-independent. | INVESTIGATOR_MODEL_PROVIDER, INVESTIGATOR_MODEL, INVESTIGATOR_API_KEY, optional INVESTIGATOR_BASE_URL | Tool registry, guards, orchestrator, history, UI | Investigator reports "model not configured". Deterministic tools still run. |
| Email | Resend or Postmark (HTTPS API, no new framework) | Provider choice, API key, verified sending domain, EMAIL_FROM | Adapter interface, templates, delivery log | Delivery recorded as unavailable. Password accounts cannot verify email. |
| Telegram | Telegram Bot API | Bot token from BotFather, bot username | Adapter, link flow, delivery | Channel shown as unavailable |
| Transaction simulation | Alchemy (same key as RPC). Solana `simulateTransaction` works. EVM `alchemy_simulateAssetChanges` returned an internal error (-32603) for the configured key on Ethereum, Base, Arbitrum, Polygon and BNB on 9 December 2026. | Confirm the Alchemy plan includes asset change simulation, or choose Tenderly (needs an account, project and access key) | Adapter, Safe Trade integration, `eth_call` fallback that reports success or revert without asset changes | EVM shows success or revert only, and says asset changes are unavailable |
| WalletConnect | Reown (WalletConnect Cloud) | NEXT_PUBLIC_PROJECT_ID, public browser value, not a secret | The WalletConnect button is hidden | Injected and Wallet Standard wallets only |
| Slither | Open source, runs in the worker image | Approval to add Python, `pip install slither-analyzer solc-select` and a solc pre-install step to backend/Dockerfile. Sourcify needs no key | Done: source fetch, runner, parser, job, API, UI | Contract analysis reported unavailable with reason slither_not_installed |
| Solana address reputation | No reliable provider confirmed | A provider decision | Adapter slot | Reported unavailable, never safe |

Rules: no key reaches the browser. Keys live in the host environment. Missing data is never shown as safe.
