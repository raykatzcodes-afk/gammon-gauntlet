-- Line modules (src/factory/modules.ts): the tool slots on the line, up to 25, and the modules in them (lithography,
-- etch, metrology, the ERP / MES / SECS-GEM stack, facilities, experimental). A week's detail (LOT_DETAIL) now says
-- what the modules cost to run, the power they drew against the plant's supply, and which module stood in which
-- slot and whether it worked (an ERP with no MES under it does not). Older clients leave these out: the columns
-- default to 0 and such a week has no lot_modules rows.

ALTER TABLE lot_details
  ADD COLUMN pay_modules  INT UNSIGNED      NOT NULL DEFAULT 0 AFTER pay_robots,
  ADD COLUMN power_draw   SMALLINT UNSIGNED NOT NULL DEFAULT 0 AFTER pay_modules,
  ADD COLUMN power_supply SMALLINT UNSIGNED NOT NULL DEFAULT 0 AFTER power_draw;

CREATE TABLE lot_modules (
  run_id   VARCHAR(40)       NOT NULL,
  lot_no   SMALLINT UNSIGNED NOT NULL,
  slot     TINYINT UNSIGNED  NOT NULL,         -- 1..25
  module   VARCHAR(24)       NOT NULL,
  cat      VARCHAR(12)       NOT NULL,         -- litho, etch, metro, test, amhs, software, fab, scifi
  active   TINYINT UNSIGNED  NOT NULL,         -- 0 = idle: the layer it needs was not in a slot
  upkeep   INT UNSIGNED      NOT NULL,         -- its running cost that week
  power    SMALLINT          NOT NULL,         -- what it draws (+) or supplies (-), in power units
  sets     SMALLINT UNSIGNED NOT NULL,         -- the week's sets, scrap + escapes and money: the module's week
  capital  INT               NOT NULL,
  failures SMALLINT UNSIGNED NOT NULL,
  PRIMARY KEY (run_id, lot_no, slot),
  KEY idx_lot_modules_module (module),
  KEY idx_lot_modules_cat (cat)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;
