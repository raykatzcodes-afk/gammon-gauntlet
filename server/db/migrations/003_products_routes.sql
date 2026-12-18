-- Products and routes: a run builds one product (classic, smart, tracker,
-- milspec, autonomous) down a route of stations that depends on the product
-- and on the stations the plant has bought. Station yield is judged on the
-- sets that actually went through each station.

ALTER TABLE runs ADD COLUMN product VARCHAR(16) NOT NULL DEFAULT 'classic' AFTER upgrade_levels;
ALTER TABLE runs ADD KEY idx_runs_product (product);

-- Station ids grew past 8 characters (GASKTEST, SELFPLAY...).
ALTER TABLE lot_defects MODIFY station VARCHAR(16) NOT NULL;

CREATE TABLE run_stations (
  run_id  VARCHAR(40)       NOT NULL,
  seq     SMALLINT UNSIGNED NOT NULL,
  station VARCHAR(16)       NOT NULL,
  PRIMARY KEY (run_id, station),
  KEY idx_run_stations_station (station),
  CONSTRAINT fk_station_run FOREIGN KEY (run_id) REFERENCES runs (run_id) ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;

-- Runs recorded before this went down the classic seven-station line.
INSERT INTO run_stations (run_id, seq, station)
SELECT r.run_id, s.seq, s.station
FROM runs r
CROSS JOIN (
  SELECT 1 AS seq, 'SOURCE' AS station UNION ALL SELECT 2, 'CNC' UNION ALL SELECT 3, 'CARVE' UNION ALL
  SELECT 4, 'FINISH' UNION ALL SELECT 5, 'ASSY' UNION ALL SELECT 6, 'TEST' UNION ALL SELECT 7, 'PACK'
) s;

-- Each station saw the sets of the lots whose run had it on the route.
CREATE OR REPLACE VIEW v_station_yield AS
SELECT
  s.station,
  s.sets,
  COALESCE(d.defects, 0)                                                     AS defects,
  ROUND(100 * GREATEST(s.sets - COALESCE(d.defects, 0), 0) / s.sets, 1)      AS yield_pct
FROM (
  SELECT rs.station, SUM(l.sets) AS sets
  FROM run_stations rs
  JOIN lots l ON l.run_id = rs.run_id
  GROUP BY rs.station
) s
LEFT JOIN (
  SELECT station, SUM(count) AS defects FROM lot_defects GROUP BY station
) d ON d.station = s.station;

CREATE OR REPLACE VIEW v_product_output AS
SELECT
  product,
  COUNT(*)      AS runs,
  SUM(shipped)  AS sets_shipped,
  SUM(capital)  AS capital
FROM runs
GROUP BY product;

CREATE OR REPLACE VIEW v_high_scores AS
SELECT run_id, source, tool_id, status, product, upgrade_levels, lots, shipped, capital, started_at, ended_at
FROM runs
WHERE status <> 'RUNNING';
