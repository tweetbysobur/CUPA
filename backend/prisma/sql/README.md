# Manual database setup scripts

These scripts are run by an operator, not by the application. They are not Prisma migrations. Run them with `psql` as a role that can create roles (for example the managed-service administrator).

| Order | Script | Run as | When |
|---|---|---|---|
| 1 | `roles.sql` | Administrator with CREATEROLE | Once per environment, before the first migration |
| 2 | `prisma migrate deploy` | `cupa_migrate` | Each release |
| 3 | `grants_job.sql` | `cupa_migrate` (table owner) | After the job queue migration |
| 4 | `grants_wallet.sql` | `cupa_migrate` (table owner) | After the wallet_intelligence migration |
| 5 | `grants_auth.sql` | `cupa_migrate` (table owner) | After the authentication migration, and after `grants_wallet.sql`, which resets `app_user` |
| 5b | `grants_wallet_sign_in.sql` | `cupa_migrate` (table owner) | After the wallet_sign_in migration and `grants_auth.sql`. Gives `cupa_api` the sign-in wallet and challenge tables |
| 6 | `grants_monitoring.sql` | `cupa_migrate` (table owner) | After the continuous_monitoring migration, and after `grants_wallet.sql`, which resets `wallet_network` |
| 7 | `grants_security.sql` | `cupa_migrate` (table owner) | After the security_assessment migration |
| 8 | `grants_notifications.sql` | `cupa_migrate` (table owner) | After the notifications migration |
| 9 | `grants_protective_actions.sql` | `cupa_migrate` (table owner) | After the protective_actions migration |
| 10 | `grants_investigations.sql` | `cupa_migrate` (table owner) | After the investigator migration |
| 11 | `grants_external_notifications.sql` | `cupa_migrate` (table owner) | After the external_notifications migration. Run before `grants_retention.sql` |
| 12 | `grants_contract_analysis.sql` | `cupa_migrate` (table owner) | After the contract_analysis migration |
| 13 | `grants_balance_snapshots.sql` | `cupa_migrate` (table owner) | After the balance_snapshots migration. Run before `grants_retention.sql` |
| 14 | `grants_audit_log.sql` | `cupa_migrate` (table owner) | After the audit_log migration. `cupa_api` and `cupa_worker` get SELECT and INSERT only. `cupa_retention` gets SELECT and DELETE. Nobody gets UPDATE or TRUNCATE |
| 14a | `grants_monitoring_retention.sql` | `cupa_migrate` (table owner) | After the monitoring_event_retention migration. `cupa_retention` gets SELECT and DELETE on `monitoring_event`. A trigger refuses deletes of events younger than 90 days |
| 14b | `grants_scoring.sql` | `cupa_migrate` (table owner) | After the scoring_v2_configuration migration. Gives the runtime roles access to `scoring_activation` and the scoring tables. Run before `grants_retention.sql` |
| 15 | `grants_retention.sql` | `cupa_migrate` (table owner) | After the external_notifications migration and its grants. Gives `cupa_retention` SELECT and DELETE on operational tables only |

Set passwords outside these scripts, for example with `\password cupa_api` in `psql`. Never commit passwords.

Covered: the section 20.3 rows for `job`, the wallet tables (`app_user`, `network`, `wallet`, `wallet_connection`, `wallet_network`), the authentication tables (`user_session`, `user_password`, `oauth_identity`, `auth_token`, `rate_limit_bucket`), the monitoring tables (`monitoring_run`, `monitoring_event`), the security tables (`evidence`, `check_definition`, `security_check`, `security_check_evidence`, `security_finding`, `scoring_version`, `scoring_category_range`, `risk_assessment`, `risk_assessment_check`), the notification tables (`notification`, `notification_preference`) the protective action tables (`wallet_ownership_challenge`, `approval`, `protective_action`, `protective_action_event`) and the investigator tables (`investigation`, `investigation_tool_call`). `backend/scripts/provision-roles.js` applies every grants script above in the order listed in its `GRANT_FILES` list.

`roles.sql` now also runs `GRANT cupa_event_writer TO cupa_migrate`. The protective_actions migration needs that membership to hand the two event-writing functions (and their helper) to `cupa_event_writer`. The migration grants `cupa_event_writer` CREATE on the schema only for the three ownership statements and revokes it straight after. On an environment where `roles.sql` already ran, run that one GRANT as the administrator before `prisma migrate deploy`. Running `roles.sql` again does the same, because existing roles are kept.

Not covered yet: every grant in the section 20.3 matrix for tables that do not exist (incidents, investigations, transaction analysis), and the `cupa_retention` grants (D-10). The ownership-transfer sequence passed locally on PostgreSQL 16 and earlier on Neon (V-11). It must still be re-verified on PostgreSQL 15 (V-3) and on the production Neon branch.
