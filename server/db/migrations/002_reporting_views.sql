-- Reporting views. The dashboard reads these, and so can Power BI or any
-- other BI tool: point it at the database and import the v_* views.

CREATE OR REPLACE VIEW v_step_yield AS
SELECT
  floor,
  MAX(opponent)                                       AS opponent,
  COUNT(*)                                            AS attempts,
  SUM(result = 'PASS')                                AS passes,
  ROUND(100 * SUM(result = 'PASS') / COUNT(*), 1)     AS yield_pct
FROM step_results
GROUP BY floor;

CREATE OR REPLACE VIEW v_loss_pareto AS
SELECT loss_code, COUNT(*) AS failures
FROM step_results
WHERE result = 'FAIL' AND loss_code IS NOT NULL
GROUP BY loss_code;

CREATE OR REPLACE VIEW v_first_pass_yield AS
SELECT
  COUNT(*)                                            AS first_attempts,
  SUM(result = 'PASS')                                AS first_passes,
  ROUND(100 * SUM(result = 'PASS') / NULLIF(COUNT(*), 0), 1) AS fpy_pct
FROM step_results
WHERE attempt = 1;

CREATE OR REPLACE VIEW v_relic_clear_rate AS
SELECT
  r.relic,
  COUNT(*)                                            AS lots,
  SUM(l.status = 'CLEARED')                           AS cleared,
  ROUND(100 * SUM(l.status = 'CLEARED') / COUNT(*), 1) AS clear_rate_pct
FROM lot_relics r
JOIN lots l ON l.run_id = r.run_id
GROUP BY r.relic;

CREATE OR REPLACE VIEW v_daily_output AS
SELECT
  DATE(ended_at)                                      AS day,
  SUM(status = 'CLEARED')                             AS cleared,
  SUM(status = 'SCRAPPED')                            AS scrapped
FROM lots
WHERE ended_at IS NOT NULL
GROUP BY DATE(ended_at);
