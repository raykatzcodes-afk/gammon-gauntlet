-- One result row for every finished run, and a log of every event the MES was sent.
--
-- run_results: the outcome of a run in one row, written once when the run ends and
-- never changed. Reports, the analytics node (ColumnStore) and the soak tests read
-- runs from here, so they do not have to add up the lots themselves.
--   stack = the Docker stack that recorded it (one stack for each test run), '' outside Docker.
--
-- run_events: every event exactly as it arrived, in arrival order. Append-only and
-- write-heavy, so where the server has MyRocks the MES moves this table to it at
-- start-up (server/db/engines.ts); it is created as InnoDB so the schema loads on
-- any MariaDB or MySQL. Its key columns are latin1_bin because MyRocks only
-- indexes binary-collated text (run ids are plain ASCII).

CREATE TABLE run_results (
  result_id      BIGINT UNSIGNED   NOT NULL AUTO_INCREMENT,
  run_id         VARCHAR(40)       NOT NULL,
  stack          VARCHAR(40)       NOT NULL DEFAULT '',
  source         ENUM('web', 'tool') NOT NULL,
  tool_id        VARCHAR(16)       NULL,
  product        VARCHAR(16)       NOT NULL,
  seed           INT UNSIGNED      NOT NULL,
  upgrade_levels SMALLINT UNSIGNED NOT NULL,
  outcome        ENUM('QUALITY_HOLD', 'STOPPED') NOT NULL,
  lots           SMALLINT UNSIGNED NOT NULL,
  sets_started   INT UNSIGNED      NOT NULL,
  good           INT UNSIGNED      NOT NULL,
  reworked       INT UNSIGNED      NOT NULL,
  scrapped       INT UNSIGNED      NOT NULL,
  escapes        INT UNSIGNED      NOT NULL,
  shipped        INT UNSIGNED      NOT NULL,
  capital        INT UNSIGNED      NOT NULL,
  defects        INT UNSIGNED      NOT NULL,
  line_yield_pct DECIMAL(5, 1)     NOT NULL,
  duration_ms    BIGINT UNSIGNED   NOT NULL,
  started_at     DATETIME(3)       NOT NULL,
  ended_at       DATETIME(3)       NOT NULL,
  recorded_at    DATETIME(3)       NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (result_id),
  -- One result for a run: a line that resends its run end cannot make a second one.
  UNIQUE KEY uq_results_run (run_id),
  KEY idx_results_ended (ended_at),
  KEY idx_results_stack (stack, ended_at),
  KEY idx_results_product (product)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;

CREATE TABLE run_events (
  event_id    BIGINT UNSIGNED   NOT NULL AUTO_INCREMENT,
  run_id      VARCHAR(40)       CHARACTER SET latin1 COLLATE latin1_bin NOT NULL,
  event_type  VARCHAR(16)       CHARACTER SET latin1 COLLATE latin1_bin NOT NULL,
  lot_no      SMALLINT UNSIGNED NULL,
  event_at    DATETIME(3)       NOT NULL,
  received_at DATETIME(3)       NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  payload     TEXT              NOT NULL,
  PRIMARY KEY (event_id),
  KEY idx_events_run (run_id, event_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;

-- Runs that ended before this table existed get their result now.
INSERT INTO run_results
  (run_id, source, tool_id, product, seed, upgrade_levels, outcome, lots, sets_started, good, reworked, scrapped, escapes,
   shipped, capital, defects, line_yield_pct, duration_ms, started_at, ended_at)
SELECT
  r.run_id, r.source, r.tool_id, r.product, r.seed, r.upgrade_levels, r.status, r.lots,
  COALESCE(l.sets, 0), COALESCE(l.good, 0), COALESCE(l.reworked, 0), COALESCE(l.scrapped, 0), COALESCE(l.escapes, 0),
  r.shipped, r.capital, COALESCE(d.defects, 0),
  CASE WHEN COALESCE(l.sets, 0) = 0 THEN 0 ELSE ROUND(100 * (l.good + l.reworked) / l.sets, 1) END,
  GREATEST(0, TIMESTAMPDIFF(SECOND, r.started_at, COALESCE(r.ended_at, r.started_at))) * 1000,
  r.started_at, COALESCE(r.ended_at, r.started_at)
FROM runs r
LEFT JOIN (
  SELECT run_id, SUM(sets) AS sets, SUM(good) AS good, SUM(reworked) AS reworked, SUM(scrapped) AS scrapped, SUM(escapes) AS escapes
  FROM lots GROUP BY run_id
) l ON l.run_id = r.run_id
LEFT JOIN (
  SELECT run_id, SUM(count) AS defects FROM lot_defects GROUP BY run_id
) d ON d.run_id = r.run_id
WHERE r.status <> 'RUNNING';
