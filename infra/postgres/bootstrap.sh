#!/bin/sh
# Creates one database and two roles per service (ADR-0004, ADR-0005), on every
# `docker compose up`. Idempotent: existing databases and roles are kept, their
# passwords and grants are re-applied.
#
#   <db>          owned by <db>_owner; CONNECT revoked from PUBLIC
#   <db>_owner    owns the database: DDL, used only by the migrate job
#   <db>_runtime  used by the app: CONNECT + SELECT/INSERT/UPDATE/DELETE on the
#                 tables <db>_owner creates in schema public (default privileges)
#
# Environment:
#   AREA_DATABASES                 database names, space separated (snake_case)
#   <DB>_DB_OWNER_PASSWORD         one pair per database, <DB> = name in upper case
#   <DB>_DB_RUNTIME_PASSWORD
#   PGHOST, PGPORT, PGUSER, PGPASSWORD   superuser connection (libpq)
#
# A database removed from AREA_DATABASES is left in place, never dropped.
# Passwords travel through the environment only, never as command arguments.
set -eu

: "${AREA_DATABASES:?AREA_DATABASES is empty}"

psql_q() { psql -X -q -v ON_ERROR_STOP=1 "$@"; }

for db in $AREA_DATABASES; do
  case $db in
    [a-z]*) ;;
    *) echo "bootstrap: invalid database name '$db'" >&2; exit 1 ;;
  esac
  if printf '%s' "$db" | grep -q '[^a-z0-9_]'; then
    echo "bootstrap: invalid database name '$db' (use a-z, 0-9, _)" >&2
    exit 1
  fi
  upper=$(printf '%s' "$db" | tr '[:lower:]' '[:upper:]')

  # $upper is validated above, so eval only ever reads a variable.
  eval "DB_OWNER_PASSWORD=\${${upper}_DB_OWNER_PASSWORD:-}"
  eval "DB_RUNTIME_PASSWORD=\${${upper}_DB_RUNTIME_PASSWORD:-}"
  if [ -z "$DB_OWNER_PASSWORD" ] || [ -z "$DB_RUNTIME_PASSWORD" ]; then
    echo "bootstrap: ${upper}_DB_OWNER_PASSWORD and ${upper}_DB_RUNTIME_PASSWORD are required" >&2
    exit 1
  fi
  export DB_OWNER_PASSWORD DB_RUNTIME_PASSWORD

  psql_q -d postgres -v db="$db" -v owner="${db}_owner" -v runtime="${db}_runtime" <<'SQL'
\getenv owner_pw DB_OWNER_PASSWORD
\getenv runtime_pw DB_RUNTIME_PASSWORD
SELECT format('CREATE ROLE %I', :'owner')
  WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = :'owner') \gexec
SELECT format('CREATE ROLE %I', :'runtime')
  WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = :'runtime') \gexec
ALTER ROLE :"owner" WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD :'owner_pw';
ALTER ROLE :"runtime" WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD :'runtime_pw';
SELECT format('CREATE DATABASE %I OWNER %I', :'db', :'owner')
  WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = :'db') \gexec
ALTER DATABASE :"db" OWNER TO :"owner";
REVOKE ALL ON DATABASE :"db" FROM PUBLIC;
GRANT CONNECT ON DATABASE :"db" TO :"runtime";
SQL

  psql_q -d "$db" -v owner="${db}_owner" -v runtime="${db}_runtime" <<'SQL'
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO :"runtime";
ALTER DEFAULT PRIVILEGES FOR ROLE :"owner" IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO :"runtime";
ALTER DEFAULT PRIVILEGES FOR ROLE :"owner" IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO :"runtime";
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO :"runtime";
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO :"runtime";
SQL

  echo "bootstrap: $db ready (${db}_owner, ${db}_runtime)"
done
