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
