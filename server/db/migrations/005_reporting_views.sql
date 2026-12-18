-- Every reporting view, as it stands now, in one file.
--
-- The views used to be defined in 002 and then redefined piecemeal in 003 and
-- 004, so re-running 002 by hand (it is all CREATE OR REPLACE, and safe to
-- re-run) silently put back the old v_station_yield and v_high_scores and left
-- v_product_output missing (finding F-012). From here on, THIS is the file to
-- re-run by hand, and the next change to any view goes into a new
-- NNN_reporting_views.sql that again holds all of them
-- (server/db/schema.test.ts checks the newest one is complete).

-- Each station saw the sets of the lots that went down a route with it on.
CREATE OR REPLACE VIEW v_station_yield AS
SELECT
  s.station,
  s.sets,
  COALESCE(d.defects, 0)                                                     AS defects,
  ROUND(100 * GREATEST(s.sets - COALESCE(d.defects, 0), 0) / s.sets, 1)      AS yield_pct
FROM (
  SELECT rs.station, SUM(l.sets) AS sets
  FROM run_stations rs
  JOIN lots l ON l.run_id = rs.run_id AND l.route_no = rs.route_no
  GROUP BY rs.station
) s
LEFT JOIN (
  SELECT station, SUM(count) AS defects FROM lot_defects GROUP BY station
) d ON d.station = s.station;

-- Defects by cause and station.
CREATE OR REPLACE VIEW v_defect_pareto AS
SELECT code, station, SUM(count) AS defects
FROM lot_defects
GROUP BY code, station;

-- The whole line: lots, sets, first-pass and line yield, escapes.
CREATE OR REPLACE VIEW v_line_yield AS
SELECT
  COUNT(*)                                                    AS lots,
  SUM(sets)                                                   AS sets_started,
  SUM(good + reworked)                                        AS sets_shipped,
  ROUND(100 * SUM(good) / NULLIF(SUM(sets), 0), 1)            AS first_pass_yield_pct,
  ROUND(100 * SUM(good + reworked) / NULLIF(SUM(sets), 0), 1) AS line_yield_pct,
  ROUND(100 * SUM(escapes) / NULLIF(SUM(sets), 0), 1)         AS escape_pct
FROM lots;

-- Failure rate of each lot (week), for the control chart.
CREATE OR REPLACE VIEW v_lot_failure AS
SELECT
  run_id, lot_no, completed_at,
  ROUND(100 * (scrapped + escapes) / sets, 1)                 AS failure_pct
FROM lots;

-- How long runs lasted when they picked each upgrade card.
CREATE OR REPLACE VIEW v_kaizen_effect AS
SELECT
  k.kaizen,
  COUNT(*)                                                    AS runs,
  ROUND(AVG(r.lots), 1)                                       AS avg_lots
FROM run_kaizens k
JOIN runs r ON r.run_id = k.run_id
WHERE r.status <> 'RUNNING'
GROUP BY k.kaizen;

-- Output by product.
CREATE OR REPLACE VIEW v_product_output AS
SELECT
  product,
  COUNT(*)      AS runs,
  SUM(shipped)  AS sets_shipped,
  SUM(capital)  AS capital
FROM runs
GROUP BY product;

-- Finished runs, for the high-score table.
CREATE OR REPLACE VIEW v_high_scores AS
SELECT run_id, source, tool_id, status, product, upgrade_levels, lots, shipped, capital, started_at, ended_at
FROM runs
WHERE status <> 'RUNNING';

-- Sets shipped, scrapped and returned each day.
CREATE OR REPLACE VIEW v_daily_output AS
SELECT
  DATE(completed_at)                                          AS day,
  SUM(good + reworked)                                        AS shipped,
  SUM(scrapped)                                               AS scrapped,
  SUM(escapes)                                                AS returns
FROM lots
GROUP BY DATE(completed_at);
