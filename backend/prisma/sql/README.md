# Manual database setup scripts

These scripts are run by an operator, not by the application. They are not Prisma migrations. Run them with `psql` as a role that can create roles (for example the managed-service administrator).

| Order | Script | Run as | When |
|---|---|---|---|
| 1 | `roles.sql` | Administrator with CREATEROLE | Once per environment, before the first migration |
| 2 | `prisma migrate deploy` | `cupa_migrate` | Each release |
| 3 | `grants_job.sql` | `cupa_migrate` (table owner) | After the job queue migration |
| 4 | `grants_wallet.sql` | `cupa_migrate` (table owner) | After the wallet_intelligence migration |
| 5 | `grants_auth.sql` | `cupa_migrate` (table owner) | After the authentication migration, and after `grants_wallet.sql`, which resets `app_user` |
| 6 | `grants_monitoring.sql` | `cupa_migrate` (table owner) | After the continuous_monitoring migration, and after `grants_wallet.sql`, which resets `wallet_network` |

Set passwords outside these scripts, for example with `\password cupa_api` in `psql`. Never commit passwords.

Covered: the section 20.3 rows for `job`, the wallet tables (`app_user`, `network`, `wallet`, `wallet_connection`, `wallet_network`) the authentication tables (`user_session`, `user_password`, `oauth_identity`, `auth_token`, `rate_limit_bucket`) and the monitoring tables (`monitoring_run`, `monitoring_event`). `backend/scripts/provision-roles.js` applies scripts 3 to 6 in order.

Not covered yet, because the tables do not exist: the `cupa_event_writer` ownership transfer and trigger creation (DATABASE_SCHEMA.md 20.2), every other grant in the section 20.3 matrix, and the `cupa_retention` grants (D-10). The ownership-transfer sequence passed on Neon (V-11) but must still be re-verified on PostgreSQL 15 (V-3).
