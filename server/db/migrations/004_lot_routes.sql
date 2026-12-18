-- A run's route can change from one lot to the next: the board material is
-- picked every week (walnut is kiln-dried and glued up, polymer is compounded
-- and moulded...) and stations can be bought while a run is going. A run now
-- has numbered routes; each lot says which one it went down, so station yield
-- still counts only the sets that passed through each station.

ALTER TABLE run_stations
  ADD COLUMN route_no SMALLINT UNSIGNED NOT NULL DEFAULT 1 AFTER run_id,
  DROP PRIMARY KEY,
  ADD PRIMARY KEY (run_id, route_no, station);

ALTER TABLE lots ADD COLUMN route_no SMALLINT UNSIGNED NOT NULL DEFAULT 1 AFTER lot_no;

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
