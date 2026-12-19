# syntax=docker/dockerfile:1
# The database images of the MES.
#
#   node       one member of the replicated cluster (1 primary + 3 replicas):
#              MariaDB 11.4 with InnoDB (built in), MyRocks and Spider
#   analytics  the reporting node: the same server with ColumnStore (and Spider,
#              for the link it loads finished runs through)
#
#   docker build --target node      -t gg-db docker/db
#   docker build --target analytics -t gg-db-analytics docker/db

FROM mariadb:11.4 AS node
# hadolint ignore=DL3008
RUN apt-get update \
 && apt-get install -y --no-install-recommends mariadb-plugin-rocksdb mariadb-plugin-spider \
 && rm -rf /var/lib/apt/lists/*
COPY conf/cluster.cnf /etc/mysql/mariadb.conf.d/90-cluster.cnf
COPY --chmod=644 initdb/90-cluster-users.sh /docker-entrypoint-initdb.d/
COPY --chmod=755 backup.sh /usr/local/bin/gg-backup
HEALTHCHECK --interval=5s --timeout=5s --retries=30 --start-period=30s \
  CMD ["healthcheck.sh", "--connect", "--innodb_initialized"]

FROM mariadb:11.4 AS analytics
SHELL ["/bin/bash", "-o", "pipefail", "-c"]
# hadolint ignore=DL3008
RUN apt-get update \
 && apt-get install -y --no-install-recommends mariadb-plugin-columnstore mariadb-plugin-spider \
 && rm -rf /var/lib/apt/lists/* \
 # ColumnStore's scripts still call the old client name.
 && ln -s /usr/bin/mariadb /usr/bin/mysql \
 # Its functions (mcssystemready, ...) are normally made by a systemd-era installer: keep the SQL (minus the shell escaping of its backticks), run it at first start.
 && sed -n '/<<EOD/,/^EOD/p' /usr/sbin/install_mcs_mysql.sh | sed '1d;$d; s/\\`/`/g' > /docker-entrypoint-initdb.d/00-columnstore.sql
COPY conf/analytics.cnf /etc/mysql/mariadb.conf.d/90-analytics.cnf
COPY --chmod=644 initdb/20-analytics-users.sh /docker-entrypoint-initdb.d/
COPY --chmod=755 analytics-entrypoint.sh /usr/local/bin/analytics-entrypoint.sh
VOLUME /var/lib/columnstore
ENTRYPOINT ["analytics-entrypoint.sh"]
CMD ["mariadbd"]
HEALTHCHECK --interval=5s --timeout=5s --retries=60 --start-period=60s \
  CMD ["healthcheck.sh", "--connect", "--innodb_initialized"]
