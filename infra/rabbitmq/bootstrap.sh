#!/bin/sh
# Provisions RabbitMQ for AREA (ADR-0008), on every `docker compose up`, through
# the management HTTP API. Idempotent: users, permissions, queues and policies
# are created or re-applied; nothing is ever deleted except the `guest` user.
#
#   vhost        $BROKER_VHOST (default area)
#   per user     one broker user per service, with
#                  configure  none: services never declare anything
#                  write      the default exchange only (publish by queue name)
#                  read       its own work queues and direct reply-to
#   per queue    <q>                  durable work queue; a message rejected
#                                     without requeue (no handler, oversized)
#                                     dead-letters to <q>.dlq
#                <q>.retry.1..n      no consumer; a TTL then a dead-letter route
#                                     back to <q> (one per retry delay)
#                <q>.dlq             dead-letter queue, bounded (max length, TTL)
#
# TTLs, dead-letter routes and bounds are policies, not queue arguments, so a
# changed value is applied by running this again, with no queue to delete.
#
# Environment:
#   RABBITMQ_API                  management API base URL (default http://rabbitmq:15672)
#   RABBITMQ_ADMIN_USER           administrator (default area-admin)
#   RABBITMQ_ADMIN_PASSWORD
#   AREA_BROKER_USERS             service users to provision, space separated
#                                 (kebab-case, e.g. `core connector-github`)
#   <USER>_BROKER_PASSWORD        one per user, <USER> = name in upper snake case
#   <USER>_BROKER_QUEUES          its work queues, space separated (e.g. core.engine)
#   BROKER_RETRY_DELAYS_MS        one delay per retry, in ms (default 1000 5000 25000)
#   BROKER_DLQ_MAX_LENGTH         messages kept per DLQ, oldest dropped (default 10000)
#   BROKER_DLQ_TTL_MS             how long a dead letter is kept (default 7 days)
#
# Secrets never appear in command arguments: curl reads the admin credentials
# from a config file in /tmp and the request bodies from stdin.
set -eu

API=${RABBITMQ_API:-http://rabbitmq:15672}
ADMIN=${RABBITMQ_ADMIN_USER:-area-admin}
: "${RABBITMQ_ADMIN_PASSWORD:?RABBITMQ_ADMIN_PASSWORD is required}"
: "${AREA_BROKER_USERS:?AREA_BROKER_USERS is empty}"
VHOST=${BROKER_VHOST:-area}
RETRY_DELAYS=${BROKER_RETRY_DELAYS_MS:-1000 5000 25000}
DLQ_MAX_LENGTH=${BROKER_DLQ_MAX_LENGTH:-10000}
DLQ_TTL=${BROKER_DLQ_TTL_MS:-604800000}

fail() { echo "broker-bootstrap: $*" >&2; exit 1; }

is_uint() { case $1 in '' | *[!0-9]*) return 1 ;; *) return 0 ;; esac; }
for n in $RETRY_DELAYS $DLQ_MAX_LENGTH $DLQ_TTL; do
  is_uint "$n" || fail "'$n' is not a whole number of milliseconds or messages"
done
[ -n "$RETRY_DELAYS" ] || fail "BROKER_RETRY_DELAYS_MS is empty"

# JSON string body (without quotes): escapes backslashes and double quotes.
json() { printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g'; }
# Anchored regex matching exactly one name: dots escaped.
exact() { printf '%s' "$1" | sed 's/\./\\./g'; }

CURLRC=$(mktemp)
trap 'rm -f "$CURLRC" /tmp/broker-bootstrap.out' EXIT
printf 'user = "%s:%s"\n' "$(json "$ADMIN")" "$(json "$RABBITMQ_ADMIN_PASSWORD")" >"$CURLRC"

# api <method> <path> [body]: fails on any status but 2xx (and 404 for DELETE).
api() {
  code=$(printf '%s' "${3:-}" | curl -sS -K "$CURLRC" -X "$1" \
    -H 'content-type: application/json' --data-binary @- \
    -o /tmp/broker-bootstrap.out -w '%{http_code}' "$API$2") || fail "$1 $2: no answer"
  case $code in
    2??) ;;
    404) [ "$1" = DELETE ] || fail "$1 $2: HTTP $code $(cat /tmp/broker-bootstrap.out)" ;;
    *) fail "$1 $2: HTTP $code $(cat /tmp/broker-bootstrap.out)" ;;
  esac
}

# The broker is healthy before this runs, but the API can lag behind AMQP.
tries=0
until curl -fsS -K "$CURLRC" -o /dev/null "$API/api/overview" 2>/dev/null; do
  tries=$((tries + 1))
  [ "$tries" -lt 30 ] || fail "management API at $API not reachable"
  sleep 2
done

api PUT "/api/vhosts/$VHOST" '{"description":"AREA messaging (ADR-0008)"}'
api PUT "/api/permissions/$VHOST/$ADMIN" '{"configure":".*","write":".*","read":".*"}'
api DELETE /api/users/guest

# policy <queue> <definition>: applies to that queue only.
policy() {
  api PUT "/api/policies/$VHOST/$1" \
    "{\"pattern\":\"^$(json "$(exact "$1")")\$\",\"apply-to\":\"queues\",\"priority\":10,\"definition\":$2}"
}

for user in $AREA_BROKER_USERS; do
  printf '%s' "$user" | grep -Eq '^[a-z][a-z0-9]*(-[a-z0-9]+)*$' ||
    fail "invalid user name '$user' (kebab-case)"
  upper=$(printf '%s' "$user" | tr 'a-z-' 'A-Z_')
  # $upper is validated above, so eval only ever reads a variable.
  eval "password=\${${upper}_BROKER_PASSWORD:-}"
  eval "queues=\${${upper}_BROKER_QUEUES:-}"
  [ -n "$password" ] || fail "${upper}_BROKER_PASSWORD is required"
  [ -n "$queues" ] || fail "${upper}_BROKER_QUEUES is required"

  api PUT "/api/users/$user" "{\"password\":\"$(json "$password")\",\"tags\":\"\"}"

  read_re=''
  for q in $queues; do
    printf '%s' "$q" | grep -Eq '^[a-z][a-z0-9-]*(\.[a-z0-9-]+)*$' ||
      fail "invalid queue name '$q'"
    case $q in *.retry.* | *.dlq) fail "'$q' is a reserved queue name" ;; esac

    api PUT "/api/queues/$VHOST/$q" '{"durable":true,"auto_delete":false,"arguments":{}}'
    policy "$q" "{\"dead-letter-exchange\":\"\",\"dead-letter-routing-key\":\"$q.dlq\"}"
    n=0
    for delay in $RETRY_DELAYS; do
      n=$((n + 1))
      api PUT "/api/queues/$VHOST/$q.retry.$n" '{"durable":true,"auto_delete":false,"arguments":{}}'
      policy "$q.retry.$n" \
        "{\"message-ttl\":$delay,\"dead-letter-exchange\":\"\",\"dead-letter-routing-key\":\"$q\"}"
    done
    api PUT "/api/queues/$VHOST/$q.dlq" '{"durable":true,"auto_delete":false,"arguments":{}}'
    policy "$q.dlq" "{\"max-length\":$DLQ_MAX_LENGTH,\"overflow\":\"drop-head\",\"message-ttl\":$DLQ_TTL}"

    read_re="$read_re|$(exact "$q")"
  done

  read_re="^(amq\\.rabbitmq\\.reply-to${read_re})\$"
  api PUT "/api/permissions/$VHOST/$user" \
    "{\"configure\":\"^\$\",\"write\":\"^amq\\\\.default\$\",\"read\":\"$(json "$read_re")\"}"

  echo "broker-bootstrap: $user ready ($queues, $n retries, dlq)"
done
