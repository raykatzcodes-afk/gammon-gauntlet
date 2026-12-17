-- MES schema for the backgammon-set factory.
-- A run is one production campaign (start-up to shutdown); it makes lots of
-- sets, and each lot records how its sets came out and which defects it had.
-- MariaDB 10.6+ / MySQL 8. All times are UTC.

CREATE TABLE runs (
  run_id         VARCHAR(40)  NOT NULL,
  source         ENUM('web', 'tool') NOT NULL,
  tool_id        VARCHAR(16)  NULL,
  seed           INT UNSIGNED NOT NULL DEFAULT 0,
  upgrade_levels SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  status         ENUM('RUNNING', 'QUALITY_HOLD', 'STOPPED') NOT NULL DEFAULT 'RUNNING',
  lots           SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  shipped        INT UNSIGNED NOT NULL DEFAULT 0,
  capital        INT UNSIGNED NOT NULL DEFAULT 0,
  started_at     DATETIME(3)  NOT NULL,
  ended_at       DATETIME(3)  NULL,
  PRIMARY KEY (run_id),
  KEY idx_runs_status (status),
  KEY idx_runs_tool (tool_id),
  KEY idx_runs_started (started_at),
  KEY idx_runs_shipped (shipped)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;

CREATE TABLE lots (
  run_id       VARCHAR(40)       NOT NULL,
  lot_no       SMALLINT UNSIGNED NOT NULL,
  sets         SMALLINT UNSIGNED NOT NULL,
  good         SMALLINT UNSIGNED NOT NULL,
  reworked     SMALLINT UNSIGNED NOT NULL,
  scrapped     SMALLINT UNSIGNED NOT NULL,
  escapes      SMALLINT UNSIGNED NOT NULL,  -- not "escaped": that is a reserved word in MariaDB
  capital      INT               NOT NULL,
  cycle_ms     INT UNSIGNED      NOT NULL,
  completed_at DATETIME(3)       NOT NULL,
  -- Natural key: a line that resends a lot after a timeout cannot create a second one.
  PRIMARY KEY (run_id, lot_no),
  KEY idx_lots_completed (completed_at),
  CONSTRAINT fk_lot_run FOREIGN KEY (run_id) REFERENCES runs (run_id) ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;

CREATE TABLE lot_defects (
  run_id  VARCHAR(40)       NOT NULL,
  lot_no  SMALLINT UNSIGNED NOT NULL,
  station VARCHAR(8)        NOT NULL,
  code    VARCHAR(24)       NOT NULL,
  count   SMALLINT UNSIGNED NOT NULL,
  PRIMARY KEY (run_id, lot_no, station, code),
  KEY idx_defects_code (code),
  CONSTRAINT fk_defect_lot FOREIGN KEY (run_id, lot_no) REFERENCES lots (run_id, lot_no) ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;

CREATE TABLE run_kaizens (
  run_id    VARCHAR(40)       NOT NULL,
  kaizen    VARCHAR(24)       NOT NULL,
  lot_no    SMALLINT UNSIGNED NOT NULL,
  picked_at DATETIME(3)       NOT NULL,
  PRIMARY KEY (run_id, kaizen),
  CONSTRAINT fk_kaizen_run FOREIGN KEY (run_id) REFERENCES runs (run_id) ON DELETE CASCADE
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
