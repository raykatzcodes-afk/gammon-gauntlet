-- The detail of a run: what the plant was made of, how every week went station by
-- station and dollar by dollar, what was bought and repaired, and how the run was
-- graded (src/telemetry/detail.ts). Until now the MES kept only each week's four
-- outcome counts, its profit and its defect codes.
--
-- Twelve tables, one row shape each, written by server/mes/detailTables.ts (rowsOf)
-- and read by the dashboard's analytics (ROWSETS in the same file). Every table has
-- a natural key and is written with INSERT IGNORE, so an event that is sent twice
-- changes nothing. None has a foreign key: the detail of a week can arrive for a
-- run the MES never saw start, and it is still worth keeping.
--
-- Money is in whole dollars unless the column says cents. _x10 is a percentage
-- times 10, _pm is per mille, _ppm is per million.

-- One row for each week of a run: its money, staffing, limits and line.
CREATE TABLE lot_details (
  run_id           VARCHAR(40)       NOT NULL,
  lot_no           SMALLINT UNSIGNED NOT NULL,
  product          VARCHAR(16)       NOT NULL,
  material         VARCHAR(16)       NOT NULL,
  sets             SMALLINT UNSIGNED NOT NULL,
  good             SMALLINT UNSIGNED NOT NULL,
  reworked         SMALLINT UNSIGNED NOT NULL,
  scrapped         SMALLINT UNSIGNED NOT NULL,
  escapes          SMALLINT UNSIGNED NOT NULL,
  false_fails      SMALLINT UNSIGNED NOT NULL,  -- good sets a test station failed
  faults           SMALLINT UNSIGNED NOT NULL,  -- sets that picked up any fault
  sales            INT UNSIGNED      NOT NULL,
  warranty         INT UNSIGNED      NOT NULL,
  materials_cost   INT UNSIGNED      NOT NULL,
  wages            INT UNSIGNED      NOT NULL,
  capital          INT               NOT NULL,  -- sales - warranty - materials - wages
  price            INT UNSIGNED      NOT NULL,  -- what a shipped set sold for
  unit_cost_cents  INT UNSIGNED      NOT NULL,  -- parts and materials of one set
  return_cost      INT UNSIGNED      NOT NULL,
  failure_x10      SMALLINT UNSIGNED NOT NULL,  -- this week's scrapped + returned
  rolling_x10      SMALLINT UNSIGNED NOT NULL,  -- the same over the last three weeks: what the shutdown rule watches
  warn_x10         SMALLINT UNSIGNED NOT NULL,
  shutdown_x10     SMALLINT UNSIGNED NOT NULL,
  warned           TINYINT UNSIGNED  NOT NULL,
  tripped          TINYINT UNSIGNED  NOT NULL,  -- this week shut the line down
  staff_need       SMALLINT UNSIGNED NOT NULL,
  staff_workers    SMALLINT UNSIGNED NOT NULL,
  staff_on_site    SMALLINT UNSIGNED NOT NULL,
  pay_operators    INT UNSIGNED      NOT NULL,
  pay_crew         INT UNSIGNED      NOT NULL,
  pay_robots       INT UNSIGNED      NOT NULL,
  tp_base          SMALLINT UNSIGNED NOT NULL,  -- the base lot, then each factor on it
  tp_material_pm   INT UNSIGNED      NOT NULL,
  tp_automation_pm INT UNSIGNED      NOT NULL,
  tp_staffing_pm   INT UNSIGNED      NOT NULL,
  tp_events_pm     INT UNSIGNED      NOT NULL,
  tp_giga_pm       INT UNSIGNED      NOT NULL,
  rework_pm        SMALLINT UNSIGNED NOT NULL,
  detect_boost_pm  SMALLINT          NOT NULL,
  events_active    TINYINT UNSIGNED  NOT NULL,
  news             VARCHAR(24)       NOT NULL,  -- the event announced for next week, '' = none
  route_len        SMALLINT UNSIGNED NOT NULL,
  tests_on_line    SMALLINT UNSIGNED NOT NULL,
  wear_sum         INT UNSIGNED      NOT NULL,  -- weeks of wear over every station on the line
  serviced         SMALLINT UNSIGNED NOT NULL,  -- repairs and services the servicers did after the week
  completed_at     DATETIME(3)       NOT NULL,
  PRIMARY KEY (run_id, lot_no),
  KEY idx_details_completed (completed_at),
  KEY idx_details_material (material),
  KEY idx_details_product (product)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;

-- Every station on the line in every week: how worn it was and what it did.
CREATE TABLE lot_stations (
  run_id      VARCHAR(40)       NOT NULL,
  lot_no      SMALLINT UNSIGNED NOT NULL,
  station     VARCHAR(16)       NOT NULL,
  kind        VARCHAR(8)        NOT NULL,       -- process, test or aid
  material    VARCHAR(16)       NOT NULL,
  sets        SMALLINT UNSIGNED NOT NULL,
  wear_weeks  SMALLINT UNSIGNED NOT NULL,
  rate_ppm    INT UNSIGNED      NOT NULL,       -- its chance of a defect (a test: of failing a good set) for each set
  mk          TINYINT UNSIGNED  NOT NULL,
  defects     SMALLINT UNSIGNED NOT NULL,       -- defects it made
  caught      SMALLINT UNSIGNED NOT NULL,       -- defects it caught
  false_fails SMALLINT UNSIGNED NOT NULL,
  escapes     SMALLINT UNSIGNED NOT NULL,       -- of its defects: reached a customer
  scrapped    SMALLINT UNSIGNED NOT NULL,       -- of its defects: scrapped
  PRIMARY KEY (run_id, lot_no, station),
  KEY idx_lot_stations_station (station)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;

-- Where each fault was made, what caught it ('' = nothing: a customer found it) and how the set ended.
CREATE TABLE lot_flow (
  run_id    VARCHAR(40)       NOT NULL,
  lot_no    SMALLINT UNSIGNED NOT NULL,
  made_at   VARCHAR(16)       NOT NULL,
  code      VARCHAR(24)       NOT NULL,
  caught_at VARCHAR(16)       NOT NULL,
  outcome   VARCHAR(8)        NOT NULL,         -- REWORKED, SCRAPPED or ESCAPED
  cls       VARCHAR(8)        NOT NULL,         -- the defect class, '' = none
  count     SMALLINT UNSIGNED NOT NULL,
  PRIMARY KEY (run_id, lot_no, made_at, code, caught_at, outcome),
  KEY idx_flow_made (made_at),
  KEY idx_flow_caught (caught_at)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;

CREATE TABLE lot_classes (
  run_id   VARCHAR(40)       NOT NULL,
  lot_no   SMALLINT UNSIGNED NOT NULL,
  cls      VARCHAR(8)        NOT NULL,
  made     SMALLINT UNSIGNED NOT NULL,
  caught   SMALLINT UNSIGNED NOT NULL,
  reworked SMALLINT UNSIGNED NOT NULL,
  scrapped SMALLINT UNSIGNED NOT NULL,
  escapes  SMALLINT UNSIGNED NOT NULL,
  PRIMARY KEY (run_id, lot_no, cls),
  KEY idx_classes_cls (cls)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;

-- The events going on in each week (a tariff, a breakdown, a rush order...), with how the week went.
CREATE TABLE lot_events (
  run_id      VARCHAR(40)       NOT NULL,
  lot_no      SMALLINT UNSIGNED NOT NULL,
  event_id    VARCHAR(24)       NOT NULL,
  target      VARCHAR(16)       NOT NULL,       -- the station or material it hit, '' = none
  weeks_left  SMALLINT UNSIGNED NOT NULL,
  good_news   TINYINT UNSIGNED  NOT NULL,
  sets        SMALLINT UNSIGNED NOT NULL,
  capital     INT               NOT NULL,
  failure_x10 SMALLINT UNSIGNED NOT NULL,
  PRIMARY KEY (run_id, lot_no, event_id, target),
  KEY idx_events_event (event_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;

-- What the servicers did after each week.
CREATE TABLE lot_maintenance (
  run_id  VARCHAR(40)       NOT NULL,
  lot_no  SMALLINT UNSIGNED NOT NULL,
  seq     SMALLINT UNSIGNED NOT NULL,
  day_no  TINYINT UNSIGNED  NOT NULL,
  station VARCHAR(16)       NOT NULL,
  kind    VARCHAR(8)        NOT NULL,           -- repair or service
  PRIMARY KEY (run_id, lot_no, seq),
  KEY idx_maintenance_station (station)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;

-- The part picked for each slot of the build spec in each week.
CREATE TABLE lot_options (
  run_id    VARCHAR(40)       NOT NULL,
  lot_no    SMALLINT UNSIGNED NOT NULL,
  slot      VARCHAR(16)       NOT NULL,
  option_id VARCHAR(24)       NOT NULL,
  sets      SMALLINT UNSIGNED NOT NULL,
  capital   INT               NOT NULL,
  failures  SMALLINT UNSIGNED NOT NULL,
  PRIMARY KEY (run_id, lot_no, slot),
  KEY idx_options_option (option_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;

-- What the plant owned: as the run started (lot_no 0) and again after each week in which that changed.
CREATE TABLE plant_items (
  run_id  VARCHAR(40)       NOT NULL,
  lot_no  SMALLINT UNSIGNED NOT NULL,
  kind    VARCHAR(8)        NOT NULL,           -- product, level, station, mk, crew, robot, material, option, giga, workers
  item    VARCHAR(24)       NOT NULL,
  qty     INT UNSIGNED      NOT NULL,
  product VARCHAR(16)       NOT NULL,
  PRIMARY KEY (run_id, lot_no, kind, item),
  KEY idx_plant_item (kind, item)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;

CREATE TABLE purchases (
  run_id     VARCHAR(40)       NOT NULL,
  bought_at  DATETIME(3)       NOT NULL,
  kind       VARCHAR(8)        NOT NULL,
  item       VARCHAR(24)       NOT NULL,
  lot_no     SMALLINT UNSIGNED NOT NULL,
  cost       INT UNSIGNED      NOT NULL,
  bank_after INT UNSIGNED      NOT NULL,
  mid_run    TINYINT UNSIGNED  NOT NULL,        -- 1 = bought while the line ran
  PRIMARY KEY (run_id, bought_at, kind, item),
  KEY idx_purchases_item (kind, item)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;

-- Repairs and services the plant manager paid for.
CREATE TABLE maintenance_actions (
  run_id  VARCHAR(40)       NOT NULL,
  done_at DATETIME(3)       NOT NULL,
  station VARCHAR(16)       NOT NULL,
  kind    VARCHAR(8)        NOT NULL,
  lot_no  SMALLINT UNSIGNED NOT NULL,
  cost    INT UNSIGNED      NOT NULL,
  PRIMARY KEY (run_id, done_at, station, kind),
  KEY idx_actions_station (station)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;

-- The run review: the grade, the bonus and the run's books.
CREATE TABLE run_reviews (
  run_id               VARCHAR(40)       NOT NULL,
  grade                VARCHAR(1)        NOT NULL,
  score                TINYINT UNSIGNED  NOT NULL,
  payout               INT UNSIGNED      NOT NULL,
  weeks                SMALLINT UNSIGNED NOT NULL,
  sales                INT UNSIGNED      NOT NULL,
  materials_cost       INT UNSIGNED      NOT NULL,
  wages                INT UNSIGNED      NOT NULL,
  warranty             INT UNSIGNED      NOT NULL,
  profit               INT               NOT NULL,
  best_week            INT               NOT NULL,
  worst_week           INT               NOT NULL,
  shutdown_failure_x10 SMALLINT UNSIGNED NOT NULL,
  top_cause            VARCHAR(16)       NOT NULL,  -- the station that cost the run the most, '' = none
  top_cause_lost       INT UNSIGNED      NOT NULL,
  reviewed_at          DATETIME(3)       NOT NULL,
  PRIMARY KEY (run_id),
  KEY idx_reviews_grade (grade)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;

CREATE TABLE review_parts (
  run_id     VARCHAR(40)      NOT NULL,
  label      VARCHAR(32)      NOT NULL,
  points     TINYINT UNSIGNED NOT NULL,
  max_points TINYINT UNSIGNED NOT NULL,
  PRIMARY KEY (run_id, label)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;
