-- =============================================================================
-- SynapRule PostgreSQL Initialization (pgvector, migrator & app_user roles)
-- Executed automatically by Docker entrypoint on fresh DB creation, or manually
-- by a privileged DBA / superuser prior to running Prisma migrations.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Ensure schema owner / migration role exists (in Docker, POSTGRES_USER=migrator)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'migrator') THEN
    CREATE ROLE migrator WITH LOGIN NOCREATEDB NOCREATEROLE BYPASSRLS;
  END IF;
END
$$;

-- 2. Ensure non-owner, non-superuser runtime API role exists (enforces FORCE RLS)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_user') THEN
    CREATE ROLE app_user WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
  ELSE
    ALTER ROLE app_user WITH NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
  END IF;
END
$$;

-- 3. Restrict public schema creation to owner/migrator and allow runtime USAGE
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO app_user;
GRANT USAGE, CREATE ON SCHEMA public TO migrator;

-- 4. Default sequence privileges for future objects created by migrator
ALTER DEFAULT PRIVILEGES FOR ROLE migrator IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO app_user;
