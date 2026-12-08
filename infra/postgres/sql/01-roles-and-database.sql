-- Run by bootstrap.sh on the `postgres` database, as the superuser, once per
-- service database. Idempotent: creates what is missing, re-applies the rest.
--
-- psql variables (set by bootstrap.sh with -v):
--   db, owner, runtime        database and role names
-- Environment (read with \getenv, never passed as arguments):
--   DB_OWNER_PASSWORD, DB_RUNTIME_PASSWORD

\getenv owner_pw DB_OWNER_PASSWORD
\getenv runtime_pw DB_RUNTIME_PASSWORD

-- Roles: <db>_owner runs the migrations (DDL), <db>_runtime is the app's.
SELECT format('CREATE ROLE %I', :'owner')
  WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = :'owner') \gexec
SELECT format('CREATE ROLE %I', :'runtime')
  WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = :'runtime') \gexec
ALTER ROLE :"owner" WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD :'owner_pw';
ALTER ROLE :"runtime" WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD :'runtime_pw';

-- Database, owned by <db>_owner. Only its own roles may connect (ADR-0004).
SELECT format('CREATE DATABASE %I OWNER %I', :'db', :'owner')
  WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = :'db') \gexec
ALTER DATABASE :"db" OWNER TO :"owner";
REVOKE ALL ON DATABASE :"db" FROM PUBLIC;
GRANT CONNECT ON DATABASE :"db" TO :"runtime";
