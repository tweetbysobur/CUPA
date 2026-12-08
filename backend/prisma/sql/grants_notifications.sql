-- Grants for in-app notifications (Phase 10). Run as cupa_migrate after the
-- notifications migration. Idempotent.
-- The worker writes notifications. The API reads them, marks them read and
-- manages the user's preferences. Nobody can delete a notification.
\set ON_ERROR_STOP on

REVOKE ALL ON TABLE notification, notification_preference FROM PUBLIC, cupa_api, cupa_worker;

GRANT SELECT ON TABLE notification TO cupa_api;
GRANT UPDATE (read_at) ON TABLE notification TO cupa_api;
GRANT SELECT, INSERT ON TABLE notification_preference TO cupa_api;
GRANT UPDATE (enabled, settings, updated_at) ON TABLE notification_preference TO cupa_api;

GRANT SELECT, INSERT ON TABLE notification TO cupa_worker;
GRANT SELECT ON TABLE notification_preference TO cupa_worker;
