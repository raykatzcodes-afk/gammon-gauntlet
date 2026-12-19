-- Parts (src/factory/modules.ts): the modifiers that go on the line. A station part sits in one of a station's sockets
-- and changes that station (defects, catch, false fails, wear, parts); a plant part sits in the plant row and acts on
-- the whole line (the ERP / MES / SECS-GEM stack, power, the building). The line carries up to 25 of them. Each copy
-- comes with a trait (refurbished, overclocked, calibrated...), and parts that belong together make combos.
-- A week's detail (LOT_DETAIL) now says what the parts cost to run, the power they drew against the plant's supply,
-- which part stood where with which trait and whether it worked, and the combos. Older clients leave these out: the
-- columns default to 0 and such a week has no lot_modules or lot_combos rows.

ALTER TABLE lot_details
  ADD COLUMN pay_modules  INT UNSIGNED      NOT NULL DEFAULT 0 AFTER pay_robots,
  ADD COLUMN power_draw   SMALLINT UNSIGNED NOT NULL DEFAULT 0 AFTER pay_modules,
  ADD COLUMN power_supply SMALLINT UNSIGNED NOT NULL DEFAULT 0 AFTER power_draw;

CREATE TABLE lot_modules (
  run_id   VARCHAR(40)       NOT NULL,
  lot_no   SMALLINT UNSIGNED NOT NULL,
  slot     TINYINT UNSIGNED  NOT NULL,         -- 1..25: the fitted parts, numbered
  module   VARCHAR(24)       NOT NULL,
  cat      VARCHAR(12)       NOT NULL,         -- tool, litho, etch, metro, test, amhs, quality, software, fab, scifi
  station  VARCHAR(16)       NOT NULL,         -- the station it is fitted to, or PLANT for the plant row
  trait    VARCHAR(12)       NOT NULL,         -- standard, refurbished, overclocked, calibrated, ...
  active   TINYINT UNSIGNED  NOT NULL,         -- 0 = idle: wrong place, its station off the line, or a missing layer
  upkeep   INT UNSIGNED      NOT NULL,         -- its running cost that week (trait included)
  power    SMALLINT          NOT NULL,         -- what it draws (+) or supplies (-), in power units
  sets     SMALLINT UNSIGNED NOT NULL,         -- the week's sets, scrap + escapes and money: the part's week
  capital  INT               NOT NULL,
  failures SMALLINT UNSIGNED NOT NULL,
  PRIMARY KEY (run_id, lot_no, slot),
  KEY idx_lot_modules_module (module),
  KEY idx_lot_modules_cat (cat),
  KEY idx_lot_modules_station (station)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;

CREATE TABLE lot_combos (
  run_id   VARCHAR(40)       NOT NULL,
  lot_no   SMALLINT UNSIGNED NOT NULL,
  seq      TINYINT UNSIGNED  NOT NULL,
  combo    VARCHAR(20)       NOT NULL,         -- matched_set, closed_loop, full_stack, ...
  sets     SMALLINT UNSIGNED NOT NULL,
  capital  INT               NOT NULL,
  failures SMALLINT UNSIGNED NOT NULL,
  PRIMARY KEY (run_id, lot_no, seq),
  KEY idx_lot_combos_combo (combo)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;
