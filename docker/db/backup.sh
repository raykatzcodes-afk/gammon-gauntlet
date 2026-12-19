#!/bin/bash
# gg-backup: periodic copies of one database node, and the way back from one.
# Runs in its own container beside the node, with the node's data volume mounted
# at /var/lib/mysql (docker-compose.yml: db-backup-2, -3 and -4, one for each backup node).
#
#   gg-backup loop                 a copy every BACKUP_INTERVAL_S seconds (the container's job)
#   gg-backup once                 one copy now
#   gg-backup list                 the copies there are
#   gg-backup restore [file|latest]  put a copy back into the data volume; the node must be
#                                  stopped. Started again, it rejoins the cluster as a replica
#                                  and fetches what it missed since the copy.
#
# A copy is a physical backup (mariadb-backup: InnoDB files and a MyRocks checkpoint,
# taken while the node runs), prepared so it is known to be consistent, then packed
# into one file: /shared/backups/<node>/<UTC time>.tar.gz, with its checksum and the
# GTID position it was taken at in <node>/backups.jsonl. The newest BACKUP_KEEP are kept.
#
#   BACKUP_NODE        the node to copy (its host name)
#   BACKUP_INTERVAL_S  seconds between copies (default 900)
#   BACKUP_OFFSET_S    wait this long before the first, so the nodes do not all copy at once (default 0)
#   BACKUP_KEEP        copies to keep for each node (default 4)
#   BACKUP_USER / BACKUP_PASSWORD   the gg_backup account
#   SHARED_DIR         default /shared (backups/ and logs/ inside it)
set -u

NODE="${BACKUP_NODE:?BACKUP_NODE is not set}"
INTERVAL="${BACKUP_INTERVAL_S:-900}"
OFFSET="${BACKUP_OFFSET_S:-0}"
KEEP="${BACKUP_KEEP:-4}"
SHARED="${SHARED_DIR:-/shared}"
DEST="$SHARED/backups/$NODE"
LOGS="$SHARED/logs"
WORK=/tmp/gg-backup
export MYSQL_PWD="${BACKUP_PASSWORD:-}"
USER_NAME="${BACKUP_USER:-gg_backup}"

mkdir -p "$DEST" "$LOGS"

# One JSON line to the log (and the console). Extra fields are passed ready-made: '"file":"x","bytes":1'.
log() {
  kind="$1"; fields="${2:-}"
  line="{\"t\":\"$(date -u +%Y-%m-%dT%H:%M:%S.%3NZ)\",\"src\":\"db-backup\",\"kind\":\"$kind\",\"node\":\"$NODE\"${fields:+,$fields}}"
  echo "$line"
  echo "$line" >> "$LOGS/db-backup-$(date -u +%Y-%m-%d).jsonl" 2> /dev/null || true
}

# A string made safe to sit inside JSON quotes.
json() { printf '%s' "$1" | tr -d '\000-\037' | sed 's/\\/\\\\/g; s/"/\\"/g'; }

# The copies of this node, one path a line (their names sort by time).
copies() { find "$DEST" -maxdepth 1 -name '*.tar.gz' 2> /dev/null; }

sql() { mariadb -h "$NODE" -u "$USER_NAME" -N -B --connect-timeout=5 -e "$1" 2> /dev/null; }

once() {
  started=$(date +%s)
  state="$(sql "SELECT IF(@@global.read_only, 'replica', 'primary'), @@gtid_current_pos")" || { log backup_skipped '"reason":"the node does not answer"'; return 1; }
  role="$(printf '%s' "$state" | cut -f1)"; gtid="$(printf '%s' "$state" | cut -f2)"
  stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  file="$DEST/$stamp.tar.gz"
  log backup_started "\"role\":\"$role\",\"gtid\":\"$gtid\",\"file\":\"$(json "$file")\""

  rm -rf "$WORK"; mkdir -p "$WORK/data"
  if ! mariadb-backup --backup --host="$NODE" --user="$USER_NAME" --datadir=/var/lib/mysql --target-dir="$WORK/data" > "$WORK/backup.log" 2>&1; then
    log backup_failed "\"step\":\"copy\",\"error\":\"$(json "$(grep -iE 'error|fatal' "$WORK/backup.log" | tail -1)")\""
    return 1
  fi
  # Prepare = apply the changes made while the copy ran. A copy that prepares is a copy that restores.
  if ! mariadb-backup --prepare --target-dir="$WORK/data" > "$WORK/prepare.log" 2>&1; then
    log backup_failed "\"step\":\"prepare\",\"error\":\"$(json "$(grep -iE 'error|fatal' "$WORK/prepare.log" | tail -1)")\""
    return 1
  fi
  taken_at="$(cat "$WORK/data/mariadb_backup_binlog_info" "$WORK/data/xtrabackup_binlog_info" 2> /dev/null | head -1 | awk '{print $3}')"
  if ! tar -C "$WORK/data" -czf "$file.part" . || ! mv "$file.part" "$file"; then
    rm -f "$file.part"
    log backup_failed '"step":"pack","error":"could not write the file to the shared folder"'
    return 1
  fi
  bytes=$(stat -c %s "$file"); sum="$(sha256sum "$file" | cut -d' ' -f1)"
  rm -rf "$WORK"
  fields="\"file\":\"$(json "$file")\",\"bytes\":$bytes,\"sha256\":\"$sum\",\"role\":\"$role\",\"gtid\":\"${taken_at:-$gtid}\",\"seconds\":$(( $(date +%s) - started )),\"verified\":\"prepared\""
  log backup_done "$fields"
  echo "{\"t\":\"$(date -u +%Y-%m-%dT%H:%M:%SZ)\",\"node\":\"$NODE\",$fields}" >> "$DEST/backups.jsonl"

  # Keep the newest $KEEP.
  copies | sort -r | tail -n +"$((KEEP + 1))" | while read -r old; do
    rm -f "$old" && log backup_pruned "\"file\":\"$(json "$old")\",\"keep\":$KEEP"
  done
}

restore() {
  want="${1:-latest}"
  if [ "$want" = latest ]; then file="$(copies | sort | tail -1)"; else file="$want"; [ -f "$file" ] || file="$DEST/$want"; fi
  [ -f "$file" ] || { log restore_failed "\"error\":\"no backup file ($(json "$want"))\""; return 1; }
  if sql 'SELECT 1' > /dev/null; then
    log restore_failed '"error":"the node is running: stop it first (docker compose stop <node>)"'
    return 1
  fi
  started=$(date +%s)
  log restore_started "\"file\":\"$(json "$file")\""
  # Empty the data folder (the volume itself stays), unpack the prepared copy, give it to the server's user.
  find /var/lib/mysql -mindepth 1 -delete
  if ! tar -C /var/lib/mysql -xzf "$file"; then log restore_failed '"error":"could not unpack the file"'; return 1; fi
  chown -R mysql:mysql /var/lib/mysql
  log restore_done "\"file\":\"$(json "$file")\",\"seconds\":$(( $(date +%s) - started )),\"next\":\"start the node: the failover controller makes it a replica and it fetches what it missed\""
}

case "${1:-loop}" in
  once) once ;;
  list) ls -l "$DEST"/*.tar.gz 2> /dev/null || echo "no backups of $NODE yet"; tail -n "$KEEP" "$DEST/backups.jsonl" 2> /dev/null ;;
  restore) restore "${2:-latest}" ;;
  loop)
    log backup_schedule "\"everySeconds\":$INTERVAL,\"firstAfterSeconds\":$OFFSET,\"keep\":$KEEP,\"dir\":\"$(json "$DEST")\""
    trap 'log backup_stopped; exit 0' TERM INT
    sleep "$OFFSET" & wait $!
    while true; do
      once
      sleep "$INTERVAL" & wait $!
    done ;;
  *) echo "usage: gg-backup loop | once | list | restore [file|latest]" >&2; exit 2 ;;
esac
