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

- Screens: `/sign-in`, `/sign-up`, `/verify-email`, `/forgot-password`, `/reset-password`, and `/settings` (profile and sign-in methods, including Google link and unlink).
- `src/proxy.js` sends a visitor without a session cookie to `/sign-in?next=...`. `RequireSession` checks `/api/v1/auth/me` and does the same when the session is gone. The proxy only checks that the cookie exists; the backend decides.
- The session lives in an HttpOnly cookie set by the backend. The frontend never sees it. The CSRF token from `/me` and `/login` is held in memory and sent as `X-CSRF-Token`. Nothing auth-related goes in localStorage or sessionStorage.
- Email links put the token in the URL fragment. The page reads it once, then removes it from the address bar.
- Google sign-in is a plain link to `/api/v1/auth/google`. The frontend holds no Google credential.
- No auth environment variables are needed in the frontend.
