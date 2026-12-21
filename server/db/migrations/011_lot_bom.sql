-- Bill of materials: what each part of a set cost in a week. Build spec shows it in the game, by part, with the list
-- price, what moved it (tariffs, trade deals, giga projects, parts, robots, the plant's own silicon) and the share of
-- the set's cost. A week's detail (LOT_DETAIL) now carries one row per part: the station that uses it (STOCK for the
-- board stock), its list price and this week's price in cents a set. spend and list_spend are those times the week's
-- sets, in dollars, so the dashboard can add them up. Older clients leave the bill out: such a week has no rows here.

CREATE TABLE lot_bom (
  run_id     VARCHAR(40)       NOT NULL,
  lot_no     SMALLINT UNSIGNED NOT NULL,
  station    VARCHAR(16)       NOT NULL,         -- the station that uses the part, or STOCK for the board stock
  list_cents INT UNSIGNED      NOT NULL,         -- list price of one, cents
  cost_cents INT UNSIGNED      NOT NULL,         -- what one cost this week, cents
  sets       SMALLINT UNSIGNED NOT NULL,         -- the week's sets
  spend      INT UNSIGNED      NOT NULL,         -- cost_cents x sets, dollars
  list_spend INT UNSIGNED      NOT NULL,         -- list_cents x sets, dollars
  PRIMARY KEY (run_id, lot_no, station),
  KEY idx_lot_bom_station (station)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;
