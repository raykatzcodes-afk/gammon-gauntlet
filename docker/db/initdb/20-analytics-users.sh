# shellcheck shell=bash
# Runs once on the analytics node (sourced by the image's entrypoint).
#   gg_admin  the analytics loader (server/db/analytics/): makes the tables and loads them
#   the MARIADB_USER account may read the reporting database (BI tools log in with it)

docker_process_sql <<SQL
CREATE DATABASE IF NOT EXISTS mes_analytics;
CREATE USER IF NOT EXISTS 'gg_admin'@'%' IDENTIFIED BY '${GG_ADMIN_PASSWORD}';
GRANT ALL PRIVILEGES ON mes_analytics.* TO 'gg_admin'@'%';
GRANT PROCESS, RELOAD, FEDERATED ADMIN ON *.* TO 'gg_admin'@'%';
GRANT SELECT ON mes_analytics.* TO '${MARIADB_USER}'@'%';
SQL
