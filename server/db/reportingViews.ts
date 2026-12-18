// The v_* reporting views' columns, in order: what the MES store reads and what
// BI tools (Power BI & co.) import. Renaming or dropping one breaks them, so the
// tests hold migrations to this list (server/db/schema.test.ts without a
// database, server/db/migrate.test.ts on a real one).

export const REPORTING_VIEWS: Record<string, readonly string[]> = {
  v_station_yield: ['station', 'sets', 'defects', 'yield_pct'],
  v_defect_pareto: ['code', 'station', 'defects'],
  v_line_yield: ['lots', 'sets_started', 'sets_shipped', 'first_pass_yield_pct', 'line_yield_pct', 'escape_pct'],
  v_lot_failure: ['run_id', 'lot_no', 'completed_at', 'failure_pct'],
  v_kaizen_effect: ['kaizen', 'runs', 'avg_lots'],
  v_high_scores: ['run_id', 'source', 'tool_id', 'status', 'product', 'upgrade_levels', 'lots', 'shipped', 'capital', 'started_at', 'ended_at'],
  v_product_output: ['product', 'runs', 'sets_shipped', 'capital'],
  v_daily_output: ['day', 'shipped', 'scrapped', 'returns'],
};
