#!/bin/sh
# Smoke test of the whole factory in Docker Compose: MariaDB + the MES + LINES
# headless lines. POSIX sh, so it runs in the docker:cli image (no bash).
#
#   LINES=3 ci/compose-smoke.sh            lines reach the MES over HSMS, lots land in MariaDB
#   LINES=2 ci/compose-smoke.sh restart    ...and survive an MES restart: data persists,
#                                          lines reconnect and still take S2F41 commands
#
# IMAGE=name:tag runs a prebuilt image (docker load'ed) instead of building.
set -eu

MODE="${1:-smoke}"
LINES="${LINES:-2}"
PROJECT="${COMPOSE_PROJECT_NAME:-ggsmoke}"
OVERRIDE=""

if [ -n "${IMAGE:-}" ]; then
  OVERRIDE="$(mktemp)"
  printf 'services:\n  mes:\n    image: %s\n    pull_policy: never\n  line:\n    image: %s\n    pull_policy: never\n' "$IMAGE" "$IMAGE" > "$OVERRIDE"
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

# Runs a JS snippet with Node inside the MES container (fetch to its own API):
# avoids depending on where Docker publishes ports (localhost, dind, ...).
in_mes() {
  dc exec -T mes node --input-type=module -e "$1"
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
if [ -n "$OVERRIDE" ]; then
  dc up -d --no-build --scale line="$LINES"
else
  dc up -d --build --scale line="$LINES"
fi

until_ok "MES health" 120 "$HEALTH"
until_ok "$LINES line(s) reporting lots over HSMS" 180 "$(lines_reporting)"

# The image runs as the unprivileged node user and stores the data in MariaDB.
# shellcheck disable=SC2016 # expands inside the container, not here
dc exec -T mes sh -c 'test "$(id -un)" = node'
dc logs mes | grep -q 'MES data in MariaDB'

if [ "$MODE" = restart ]; then
  LOTS="$(in_mes "const d = await (await fetch('http://localhost:8080/api/dashboard')).json(); console.log(d.kpis.lotsCompleted);")"
  echo "lots before restart: $LOTS"
  dc restart mes
  until_ok "MES health after restart" 120 "$HEALTH"
  # Migrations must be a no-op on restart and the data must still be there.
  until_ok "lines back online, $LOTS+ lots kept" 120 "$(lines_reporting "$LOTS")"
  if dc logs mes | grep -c 'migrated 00' | grep -qv '^2$'; then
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
