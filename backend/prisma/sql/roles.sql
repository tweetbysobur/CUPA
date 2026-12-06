-- CUPA database roles (DATABASE_SCHEMA.md 20, 20.2, 20.3).
-- Run once per environment as an administrator with CREATEROLE.
-- Passwords are set separately and never stored in this file.
\set ON_ERROR_STOP on

-- Trusted migration principal. Owns all application objects. Never used at runtime.
CREATE ROLE cupa_migrate LOGIN NOSUPERUSER NOCREATEROLE NOREPLICATION NOBYPASSRLS;

-- Runtime roles. Not owners, not superusers, no CREATE on any schema.
CREATE ROLE cupa_api       LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE cupa_worker    LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE cupa_retention LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;

-- Dedicated event writer. NOLOGIN, member of nothing; no runtime role is a member of it.
CREATE ROLE cupa_event_writer NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;

-- Schema: owned by cupa_migrate; runtime roles get USAGE only.
-- Replace "public" if a dedicated application schema is chosen.
ALTER SCHEMA public OWNER TO cupa_migrate;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO cupa_api, cupa_worker, cupa_retention, cupa_event_writer;

-- No future function is executable by PUBLIC (DATABASE_SCHEMA.md 20.2).
ALTER DEFAULT PRIVILEGES FOR ROLE cupa_migrate REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
