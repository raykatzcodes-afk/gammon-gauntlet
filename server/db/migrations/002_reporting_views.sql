-- Reporting views. The dashboard reads these, and so can Power BI or any
-- other BI tool: point it at the database and import the v_* views.

-- Every set goes through every station, so each station saw all sets started.
CREATE OR REPLACE VIEW v_station_yield AS
SELECT
  d.station,
  t.sets,
  SUM(d.count)                                          AS defects,
  ROUND(100 * (t.sets - SUM(d.count)) / t.sets, 1)      AS yield_pct
FROM lot_defects d
CROSS JOIN (SELECT SUM(sets) AS sets FROM lots) t
GROUP BY d.station, t.sets;

CREATE OR REPLACE VIEW v_defect_pareto AS
SELECT code, station, SUM(count) AS defects
FROM lot_defects
GROUP BY code, station;

CREATE OR REPLACE VIEW v_line_yield AS
SELECT
  COUNT(*)                                                    AS lots,
  SUM(sets)                                                   AS sets_started,
  SUM(good + reworked)                                        AS sets_shipped,
  ROUND(100 * SUM(good) / NULLIF(SUM(sets), 0), 1)            AS first_pass_yield_pct,
  ROUND(100 * SUM(good + reworked) / NULLIF(SUM(sets), 0), 1) AS line_yield_pct,
  ROUND(100 * SUM(escapes) / NULLIF(SUM(sets), 0), 1)         AS escape_pct
FROM lots;

CREATE OR REPLACE VIEW v_lot_failure AS
SELECT
  run_id, lot_no, completed_at,
  ROUND(100 * (scrapped + escapes) / sets, 1)                 AS failure_pct
FROM lots;

CREATE OR REPLACE VIEW v_kaizen_effect AS
SELECT
  k.kaizen,
  COUNT(*)                                                    AS runs,
  ROUND(AVG(r.lots), 1)                                       AS avg_lots
FROM run_kaizens k
JOIN runs r ON r.run_id = k.run_id
WHERE r.status <> 'RUNNING'
GROUP BY k.kaizen;

CREATE OR REPLACE VIEW v_high_scores AS
SELECT run_id, source, tool_id, status, upgrade_levels, lots, shipped, capital, started_at, ended_at
FROM runs
WHERE status <> 'RUNNING';

CREATE OR REPLACE VIEW v_daily_output AS
SELECT
  DATE(completed_at)                                          AS day,
  SUM(good + reworked)                                        AS shipped,
  SUM(scrapped)                                               AS scrapped,
  SUM(escapes)                                                AS returns
FROM lots
GROUP BY DATE(completed_at);
