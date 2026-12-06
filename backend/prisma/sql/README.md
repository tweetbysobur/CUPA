# Manual database setup scripts

These scripts are run by an operator, not by the application. They are not Prisma migrations. Run them with `psql` as a role that can create roles (for example the managed-service administrator).

| Order | Script | Run as | When |
|---|---|---|---|
| 1 | `roles.sql` | Administrator with CREATEROLE | Once per environment, before the first migration |
| 2 | `prisma migrate deploy` | `cupa_migrate` | Each release |
| 3 | `grants_job.sql` | `cupa_migrate` (table owner) | After the job queue migration |
| 4 | `grants_wallet.sql` | `cupa_migrate` (table owner) | After the wallet_intelligence migration |
| 5 | `grants_auth.sql` | `cupa_migrate` (table owner) | After the authentication migration, and after `grants_wallet.sql`, which resets `app_user` |

Set passwords outside these scripts, for example with `\password cupa_api` in `psql`. Never commit passwords.

Not covered yet, because the tables do not exist: the `cupa_event_writer` ownership transfer and trigger creation (DATABASE_SCHEMA.md 20.2), and every grant in the section 20.3 matrix except the `job` row. The ownership-transfer sequence must be re-verified on PostgreSQL 15 and on the chosen host first (V-3, V-11).
