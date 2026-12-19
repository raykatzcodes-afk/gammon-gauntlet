-- Company holidays and the works-outing casino (src/telemetry/detail.ts HOLIDAY, SPIN). A holiday pauses the line
-- and asks: the casino (the roulette table, played with the bank) or the $50 cash prize; with an HR manager on the
-- payroll the company takes the cash without being asked. Written with INSERT IGNORE on natural keys, like the
-- other run-detail tables (007).

CREATE TABLE holidays (
  run_id     VARCHAR(40)       NOT NULL,
  decided_at DATETIME(3)       NOT NULL,
  lot_no     SMALLINT UNSIGNED NOT NULL,
  choice     VARCHAR(8)        NOT NULL,       -- casino, cash or hr
  cash       INT UNSIGNED      NOT NULL,       -- the prize paid; 0 for the casino
  PRIMARY KEY (run_id, decided_at),
  KEY idx_holidays_choice (choice)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;

CREATE TABLE roulette_spins (
  run_id  VARCHAR(40)       NOT NULL,
  spun_at DATETIME(3)       NOT NULL,
  lot_no  SMALLINT UNSIGNED NOT NULL,
  bet     VARCHAR(16)       NOT NULL,          -- red, odd, dozen-2, number-17...
  stake   INT UNSIGNED      NOT NULL,
  landed  TINYINT UNSIGNED  NOT NULL,          -- 0-36
  delta   INT               NOT NULL,          -- what the bank gained; negative = lost
  PRIMARY KEY (run_id, spun_at),
  KEY idx_spins_bet (bet)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;
