# shellcheck shell=bash
# Runs once, when a node's data folder is first created (sourced by the image's
# entrypoint). Makes the accounts the cluster needs on this node. Nothing here goes
# into the binary log: every node makes its own, so a node's history holds only
# what the MES wrote.
#
#   gg_repl    replicas log in to their primary with it
#   gg_admin   the failover controller: reads replication state, promotes, repoints
#   gg_backup  the backup job
#   gg_link    read-only, for the analytics node's Spider link

docker_process_sql <<SQL
SET @@SESSION.SQL_LOG_BIN = 0;

CREATE USER IF NOT EXISTS 'gg_repl'@'%' IDENTIFIED BY '${GG_REPL_PASSWORD}';
GRANT REPLICATION SLAVE ON *.* TO 'gg_repl'@'%';

CREATE USER IF NOT EXISTS 'gg_admin'@'%' IDENTIFIED BY '${GG_ADMIN_PASSWORD}';
GRANT RELOAD, PROCESS, READ_ONLY ADMIN, CONNECTION ADMIN, BINLOG MONITOR, SLAVE MONITOR,
      REPLICATION SLAVE ADMIN, REPLICATION MASTER ADMIN ON *.* TO 'gg_admin'@'%';

CREATE USER IF NOT EXISTS 'gg_backup'@'%' IDENTIFIED BY '${GG_BACKUP_PASSWORD}';
-- (SUPER: mariadb-backup asks MyRocks for a checkpoint, which only SUPER may do.)
GRANT RELOAD, PROCESS, LOCK TABLES, BINLOG MONITOR, SLAVE MONITOR, SUPER ON *.* TO 'gg_backup'@'%';

CREATE USER IF NOT EXISTS 'gg_link'@'%' IDENTIFIED BY '${GG_LINK_PASSWORD}';
GRANT SELECT ON \`${MARIADB_DATABASE}\`.* TO 'gg_link'@'%';

-- The MES may read replication state (to choose a replica that is not behind), nothing more.
GRANT SLAVE MONITOR ON *.* TO '${MARIADB_USER}'@'%';
SQL

# The image's own set-up (making the database and the MES account) went into this
# node's binary log. Start the log again from nothing, so every node begins with the
# same empty history and replication's strict ordering has nothing to trip over.
docker_process_sql <<SQL
RESET MASTER;
SQL
