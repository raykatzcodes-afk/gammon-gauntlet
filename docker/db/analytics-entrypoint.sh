#!/bin/bash
# Starts ColumnStore's own processes (the packages expect systemd to), then hands
# over to the MariaDB image's entrypoint, which starts the SQL server as usual.
set -eu

mkdir -p /var/log/mariadb/columnstore/install /tmp/columnstore_tmp_files /dev/shm
chown -R mysql:mysql /var/log/mariadb /var/lib/columnstore /tmp/columnstore_tmp_files /etc/columnstore

as_mysql() { MALLOC_CONF='' gosu mysql "$@"; }

# Shared memory left by a container that was killed would stop the processes starting.
as_mysql clearShm > /dev/null 2>&1 || true
# Loads the saved block map; on a new data folder there is none yet, and it says so and fails.
/usr/bin/mcs-loadbrm.py || echo "ColumnStore: no saved block map yet (first start)"
as_mysql workernode DBRM_Worker1
as_mysql controllernode
sleep 1
as_mysql PrimProc
sleep 1
as_mysql WriteEngineServer
as_mysql DMLProc
as_mysql DDLProc
# Makes ColumnStore's system catalog the first time; says so and does nothing after that.
as_mysql dbbuilder 7 > /var/log/mariadb/columnstore/install/dbbuilder.log 2>&1 || true
echo "ColumnStore processes started: $(pgrep -l 'workernode|controllernode|PrimProc|WriteEngineServ|DMLProc|DDLProc' | awk '{print $2}' | tr '\n' ' ')"

exec docker-entrypoint.sh "$@"
