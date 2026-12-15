#!/usr/bin/env bash
# Smoke test of the Docker Compose stack (#24, ADR-0012).
# Builds and starts the stack, checks routing, headers and isolation with curl,
# then stops it. Usage: scripts/compose-smoke.sh [--keep]
#   --keep  leave the stack running afterwards
set -euo pipefail

cd "$(dirname "$0")/.."

# The Mikoshi file: it is the deployed one and has no socket or bind mount to check.
export COMPOSE_FILE="${COMPOSE_FILE:-compose.mikoshi.yaml}"

keep=false
[[ "${1:-}" == "--keep" ]] && keep=true

# Same defaults as the compose files; .env overrides them when present.
if [[ -f .env ]]; then
  set -a
  # shellcheck disable=SC1091
  source .env
  set +a
fi
http="http://localhost:${HTTP_PORT:-80}"
https="https://localhost:${HTTPS_PORT:-443}"
internal="http://127.0.0.1:${TRAEFIK_DASHBOARD_PORT:-8080}"

failures=0
pass() { printf '  ok    %s\n' "$1"; }
fail() { printf '  FAIL  %s\n' "$1"; failures=$((failures + 1)); }
check() { # check <description> <command...>
  local desc=$1
  shift
  if "$@" >/dev/null 2>&1; then pass "$desc"; else fail "$desc"; fi
}
status() { curl -sk -o /dev/null -w '%{http_code}' "$1"; }
headers() { curl -skI "$1"; }
body() { curl -sk "$1"; }

echo "Static checks"
nvmrc=$(tr -d '[:space:]v' <.nvmrc)
dockerfile_node=$(sed -n 's/^ARG NODE_VERSION=//p' apps/web/Dockerfile)
check "apps/web/Dockerfile NODE_VERSION ($dockerfile_node) matches .nvmrc ($nvmrc)" \
  test "$dockerfile_node" = "$nvmrc"
core_node=$(sed -n 's/^ARG NODE_VERSION=//p' apps/core/Dockerfile)
check "apps/core/Dockerfile NODE_VERSION ($core_node) matches .nvmrc ($nvmrc)" \
  test "$core_node" = "$nvmrc"

echo "Starting the stack"
if ! $keep; then trap 'docker compose down >/dev/null 2>&1' EXIT; fi
# `up --wait` counts a one-shot service that exited 0 as a failure: start the
# long-running services with --wait, then the one-shots, and check their exit code.
one_shots=(db-bootstrap broker-bootstrap android-builder)
mapfile -t long_running < <(docker compose config --services | grep -vxF -f <(printf '%s\n' "${one_shots[@]}"))
up_log=$(mktemp)
if ! docker compose up --build --wait --quiet-pull "${long_running[@]}" >"$up_log" 2>&1 ||
  ! docker compose up --detach --build --quiet-pull "${one_shots[@]}" >>"$up_log" 2>&1 ||
  ! docker compose wait "${one_shots[@]}" >>"$up_log" 2>&1; then
  cat "$up_log"
  echo "docker compose up failed"
  exit 1
fi
rm -f "$up_log"

echo "Routing"
check "/ returns 200" test "$(status "$http/")" = 200
check "https / returns 200 (self-signed)" test "$(status "$https/")" = 200
check "deep link /workflows/42 returns the SPA" \
  grep -q 'id="app"' <<<"$(body "$http/workflows/42")"
asset=$(body "$http/" | grep -o '/assets/[^"]*\.js' | head -n 1 || true)
check "hashed asset $asset is cached as immutable" \
  grep -qi 'immutable' <<<"$(headers "$http$asset")"
check "missing asset returns 404" test "$(status "$http/assets/missing.js")" = 404
check "missing asset is not cached as immutable" \
  bash -c '! grep -qi immutable <<<"$1"' _ "$(headers "$http/assets/missing.js")"

check "android-builder exited 0 and /download/android serves the APK" \
  grep -q 'application/vnd.android.package-archive' <<<"$(headers "$http/download/android")"

check "/api/ping reaches core through Traefik" \
  grep -q '"status":"ok"' <<<"$(body "$http/api/ping")"
check "/api/health reports every dependency up (SYS-HEALTH)" \
  grep -q '^{"status":"ok"' <<<"$(body "$http/api/health")"
check "/api/unknown is a core 404, not the SPA" \
  bash -c '[[ $(curl -sk -o /dev/null -w "%{http_code}" "$1") == 404 ]] && ! curl -sk "$1" | grep -q "id=\"app\""' _ "$http/api/unknown"

check "core-migrate applied the migrations and exited 0" \
  grep -q '^0$' <<<"$(docker compose ps -a --format '{{.ExitCode}}' core-migrate)"
check "core logged its seven modules as registered" \
  test "$(docker compose logs --no-log-prefix core | grep -c 'module registered')" = 7

echo "Headers"
root_headers=$(headers "$http/")
check "Content-Security-Policy set by the web image" grep -qi '^content-security-policy:' <<<"$root_headers"
check "X-Frame-Options set by Traefik (file middlewares loaded)" grep -qi '^x-frame-options: DENY' <<<"$root_headers"
check "X-Content-Type-Options: nosniff" grep -qi '^x-content-type-options: nosniff' <<<"$root_headers"

echo "Isolation"
check "Traefik ping answers on the internal port" grep -q OK <<<"$(body "$internal/ping")"
check "dashboard port is bound to loopback only" \
  grep -q '^127.0.0.1:' <<<"$(docker compose port traefik 8080)"
check "public /dashboard/ is the SPA, not Traefik" grep -q 'id="app"' <<<"$(body "$http/dashboard/")"
for svc in web core postgres rabbitmq; do
  check "$svc publishes no host port" bash -c '! grep -q -- "->" <<<"$1"' _ \
    "$(docker compose ps "$svc" --format '{{.Ports}}')"
done
check "Traefik has no Docker socket" \
  bash -c '! docker compose exec -T traefik test -e /var/run/docker.sock'
check "no service mounts a host path or the Docker socket" \
  bash -c '! docker compose config | grep -q "type: bind"'

echo "Database"
psql_as() { # psql_as <role> <password> <db>: connects over TCP from inside the postgres container
  docker compose exec -T -e PGPASSWORD="$2" postgres psql -h 127.0.0.1 -U "$1" -d "$3" -Atqc 'select 1'
}
check "db-bootstrap created the identity database, owned by identity_owner" \
  grep -qx identity_owner <<<"$(docker compose exec -T postgres psql -U postgres -Atqc \
    "select pg_get_userbyid(datdba) from pg_database where datname = 'identity'")"
check "identity_runtime connects to identity" \
  psql_as identity_runtime "${IDENTITY_DB_RUNTIME_PASSWORD:-}" identity
check "identity_runtime cannot connect to credentials" \
  bash -c '! "$@"' _ docker compose exec -T -e PGPASSWORD="${IDENTITY_DB_RUNTIME_PASSWORD:-}" postgres \
  psql -h 127.0.0.1 -U identity_runtime -d credentials -Atqc 'select 1'
check "Traefik cannot reach PostgreSQL (data network only)" \
  bash -c '! docker compose exec -T traefik wget -q -T 2 -O- http://postgres:5432'

echo "Broker"
rabbitmqctl() { docker compose exec -T rabbitmq rabbitmqctl -q "$@"; }
check "broker-bootstrap provisioned the broker and exited 0" \
  grep -q '^0$' <<<"$(docker compose ps -a --format '{{.ExitCode}}' broker-bootstrap)"
check "broker-bootstrap is idempotent (second run exits 0)" \
  docker compose run --rm --no-deps broker-bootstrap
check "guest cannot log in" bash -c '! docker compose exec -T rabbitmq rabbitmqctl -q authenticate_user guest guest'
core_perms=$(rabbitmqctl list_user_permissions -p area core 2>/dev/null || true)
check "core reads its own queues, configures nothing" \
  grep -qF $'^$\t^amq\\.default$\t^(amq\\.rabbitmq\\.reply-to|core\\.catalog|core\\.engine|core\\.credentials)$' <<<"$core_perms"
queues=$(rabbitmqctl list_queues -p area name policy)
for q in core.catalog core.engine core.credentials; do
  check "$q has 3 retry queues and a bounded DLQ" bash -c \
    '[[ $(grep -cE "^$1\\.(retry\\.[123]|dlq)\s+$1\\." <<<"$2") == 4 ]]' _ "$q" "$queues"
done

echo "Access log"
curl -s -o /dev/null "$http/callback?code=SMOKE-SECRET-CODE" || true
sleep 1
traefik_logs=$(docker compose logs --no-log-prefix traefik)
web_logs=$(docker compose logs --no-log-prefix web)
# Guard against a vacuous pass: access logs must be on for the next checks to mean anything.
check "Traefik access log is written" grep -q '"DownstreamStatus"' <<<"$traefik_logs"
check "web access log is written" grep -q '"GET /callback HTTP' <<<"$web_logs"
check "query string (OAuth code) is not logged by Traefik" \
  bash -c '! grep -q SMOKE-SECRET-CODE <<<"$1"' _ "$traefik_logs"
check "query string (OAuth code) is not logged by the web server" \
  bash -c '! grep -q SMOKE-SECRET-CODE <<<"$1"' _ "$web_logs"

echo
if ((failures > 0)); then
  echo "$failures check(s) failed"
  exit 1
fi
echo "All checks passed"
