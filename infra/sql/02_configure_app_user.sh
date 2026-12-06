#!/usr/bin/env bash
set -euo pipefail

# Configure runtime role name & password from Docker Compose environment
# without embedding credentials inside checked-in SQL files.
APP_USER="${APP_DB_USER:-app_user}"
APP_PASS="${APP_DB_PASSWORD:-changeme_app_user}"

psql -v ON_ERROR_STOP=1 --username "${POSTGRES_USER:-migrator}" --dbname "${POSTGRES_DB:-synaprule}" \
  -v app_user="$APP_USER" -v app_pass="$APP_PASS" <<'EOSQL'
SELECT set_config('synaprule.init_app_user', :'app_user', false);
SELECT set_config('synaprule.init_app_pass', :'app_pass', false);

DO $$
DECLARE
  v_user text := current_setting('synaprule.init_app_user');
  v_pass text := current_setting('synaprule.init_app_pass');
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = v_user) THEN
    EXECUTE format(
      'CREATE ROLE %I WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS PASSWORD %L',
      v_user,
      v_pass
    );
  ELSE
    EXECUTE format(
      'ALTER ROLE %I WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS PASSWORD %L',
      v_user,
      v_pass
    );
  END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO :"app_user";
EOSQL
