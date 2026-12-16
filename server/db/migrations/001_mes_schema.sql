-- MES schema. A run is a lot; each floor attempt is a step result.
-- MariaDB 10.6+ / MySQL 8. All times are UTC.

CREATE TABLE lots (
  run_id        VARCHAR(40)  NOT NULL,
  source        ENUM('web', 'tool') NOT NULL,
  tool_id       VARCHAR(16)  NULL,
  seed          INT UNSIGNED NOT NULL DEFAULT 0,
  status        ENUM('ACTIVE', 'CLEARED', 'SCRAPPED') NOT NULL DEFAULT 'ACTIVE',
  floor_reached TINYINT UNSIGNED NOT NULL DEFAULT 1,
  chips         INT UNSIGNED NOT NULL DEFAULT 0,
  started_at    DATETIME(3)  NOT NULL,
  ended_at      DATETIME(3)  NULL,
  PRIMARY KEY (run_id),
  KEY idx_lots_status (status),
  KEY idx_lots_tool (tool_id),
  KEY idx_lots_started (started_at)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;

CREATE TABLE step_results (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  run_id       VARCHAR(40)  NOT NULL,
  floor        TINYINT UNSIGNED NOT NULL,
  attempt      TINYINT UNSIGNED NOT NULL,
  opponent     VARCHAR(40)  NOT NULL,
  result       ENUM('PASS', 'FAIL') NOT NULL,
  points       SMALLINT UNSIGNED NOT NULL,
  loss_code    VARCHAR(16)  NULL,
  win_kind     VARCHAR(16)  NULL,
  turns        SMALLINT UNSIGNED NOT NULL,
  pips_left    SMALLINT UNSIGNED NOT NULL,
  hits_for     SMALLINT UNSIGNED NOT NULL,
  hits_against SMALLINT UNSIGNED NOT NULL,
  duration_ms  INT UNSIGNED NOT NULL,
  hp_after     SMALLINT     NOT NULL,
  ended_at     DATETIME(3)  NOT NULL,
  PRIMARY KEY (id),
  -- A tool that resends an event after a timeout must not create a second step.
  UNIQUE KEY uq_step_event (run_id, floor, ended_at),
  UNIQUE KEY uq_step_attempt (run_id, floor, attempt),
  KEY idx_step_ended (ended_at),
  CONSTRAINT fk_step_lot FOREIGN KEY (run_id) REFERENCES lots (run_id) ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;

CREATE TABLE lot_relics (
  run_id    VARCHAR(40) NOT NULL,
  relic     VARCHAR(24) NOT NULL,
  floor     TINYINT UNSIGNED NOT NULL,
  picked_at DATETIME(3) NOT NULL,
  PRIMARY KEY (run_id, relic),
  CONSTRAINT fk_relic_lot FOREIGN KEY (run_id) REFERENCES lots (run_id) ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;

CREATE TABLE equipment (
  tool_id    VARCHAR(16) NOT NULL,
  mdln       VARCHAR(20) NOT NULL,
  softrev    VARCHAR(20) NOT NULL,
  comm_state ENUM('ONLINE', 'OFFLINE') NOT NULL,
  last_seen  DATETIME(3) NOT NULL,
  PRIMARY KEY (tool_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;

CREATE TABLE alarms (
  id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  tool_id    VARCHAR(16)  NOT NULL,
  alid       INT UNSIGNED NOT NULL,
  altx       VARCHAR(80)  NOT NULL,
  set_at     DATETIME(3)  NOT NULL,
  cleared_at DATETIME(3)  NULL,
  PRIMARY KEY (id),
  KEY idx_alarm_active (tool_id, alid, cleared_at)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;
