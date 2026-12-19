-- The leaderboard: a browser run carries the name its player gave (src/telemetry/events.ts,
-- RUN_STARTED.player). '' = no name given; a line's runs are known by their tool_id.
-- The name is checked before it is stored: letters, digits, spaces and . _ -, 20 characters at most.

ALTER TABLE runs ADD COLUMN player VARCHAR(20) NOT NULL DEFAULT '' AFTER product;
ALTER TABLE runs ADD KEY idx_runs_player (player);
