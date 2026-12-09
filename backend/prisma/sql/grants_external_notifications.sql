-- Grants for email and Telegram delivery. Run as cupa_migrate after the external_notifications
-- migration. Idempotent.
-- The worker queues and settles deliveries. The API reads delivery state, creates link codes,
-- links and unlinks a chat. Nobody can delete a delivery.
\set ON_ERROR_STOP on

REVOKE ALL ON TABLE notification_delivery, telegram_link, telegram_link_code FROM PUBLIC, cupa_api, cupa_worker;

GRANT SELECT ON TABLE notification_delivery TO cupa_api;
GRANT SELECT, INSERT ON TABLE notification_delivery TO cupa_worker;
GRANT UPDATE (status, attempts, last_error, sent_at) ON TABLE notification_delivery TO cupa_worker;

GRANT SELECT, INSERT, DELETE ON TABLE telegram_link TO cupa_api;
GRANT SELECT ON TABLE telegram_link TO cupa_worker;

GRANT SELECT, INSERT ON TABLE telegram_link_code TO cupa_api;
GRANT UPDATE (used_at) ON TABLE telegram_link_code TO cupa_api;

-- Retention: finished deliveries and used or expired link codes.
GRANT SELECT, DELETE ON TABLE notification_delivery, telegram_link_code TO cupa_retention;
