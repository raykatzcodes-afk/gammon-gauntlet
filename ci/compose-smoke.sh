#!/bin/sh
# Smoke test of the whole factory in Docker Compose: the front end, the backend (MES),
# the database cluster (1 primary + 3 backups, failover controller, backups), the
# analytics node and LINES headless lines. POSIX sh, so it runs in the docker:cli
# image (no bash).
#
#   LINES=3 ci/compose-smoke.sh            lines reach the MES over HSMS, lots land in MariaDB
#   LINES=2 ci/compose-smoke.sh restart    ...and survive an MES restart: data persists,
#                                          lines reconnect and still take S2F41 commands
#
# IMAGE=name:tag runs a prebuilt backend image (docker load'ed) instead of building it;
# the front end and database images are always built here.
# (Killing the primary database is its own test: server/db/cluster/failover.docker.test.ts.)
set -eu

MODE="${1:-smoke}"
LINES="${LINES:-2}"
PROJECT="${COMPOSE_PROJECT_NAME:-ggsmoke}"
OVERRIDE=""

if [ -n "${IMAGE:-}" ]; then
  OVERRIDE="$(mktemp)"
  # Every service that runs the backend image with its own command.
  printf 'services:\n' > "$OVERRIDE"
  for service in backend line db-failover db-analytics-loader shared-init; do
    printf '  %s:\n    image: %s\n    pull_policy: never\n' "$service" "$IMAGE" >> "$OVERRIDE"
  done
fi

dc() {
  if [ -n "$OVERRIDE" ]; then
    docker compose -p "$PROJECT" -f docker-compose.yml -f "$OVERRIDE" "$@"
  else
    docker compose -p "$PROJECT" -f docker-compose.yml "$@"
  fi
}

cleanup() {
  status=$?
  dc ps -a || true
  dc logs --no-color --timestamps > compose.log 2>&1 || true
  tail -n 80 compose.log || true
  dc down -v --remove-orphans > /dev/null 2>&1 || true
  [ -n "$OVERRIDE" ] && rm -f "$OVERRIDE"
  exit "$status"
}
trap cleanup EXIT

# Runs a JS snippet with Node inside the backend (MES) container (fetch to its own API):
# avoids depending on where Docker publishes ports (localhost, dind, ...).
in_mes() {
  dc exec -T backend node --input-type=module -e "$1"
}

# Polls until the snippet exits 0 or the time runs out.
until_ok() {
  what="$1"; limit="$2"; script="$3"
  i=0
  until in_mes "$script" 2> /dev/null; do
    i=$((i + 2))
    if [ "$i" -ge "$limit" ]; then
      echo "timed out after ${limit}s waiting for $what" >&2
      in_mes "$script" || true
      return 1
    fi
    sleep 2
  done
  echo "ok: $what"
}

HEALTH="const r = await fetch('http://localhost:8080/api/health'); process.exit(r.ok ? 0 : 1);"

# Every line online with its own tool id, at least one run each, lots in the MES.
lines_reporting() {
  cat << EOF
const d = await (await fetch('http://localhost:8080/api/dashboard')).json();
const online = d.equipment.filter((e) => e.state === 'ONLINE');
const ids = new Set(online.map((e) => e.toolId));
console.log(JSON.stringify({ online: online.length, ids: [...ids], runs: d.kpis.runsStarted, lots: d.kpis.lotsCompleted }));
const ok = online.length === $LINES && ids.size === $LINES && online.every((e) => e.runs >= 1) && d.kpis.lotsCompleted >= $LINES * 3 && d.kpis.lotsCompleted >= ${1:-0};
process.exit(ok ? 0 : 1);
EOF
}

dc config --quiet
# The shared folder is ours before Docker can make it root's (finding F-021).
mkdir -p shared/default/logs shared/default/backups
if [ -n "$OVERRIDE" ]; then
  dc build frontend db-1 db-analytics
  dc up -d --no-build --scale line="$LINES"
else
  dc up -d --build --scale line="$LINES"
fi

until_ok "MES health" 120 "$HEALTH"
until_ok "$LINES line(s) reporting lots over HSMS" 180 "$(lines_reporting)"

# The image runs as the unprivileged node user and stores the data in the MariaDB cluster.
# shellcheck disable=SC2016 # expands inside the container, not here
dc exec -T backend sh -c 'test "$(id -un)" = node'
dc logs backend | grep -q 'MES data in MariaDB (cluster of 4'

# The front end serves the game and passes /api on to the backend.
dc exec -T frontend wget -q -O - http://127.0.0.1:8080/ | grep -q '<div id="root">'
dc exec -T frontend wget -q -O - http://127.0.0.1:8080/api/health | grep -q '"ok":true'
echo 'ok: front end serves the game and reaches the backend'

# One primary, three backups copying from it, and the event log in MyRocks.
dc logs db-failover | grep -q '\[db-failover\] primary '
[ "$(dc logs db-failover | grep -c '\[db-failover\] following .*"reason":"bootstrap"')" -eq 3 ]
dc logs backend | grep -q 'moved run_events from InnoDB to ROCKSDB'
echo 'ok: database cluster has a primary and three backups; run_events is in MyRocks'

# Finished runs reach the ColumnStore copy through the Spider link.
i=0
until dc logs db-analytics-loader | grep -q '\[db-analytics\] loaded '; do
  i=$((i + 2))
  if [ "$i" -ge 120 ]; then
    echo 'timed out waiting for runs to be loaded into ColumnStore' >&2
    exit 1
  fi
  sleep 2
done
echo 'ok: finished runs loaded into ColumnStore over Spider'

if [ "$MODE" = restart ]; then
  LOTS="$(in_mes "const d = await (await fetch('http://localhost:8080/api/dashboard')).json(); console.log(d.kpis.lotsCompleted);")"
  echo "lots before restart: $LOTS"
  MIGRATED="$(dc logs backend | grep -c 'migrated 0' || true)"
  dc restart backend
  until_ok "MES health after restart" 120 "$HEALTH"
  # Migrations must be a no-op on restart and the data must still be there.
  until_ok "lines back online, $LOTS+ lots kept" 120 "$(lines_reporting "$LOTS")"
  # (Counted before and after: the number of migration files changes, a restart must not add to it. F-020.)
  if [ "$(dc logs backend | grep -c 'migrated 0' || true)" != "$MIGRATED" ]; then
    echo 'migrations ran again on restart' >&2
    exit 1
  fi
  # Remote command to a reconnected line: S2F41 START 1 run.
  in_mes "
const d = await (await fetch('http://localhost:8080/api/dashboard')).json();
const id = d.equipment.find((e) => e.state === 'ONLINE').toolId;
const r = await (await fetch('http://localhost:8080/api/tools/' + id + '/START?runs=1', { method: 'POST' })).json();
console.log(id, JSON.stringify(r));
process.exit(r.hcack === 0 ? 0 : 1);"
  echo "ok: S2F41 START accepted after restart"
fi

echo "compose $MODE OK with $LINES line(s)"
