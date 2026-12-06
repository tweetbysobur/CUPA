# CUPA backend

Backend foundation for CUPA: an Express API and a separate worker process backed by PostgreSQL. Product requirements live in the repository root (`PRD.md`, `ARCHITECTURE.md`, `SECURITY_MODEL.md`, `AGENT_SPECIFICATION.md`, `API_INTEGRATION.md`, `DATABASE_SCHEMA.md`). Those documents are the source of truth.

## Current status

Built:

- Express application with request IDs, structured JSON logging with secret redaction, security headers, configurable CORS, body size limits, one response envelope, a 404 handler, a central error handler and graceful shutdown.
- Environment validation at startup.
- Prisma client (one per process) and readiness checks against PostgreSQL.
- PostgreSQL job queue: the `job` table (DATABASE_SCHEMA.md 15) as a hand-written migration, plus enqueue with deduplication, claiming with `FOR UPDATE SKIP LOCKED`, retry with backoff, permanent failure, lock extension and abandoned-lock recovery. A separate worker process runs registered job types.
- Database role scripts and the `job` grants from DATABASE_SCHEMA.md 20.3.
- An authentication boundary that fails closed.

Not built yet:

- **Product tables.** Only `job` exists. All other entities in DATABASE_SCHEMA.md wait for verification items V-1 to V-12 (section 20.4). V-10 (Prisma-generated SQL) and V-12 (generated-column hashing) block their migrations.
- **Authentication.** The method is open (D-9), and so is whether records can exist without an account (D-17). Protected routes return 401 until they are decided. No sessions, passwords or credentials are stored.
- **Job types.** None are registered. Retry and timeout values per provider are open (API_INTEGRATION.md V-7).
- **Product modules and integrations.** No provider integrations or product modules exist (CoinGecko, GoPlus, RPC, WalletConnect, Solana Wallet Adapter, the investigator, Wallet Guardian, Approval Guardian, Safe Trade, Portfolio, Intelligence, notifications).

CUPA never signs, submits or executes transactions, and never stores private keys or seed phrases. Nothing in this backend can sign or submit a transaction.

## Requirements

- Node.js 20.12 or later. Tested with 22.23.
- PostgreSQL 15 or later. The schema's proposed minimum is 15. Tested locally with 16.15.
- npm.

## Install

```bash
cd backend
npm install
npx prisma generate
cp .env.example .env    # then edit .env; never commit it
```

## Environment

| Variable | Required | Default | Notes |
|---|---|---|---|
| `NODE_ENV` | no | `development` | `development`, `test` or `production`. Production hides error detail. |
| `PORT` | no | `3000` | |
| `DATABASE_URL` | API | | `cupa_api` runtime role. Never `cupa_migrate`. |
| `WORKER_DATABASE_URL` | worker | | `cupa_worker` runtime role. The worker reads only this and never falls back to `DATABASE_URL`. |
| `LOG_LEVEL` | no | `info` in production, `debug` otherwise | |
| `CORS_ORIGIN` | no | none | Comma-separated exact origins. `*` is rejected. Empty means no cross-origin access. |
| `DATABASE_READY_TIMEOUT_MS` | no | `2000` | Readiness check timeout |
| `SHUTDOWN_TIMEOUT_MS` | no | `10000` | After this, open connections are closed |
| `REQUEST_BODY_LIMIT` | no | `100kb` | |
| `WORKER_ID`, `WORKER_POLL_INTERVAL_MS`, `WORKER_LOCK_DURATION_MS` | no | pid, `2000`, `60000` | Worker only |

Startup fails with a list of the invalid variables. The message names variables and never prints their values. The backend has no frontend-visible variables: every variable here is server-side.

## PostgreSQL setup (local)

These steps are manual. Run them yourself, and never against a shared or production database without review.

```bash
# 1. As an administrator: create the database and roles.
createdb cupa
psql -d cupa -f prisma/sql/roles.sql
psql -d postgres -c "ALTER DATABASE cupa OWNER TO cupa_migrate"
# Set passwords interactively (never in files):
psql -d cupa -c "\password cupa_migrate"   # repeat for cupa_api, cupa_worker

# 2. As cupa_migrate: apply migrations, then the job grants.
DATABASE_URL="postgresql://cupa_migrate:...@localhost:5432/cupa" npx prisma migrate deploy
psql "postgresql://cupa_migrate:...@localhost:5432/cupa" -f prisma/sql/grants_job.sql
```

See `prisma/sql/README.md` for what each script does. The `cupa_event_writer` ownership transfer and triggers (DATABASE_SCHEMA.md 20.2) are not scripted yet, because their tables do not exist.

## Migration workflow

- Migrations are hand-written SQL in `prisma/migrations/<timestamp>_<name>/migration.sql`. They include the check constraints, partial indexes, triggers and grants that Prisma cannot express.
- `prisma/schema.prisma` mirrors the SQL so Prisma Client has types. After editing it, compare `npx prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma --shadow-database-url <url> --script` with the SQL (V-10). For the `job` migration it reports an empty migration: Prisma neither drops nor recreates the hand-written checks and partial indexes. Any other output must be explained before merging.
- Apply with `npx prisma migrate deploy` as `cupa_migrate` only. Never run `prisma db push`, and never `prisma migrate dev` against a shared database.
- Production: migrations are reviewed before merge and applied by the migration role, never from a developer machine (DATABASE_SCHEMA.md 21).

## Run

```bash
npm run dev      # API with --watch, reads .env
npm run worker   # worker process, reads .env (uses WORKER_DATABASE_URL)
npm start        # API without --watch; set the environment yourself
```

## Endpoints

| Method | Path | Meaning |
|---|---|---|
| GET | `/api/health` | Liveness. The process is up. Says nothing about dependencies. |
| GET | `/api/health/ready` | Readiness. 200 `ready` when PostgreSQL answers within the timeout, otherwise 503 `not_ready` with `database: unavailable`. It does not report on monitoring or provider health. |

Every response has the shape `{ success, data | error, requestId }`. The `X-Request-Id` header is echoed when it is well-formed, otherwise a new one is generated.

## Tests

```bash
npm test         # unit and HTTP tests; no database needed
npm run test:db  # queue and role tests against a migrated test database
```

`test:db` needs `TEST_DATABASE_URL` (as `cupa_migrate`, used for cleanup), `TEST_WORKER_DATABASE_URL` and `TEST_API_DATABASE_URL`. It deletes every row in `job`, so use a disposable database only. The tests are skipped if these variables are missing.

## Outstanding blockers

- DATABASE_SCHEMA.md 20.4 checks still to run:
  - V-3 on PostgreSQL 15;
  - V-10 on the generated SQL for each new table;
  - V-11 on the chosen host;
  - V-12 for the canonical comparison columns.
- The hosting provider is not chosen.
- Open decisions D-9 and D-17 (authentication), V-7 (retry values) and D-10 (retention, including `cupa_retention` grants).
