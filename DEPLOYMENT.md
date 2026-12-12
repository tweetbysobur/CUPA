# CUPA Deployment (Vercel)

Status: deployed to production at usecupa.vercel.app (frontend and API). The production database is on Neon with the `job`, `wallet_intelligence` and `authentication` migrations applied. Google sign-in verified live on 7 December 2026.

## 1. Target

| Item | Value |
|---|---|
| Vercel project | `cupa` (prj_PgC95EEFOba7NH9WHSevUbbMqmeQ) |
| Production domain | usecupa.vercel.app (verified). cupa-sandy.vercel.app also attached. |
| Vercel team | gentle s' projects (omnichatdev) |
| Git connection | Connected to tweetbysobur/CUPA. Production branch `main`. Preview: all other branches. |
| Project Node version | 22.x (set 6 December 2026). `backend/package.json` engines: `22.x`. |
| Services | Available. "Services" appears in Framework Preset. Framework Preset set to Services. |
| Ignored Build Step | Not active. Every push to `main` builds and deploys to production (observed 6 December 2026, commit 05363dc). |
| Daemons | Available to the team: a team-level Daemons page exists ("No Daemons Configured"). Plan limits unconfirmed until the first daemon deploys. |
| Deployment protection | Vercel Authentication on everything except custom domains. |

## 2. Architecture

One Vercel project. `vercel.json` at the repository root.

| Part | Vercel primitive | Source | Runs in preview |
|---|---|---|---|
| Frontend | Service (Next.js 16.5) | `frontend/` | Yes |
| API | Service (Express on Vercel Functions, Fluid compute) | `backend/`, entry `src/index.js` | Yes |
| Worker | Daemon (container) | `backend/Dockerfile`, runs `src/worker.js` | No. Daemons run in production only. |
| Database | Neon PostgreSQL 18.7 (PO-5) | | Separate preview database |

Routing:

| Path | Destination |
|---|---|
| `/api/*` | `api` service. Express keeps the `/api` prefix and its own 404 envelope. |
| `/*` | `frontend` service. Listed after `/api/*`, so API paths never reach Next.js. |

The browser calls `/api` on the same origin. CORS stays closed for that path. `CORS_ORIGIN` lists only other origins that must call the API.

## 3. Entry points

| File | Use |
|---|---|
| `backend/src/index.js` | Vercel. Exports the Express app. No `listen`. |
| `backend/src/server.js` | Local and container. Opens a port. Unchanged. |
| `backend/src/worker.js` | Worker. Unchanged. |

## 4. Environment variables

Set per Vercel environment. Values never go in the repository.

| Name | API | Worker | Preview | Production | Purpose |
|---|---|---|---|---|---|
| `API_DATABASE_URL` | `cupa_api`, pooled | never | Preview database | Production database | API runtime connection on Vercel. `DATABASE_URL` belongs to the Neon integration (owner) and is unused |
| `WORKER_DATABASE_URL` | never | `cupa_worker`, direct or session pool | none (daemons run in production only) | Production database | Worker runtime connection |
| `NODE_ENV` | `production` | `production` | yes | yes | Runtime mode |
| `LOG_LEVEL` | optional | optional | | | Defaults to `info` in production |
| `CORS_ORIGIN` | optional | | | | Extra allowed origins. Never `*` |
| `REQUEST_BODY_LIMIT`, `DATABASE_READY_TIMEOUT_MS`, `SHUTDOWN_TIMEOUT_MS` | optional | | | | Tuning |
| `WORKER_ID`, `WORKER_POLL_INTERVAL_MS`, `WORKER_LOCK_DURATION_MS` | | optional | | | Worker tuning. Leave `WORKER_ID` unset: the default is unique per instance |
| `MIGRATION_DATABASE_URL` | never | never | migration job only | migration job only | `cupa_migrate`, direct connection. Not stored on runtime services |
| `APP_URL` | required | | unset: the API uses the branch link (`VERCEL_BRANCH_URL`) | `https://usecupa.vercel.app` | Frontend origin for email links, Google redirects and the CSRF origin check. The API refuses to start in production without it |
| `SESSION_SECRET` | required | never | own value, set by the PREVIEW run (section 9) | own value | At least 32 random characters, sensitive. Different per environment. The API refuses to start in production without it |
| `SESSION_TTL_HOURS` | optional | | | | Default 168 |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` | optional, all three or none | never | preview client or none | production client | Secret is sensitive. Production redirect URI: `https://usecupa.vercel.app/api/v1/auth/google/callback`, registered in Google Cloud Console as an authorized redirect URI. Set for Production; Preview has none, because Google needs exact redirect URIs. Values are trimmed at startup |
| `COINGECKO_API_KEY` | required for CoinGecko data | never | none | owner's Pro key | Mark it Sensitive. Configure it for the api service only, never the frontend, and never with a `NEXT_PUBLIC_` prefix. Without it the API starts, but every balance, transfer and trade check is unavailable. The owner reports it is set for Production. Not verified from the repository |
| `COINGECKO_BASE_URL` | optional | never | default | default | Only `https://pro-api.coingecko.com/api/v3` is accepted. Leave unset to use it |
| `EMAIL_PROVIDER`, `EMAIL_FROM` | optional | | | | Only `none` exists (D-7). No email is sent |
| `CLIENT_IP_HEADER` | optional | | | | `x-real-ip` on Vercel so rate limits key on the client, not the edge |
| `GOPLUS_APP_KEY`, `GOPLUS_APP_SECRET` | optional, both or neither | same values | none | owner's key | Without them GoPlus is called keyless and paced to one request every 2 seconds per process, so assessments of wallets with many tokens show more unavailable token checks |
| `SECURITY_ASSESS_MIN_INTERVAL_MS`, `SECURITY_MAX_TOKENS_PER_RUN` | | optional | | | Assessment tuning. Defaults 3600000 and 15 |

Role separation. Vercel environment variables are set per project and environment. No documented way to scope a variable to one service or daemon was found. So the API and the worker would both see `DATABASE_URL`. Implemented: `src/worker.js` reads `WORKER_DATABASE_URL` through `workerEnv()`, fails to start without it, and never falls back to `DATABASE_URL`. The API never reads `WORKER_DATABASE_URL`.

Frontend variables: never put a database URL, session secret, OAuth secret or provider secret in a `NEXT_PUBLIC_` variable. The frontend needs no auth variables: it calls `/api` on the same origin.

Preview: preview variables point only at the preview database (database `cupa_preview` in its own Neon project `cupa-preview`, no production data). Production credentials are set for the Production environment only. Open a preview on its branch link (`cupa-git-<branch>-omnichatdev.vercel.app`), because sign-in checks the origin against that link.

Pooled API URL for Prisma 6 with a transaction-mode pooler: add `pgbouncer=true&connection_limit=1`. Raise `connection_limit` only after measuring.

## 5. Migrations

- Run `prisma migrate deploy` as `cupa_migrate` over a direct connection.
- Run it from a controlled step, never in the Vercel build and never from a developer machine against production.
- Run `prisma/sql/roles.sql`, then `grants_job.sql`, `grants_wallet.sql`, `grants_auth.sql`, `grants_wallet_sign_in.sql`, `grants_monitoring.sql`, `grants_security.sql`, `grants_notifications.sql`, `grants_protective_actions.sql`, `grants_investigations.sql`, `grants_external_notifications.sql`, `grants_contract_analysis.sql`, `grants_balance_snapshots.sql` and `grants_retention.sql` in that order (README in `backend/prisma/sql`).
- The protective_actions migration needs `cupa_migrate` to be a member of `cupa_event_writer`. `roles.sql` now grants it. On an existing environment, run `GRANT cupa_event_writer TO cupa_migrate;` as the administrator before migrating.

## 6. Production deployment workflow

How a change reaches production today:

1. Push to `main`. Vercel builds and deploys the `frontend` and `api` services to production. Other branches get preview deployments. There is no manual approval step, so every commit on `main` is a release.
2. Migrations do not run in the Vercel build. A commit that adds a migration deploys before its migration is applied, so code that needs the new tables fails until it is. Apply the migration and its grants before you push (section 9, "Release order").
3. The "Provision production database roles" workflow (section 9) checks out `main`, so it can only run after the push. Use it for role setup. For a release that adds a migration, use the release order in section 9.
4. The workflow sets new database passwords and rewrites `API_DATABASE_URL` and `WORKER_DATABASE_URL`. The running deployment keeps the old passwords and loses the database (readiness returns 503) until you redeploy: Vercel, Deployments, latest, Redeploy.
5. Changing any environment variable also needs a redeploy.
6. After each deploy, check `/api/health/ready` (`ready`), `/api/v1/networks` (200) and `/api/v1/auth/me` (401 when signed out).

For a release with a migration, apply the database changes before the code reaches `main`, in this order (details in section 9, "Release order"):

1. Apply the Prisma migrations as `cupa_migrate` over a direct database connection.
2. Apply the release's grants script, for example `grants_monitoring.sql`.
3. Verify the migration status and the runtime roles' database permissions.
4. Only then push to `main` and let Vercel deploy.

A migration must also suit the data already in production. For example, the authentication migration adds required columns to `app_user` and only applies while that table is empty.

Still open:

- Email verification and password reset cannot deliver until an email provider is chosen and implemented (D-7). Google-only sign-in is accepted for the initial release (8 December 2026).
- The worker daemon is declared in `vercel.json`. The production build of 8 December 2026 built and pushed its image. Whether it runs has not been confirmed. Procedure: RELEASE_READINESS.md section 1.
- V-10 has not been run against Neon.

## 7. Manual dashboard steps

Repository connection (done; kept for reference):

1. Auto-deploy is on: pushes to `main` deploy to production. To pause it, set Settings, Git, Ignored Build Step to "Don't build anything".
2. Open vercel.com, team "gentle s' projects", project `cupa`.
3. Settings, Git, Connect Git Repository, GitHub, choose `tweetbysobur/CUPA`. If it is missing, use "Adjust GitHub App Permissions" and give the Vercel app access to that repository.
4. Settings, Environments, Production: branch tracking `main`.
5. Settings, General: Root Directory empty (repository root, where `vercel.json` sits). Node.js Version 22.x (already set).

Check eligibility:

6. Settings, Build and Deployment, Framework Preset: confirm "Services" is offered.
7. Look for a Daemons tab on the project, or run `vercel daemons ls --project cupa` with CLI 64.3.0 or later. An error or missing tab means Daemons are not available to this team.

## 8. Provider verification

`backend/scripts/verify-provider.js` runs V-1 to V-9, V-12 (with the trigger fallback), the pooler check and the job-queue database tests. It never prints passwords.

1. In the Neon console, create a branch `verify` from `preview`.
2. In GitHub, Settings, Secrets and variables, Actions, add `NEON_VERIFY_URL`: the `verify` branch's direct (not pooled) owner connection string.
3. Actions, "Verify database provider", Run workflow.
4. Delete the `verify` branch afterwards. Phase 2 creates the real roles and the `job` table there.

Local result (PostgreSQL 16.15, non-superuser admin): all checks pass except V-12, whose generated columns are rejected as not immutable. The trigger fallback passes.

Neon result (run #1, 6 December 2026): the server is **PostgreSQL 18.7**, not 17. 16 of 17 checks passed: V-1 to V-9, pooler, roles, migration, grants, and the job-queue tests direct and pooled. V-12 failed as it did locally; the fallback passed.

Re-running against the same branch fails at phase 2, because the `cupa_*` roles already exist. Use a fresh branch for each run.

Decisions (6 December 2026): PO-4 adopts the trigger fallback for V-12. PO-5 accepts Neon PostgreSQL 18.7 for production (DATABASE_SCHEMA.md 22).

## 9. Production roles

`.github/workflows/db-provision.yml` runs `backend/scripts/provision-roles.js`. It only runs if you choose `PRODUCTION` in the dropdown when starting it. In order, it:

1. Runs `roles.sql`. Existing roles are kept.
2. Sets new passwords for `cupa_migrate`, `cupa_api` and `cupa_worker`.
3. Migrates as `cupa_migrate`.
4. Applies every grants script in order: job, wallet, auth, monitoring, security, notifications, protective_actions.
5. Smoke-tests the runtime roles, including that `cupa_api` cannot insert lifecycle events.
6. Writes `API_DATABASE_URL` (`cupa_api`, pooled) and `WORKER_DATABASE_URL` (`cupa_worker`, direct) to Vercel Production as sensitive variables.

Release order for a commit that adds a migration (Phase 4 adds `20261208000001_continuous_monitoring`):

1. Apply the Prisma migrations as `cupa_migrate` over a direct connection, from a checkout of the release commit: `prisma migrate deploy`.
2. Apply `backend/prisma/sql/grants_monitoring.sql` as `cupa_migrate`, the table owner. It must run after the migration, and after `grants_wallet.sql`, which resets `wallet_network`.
3. Verify. `prisma migrate status` reports the database is up to date. Check the runtime roles' grants on `monitoring_run`, `monitoring_event` and the `wallet_network` columns, for example in `information_schema.table_privileges` and `information_schema.column_privileges`.
4. Only then push to `main`.

Release order for Phases 5 to 11 (branch `phase5-11-implementation`, not yet released). Twelve migrations: `20261208000002_security_assessment`, `20261208000003_notifications`, `20261208000004_protective_actions`, `20261208000005_solana_security`, `20261208000006_solana_protective_actions` `20261209000000_investigator` and `20261209000001_external_notifications` and `20261209000002_contract_analysis` `20261209000003_balance_snapshots`, `20261209000004_balance_snapshot_partial`, `20261209000005_audit_log` and `20261209000006_monitoring_event_retention`. The audit migration needs `grants_audit_log.sql` after it and before `grants_retention.sql` (`npm run provision-roles` runs them in that order). The monitoring migration needs `grants_monitoring_retention.sql` too. The two Solana migrations need no new grants: `approval.token_mint` is covered by the table-level INSERT, and it is immutable.

1. As the administrator: `GRANT cupa_event_writer TO cupa_migrate;` (or re-run `roles.sql`).
2. As `cupa_migrate`, direct connection, from a checkout of the release commit: `prisma migrate deploy`.
3. As `cupa_migrate`: `grants_security.sql`, then `grants_notifications.sql`, then `grants_protective_actions.sql`, then `grants_investigations.sql`, then `grants_external_notifications.sql`, then `grants_contract_analysis.sql`, then `grants_balance_snapshots.sql`, then `grants_retention.sql`.
4. Verify: `prisma migrate status`; the three event functions are owned by `cupa_event_writer`; `cupa_event_writer` has no CREATE on the schema; `cupa_api` has no INSERT on `protective_action_event` and no UPDATE on `protective_action.verified_at`.
5. Only then push to `main`.

Not run against production. The release also needs the worker daemon running, because assessments, notifications and verification all happen there.

Rollback for this release:

1. Application: in Vercel, promote the previous production deployment. No database step is needed for that.
2. Database: the migrations are additive (new tables, columns, enum values, constraints and functions). The previous code does not read the new objects, so they can stay in place after an application rollback. Do not drop them under load.
3. Never edit or delete rows in `protective_action_event` or `monitoring_event` to roll back. They are append-only by design.
4. A full database rollback means restoring a Neon branch from before the migration. That loses everything written since, so it needs your approval.

The `cupa_migrate` password is never stored. Each run sets a new one. Re-running also rotates the runtime passwords.

Secrets: `NEON_PROD_ADMIN_URL` (Neon `main` branch, owner role, direct) and `VERCEL_TOKEN`.

The Neon integration keeps its own `DATABASE_URL` (owner role). On Vercel the API never reads it: `src/index.js` reads only `API_DATABASE_URL`. Without it every API route answers 503 `SERVICE_NOT_CONFIGURED`. Local development still uses `DATABASE_URL`.

Tested locally (PostgreSQL 16): steps 1 to 5 passed. Production run #3 (6 December 2026, 23:57 UTC) passed every step and applied the `wallet_intelligence` and `authentication` migrations. A redeploy followed (section 6, step 4).

### Preview database

All preview deployments share one database: `cupa_preview` in the Neon project `cupa-preview`. It is a separate project from production, so it shares no data and no roles with it. Neon refuses a schema-only branch of the production project, because that project has a legacy web access role. The database starts empty and the workflow builds it from the migrations.

1. Neon: the CUPA Neon organization is managed by Vercel, so create the project in Vercel: Storage, Create Database, Neon, name `cupa-preview`, region Washington, D.C. (`us-east-1`). Do not connect it to the `cupa` project, because that would add the integration's own variables to Vercel. Then create a database `cupa_preview` in it, owned by the project owner role.
2. GitHub, Settings, Secrets and variables, Actions: add `NEON_PREVIEW_ADMIN_URL`, the owner connection string of `cupa_preview` in `cupa-preview`, direct (not pooled).
3. Actions, "Provision production database roles", Run workflow, choose `PREVIEW`. It runs the same steps as production, then writes `API_DATABASE_URL` and a new `SESSION_SECRET` to Vercel Preview. It never writes `WORKER_DATABASE_URL`, because daemons run in production only.
4. Redeploy the preview, or push to the branch.

Guards: the script refuses PREVIEW unless the database is `cupa_preview`, and refuses PRODUCTION if it is. PREVIEW never uses upsert. It updates only a Vercel variable whose target is Preview alone, and stops if the variable is shared with Production.

Preview has no provider keys and no Google sign-in, so those checks show as unavailable there. Re-run the PREVIEW workflow after a release that adds migrations.

## Production database recovery and release runbook

Written 9 December 2026 from the repository and the production health endpoints. Nothing in this section has been run against production.

### What is known

- `GET /api/health/ready` on production returns `not_ready` with `database: unavailable`. The production deployment runs `main` at `c96bf44`.
- The runtime log line for that request carries no cause, because the deployed build logs only the check result. The branch now logs a coarse cause category (`authentication_failed`, `unreachable`, `timeout`, `database_missing`, `tls_failed`, `permission_denied`, `connection_closed`, `unknown`). It never logs a message, host or credential. The category appears after the branch is deployed.
- The environment variables were not readable from this session (Vercel returned 403), so the configured values are unconfirmed.
- Hobby keeps one hour of runtime logs, so read them soon after a failing request.

### Likely causes, most probable first

1. Password rotation without a redeploy. The "Provision production database roles" workflow sets new passwords and rewrites `API_DATABASE_URL`. A running deployment keeps the old values (section 6, step 4). Category: `authentication_failed`.
2. `API_DATABASE_URL` is missing, malformed or points at the wrong branch. A missing value makes every API route answer 503 `SERVICE_NOT_CONFIGURED`, and the startup log names the missing variable. A wrong value gives `authentication_failed` or `database_missing`.
3. Neon scale-to-zero. The first query after idle can exceed the 2 second readiness limit (`DATABASE_READY_TIMEOUT_MS`). Category: `timeout`. A second request a few seconds later succeeds. If this is the cause, raise `DATABASE_READY_TIMEOUT_MS` to 8000 in Vercel.
4. The pooled host. The provisioning script writes the `-pooler` host with `pgbouncer=true&connection_limit=1`. A direct host with `pgbouncer=true` still works. A pooled host without it can fail on prepared statements. Category: `unknown` or `connection_closed`.
5. Neon compute suspended, over quota or the branch deleted. Category: `unreachable`.

The `cupa_api` role needs no table privilege for the readiness query, so a missing grant does not explain this failure. It does break the product routes (category `permission_denied` in route errors).

### Recovery procedure (read-only first)

1. Check the symptom twice, 10 seconds apart:
   `curl -s https://usecupa.vercel.app/api/health/ready`
   A pass on the second call means scale-to-zero (cause 3).
2. In the Vercel project, Settings, Environment Variables: confirm `API_DATABASE_URL` and `WORKER_DATABASE_URL` exist for Production, were last updated at the same time as the latest "Provision production database roles" run, and that the latest Production deployment is newer than that time. Do not reveal the values.
3. In the Neon console: confirm the production branch is active (not suspended), the compute is running, the `cupa_api` and `cupa_worker` roles exist, and the branch has the expected tables.
4. If the deployment is older than the variables (cause 1): Vercel, Deployments, the latest Production deployment, Redeploy. Then run step 1 again. This is the only change this procedure may need, and it needs your approval.
5. If the variables are missing or wrong: do not edit them by hand. Re-run the "Provision production database roles" workflow, which rotates the passwords and rewrites both variables, then redeploy. This needs your approval.
6. If the category is `database_missing` or `unreachable`: the branch or host is wrong. Fix it in Neon, not in the code.

Verification after any change: `/api/health/ready` returns `ready` three times in a row, `/api/v1/networks` returns 200, `/api/v1/auth/me` returns 401 when signed out, and a Google sign-in works.

### Release order for the 14 migrations the branch adds

Production has `job_queue`, `wallet_intelligence` and `authentication` (and the workflow only migrates what `main` contains). The branch adds 14 more. They must be applied before the code reaches `main`.

1. Take a Neon restore point (branch from `main` at the current time). This is the rollback.
2. Before the first migration, with the Neon owner role (`neondb_owner`, direct URL), run `GRANT cupa_event_writer TO cupa_migrate;`. Rehearsed on a Neon branch of production on 10 December 2026: without it migration 000004 fails with `must be able to SET ROLE "cupa_event_writer"`, because production roles were created before `roles.sql` gained that line. Prisma then records 000004 as failed and refuses every later migration. If that happened, after the grant mark it rolled back (`npx prisma migrate resolve --rolled-back 20261208000004_protective_actions`, or set `rolled_back_at` on that row of `_prisma_migrations`) and run `migrate deploy` again. The failed migration leaves no tables behind, because Postgres runs the file as one transaction.
3. From a checkout of this branch, with the direct (non-pooled) `cupa_migrate` URL:
   `DATABASE_URL="<cupa_migrate direct URL>" npx prisma migrate deploy`
   Expected: 14 migrations applied, in the order they sort:
   20261208000001 continuous_monitoring, 000002 security_assessment, 000003 notifications, 000004 protective_actions, 000005 solana_security, 000006 solana_protective_actions, 20261209000000 investigator, 000001 external_notifications, 000002 contract_analysis, 000003 balance_snapshots, 000004 balance_snapshot_partial, 000005 audit_log, 000006 monitoring_event_retention, 000007 scoring_v2_configuration.
4. Apply the grants files as `cupa_migrate`, in this order, each with `psql "$URL" -v ON_ERROR_STOP=1 -f <file>`:
   `grants_job`, `grants_wallet`, `grants_auth`, `grants_wallet_sign_in`, `grants_monitoring`, `grants_security`, `grants_notifications`, `grants_protective_actions`, `grants_investigations`, `grants_external_notifications`, `grants_contract_analysis`, `grants_balance_snapshots`, `grants_audit_log`, `grants_monitoring_retention`, `grants_scoring`, `grants_retention`.
   `backend/scripts/provision-roles.js` runs the same list, but also rotates passwords. Prefer the manual commands here so the running deployment keeps its passwords.
5. Verify: `SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL;` returns 17. Then merge to `main` and deploy.
6. Do not activate scoring v2 in production. The migration seeds `v1-provisional` as the active version (`scoring_activation` seq 1). Activation needs the T27 approval (D23_SCORING_AUDIT.md section K).

### What was verified locally

- All 17 migrations apply in order to an empty PostgreSQL 16 database as `cupa_migrate`. A second `prisma migrate deploy` reports no pending migrations.
- Every grants file ran twice without an error, so each is safe to re-run.
- Migration 20261208000006 drops and recreates constraints on two tables that were empty at that point. It does not touch rows.
- No migration deletes or rewrites existing rows. The only destructive statements are the constraint drops above and the guard triggers that refuse deletes and truncates on `audit_log`, `monitoring_event` (under 90 days) and `scoring_activation`.

### Not verified

- PostgreSQL 18.7 on Neon with these 14 migrations. Earlier Neon runs covered migrations through 20261208000000 only.
- The grants chain on the production branch.
- Rollback is a Neon restore point only. The migrations are not reversible one by one, and a restore loses every write after the restore point.

## Retention (D-10 pending)

Balance snapshots default to 90 days (`RETENTION_BALANCE_SNAPSHOT_DAYS` overrides). Monitoring events default to 90 days (`RETENTION_MONITORING_EVENT_DAYS`, minimum 90). A trigger refuses any retention-role delete of an event younger than 90 days, and the cleanup skips events of a wallet network with a queued or running check. Monitoring runs are never pruned. Account audit history defaults to 365 days (`RETENTION_AUDIT_LOG_DAYS`). The audit period cannot go below 365. The app refuses a lower value, and a trigger on `audit_log` refuses any delete of a row younger than 365 days, whatever the app asks. No other period is set by default. Run `npm run retention` in `backend` with `RETENTION_DATABASE_URL` (the `cupa_retention` role) for a dry run that only counts. Add `-- --apply` to delete. Set periods with `RETENTION_RATE_LIMIT_DAYS`, `RETENTION_JOB_DAYS`, `RETENTION_SESSION_DAYS`, `RETENTION_AUTH_TOKEN_DAYS`, `RETENTION_NOTIFICATION_DAYS` and `RETENTION_INVESTIGATION_DAYS`. A class with no period is kept. The role can delete from those seven tables `audit_log` and `monitoring_event`, and nothing else. Apply `grants_retention.sql` first.

## Slither runtime in the backend image

`backend/Dockerfile` is two stages. The first builds a Python 3.11 virtualenv at `/opt/slither` from `docker/slither-requirements.txt` (`slither-analyzer==0.11.6`, `solc-select==1.2.0`) with every transitive package pinned in `docker/slither-constraints.txt`. The second stage copies only the virtualenv and runs as the `node` user with `CMD ["node","src/worker.js"]`. The image is about 1.07 GB. The virtualenv is 116 MB.

Compilers are not in the image. solc-select downloads the exact compiler a contract asks for from `binaries.soliditylang.org` into the `node` user's home at run time. The worker host needs outbound HTTPS to that host and to Sourcify. Without it a run reports `compiler_unavailable`, which is an unavailable check and never a clean result.

Each Slither run is wrapped in `timeout -k 5 <wall>` and `prlimit` with a 150 second CPU limit, 3 GiB address space, 64 MiB file size and 512 open files. The child sees only PATH, HOME, proxy and CA variables. A limit hit is recorded as `analysis_timeout` or an unavailable reason.

Check the image after every build: `docker run --rm <image> node src/modules/contract-analysis/selftest.js`. It must print `10 of 10 passed`. Behind a TLS-inspecting proxy, mount the proxy CA and set `SSL_CERT_FILE` and `REQUESTS_CA_BUNDLE`. Do not pass proxy build arguments to apt.

## Scoring configuration (D-19, in progress)

The `20261209000007_scoring_v2_configuration` migration registers `v2-provisional` and records `v1-provisional` as the active version, so deploying it changes nothing for users. Activate v2 only after approval: `node scripts/scoring-config.js activate v2-provisional --by <operator> --approved-by <approver> --reason "<text>"` with the owner role connection (`DATABASE_URL` as `cupa_migrate`). Roll back with `rollback <earlier-version>` and the same flags. `list` shows the history. The worker reads the active version on every assessment. An active version unknown to the deployed code makes the assessment job fail rather than score with another version. Apply `grants_scoring.sql` after the migration (`npm run provision-roles` does).

## Worker heartbeat

`GET /api/health/worker` reads the latest finished `monitoring.schedule` job. Running means one finished in the last 5 minutes and nothing pending is overdue. After a deploy, check it. Not confirmed means the worker has never finished a scheduler job.
