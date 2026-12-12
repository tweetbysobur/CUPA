# CUPA frontend

Next.js (App Router, JavaScript, Tailwind CSS). Presentation only: no business rules, no provider keys, no database access (ARCHITECTURE.md 4).

## Local development

```bash
npm install
BACKEND_DEV_URL=http://localhost:3000 npm run dev -- -p 3001
```

Run the API from `../backend` on port 3000. `BACKEND_DEV_URL` forwards `/api` to it in development only. On Vercel, `vercel.json` routes `/api/*` to the `api` service.

## Rules

- Never put a database URL, provider key or other secret in a `NEXT_PUBLIC_` variable.
- Never show sample or fabricated results as live findings (PRD 11.4).
- Areas from PRD 11.1 that are not built are shown as "Not built".

## Accounts

- Screens: `/sign-in` and `/sign-up` (Google, then a Solana wallet, then an EVM wallet), and `/settings` (profile and sign-in methods: link or unlink Google and wallets). `/verify-email`, `/forgot-password` and `/reset-password` belong to email and password sign-in, which is switched off while `GET /api/v1/auth/methods` reports `password: false`.
- Wallet sign-in (`src/lib/wallet-sign-in.js`): the wallet signs one plain-text message from the API. Solana uses the Wallet Standard (Phantom, Solflare, Backpack). EVM uses the browser wallet, or WalletConnect (Reown AppKit) when none is present. Nothing is sent on-chain. Overview shows a shortcut to link a wallet until one is linked.
- `src/proxy.js` only decides the home page: without a session cookie `/` shows the landing page, with one it shows Overview. App pages are not redirected. `RequireSession` checks `/api/v1/auth/me` and shows a sign-in prompt (`components/errors/sign-in-prompt.js`) in place of the page when there is no session. Unknown addresses show the CUPA Page not found page. The backend decides every access.
- The session lives in an HttpOnly cookie set by the backend. The frontend never sees it. The CSRF token from `/me` and sign-in is held in memory and sent as `X-CSRF-Token`. Nothing auth-related goes in localStorage or sessionStorage.
- Google sign-in is a plain link to `/api/v1/auth/google`. The frontend holds no Google credential.
- The only public frontend variable is `NEXT_PUBLIC_PROJECT_ID`, the Reown project ID for WalletConnect. It is not a secret.

## Tests

```bash
npm test          # node --test tests/*.test.mjs
npx eslint src tests
npm run build
```
