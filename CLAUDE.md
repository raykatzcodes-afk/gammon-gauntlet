# Gammon Gauntlet: project rules

Roguelike factory game (React + Vite) whose runs report to a SECS/GEM-fed MES (Node, HSMS, MariaDB).
`npm test` (vitest), `npm run typecheck`, `npm run swarm` (soak test: bot windows + headless lines), `npm run trend` (report from the running log in `logs/`).
In Docker (`docker compose up`, or `npm run stack -- up <run>` for a stack of its own) the MES runs on a database cluster with failover: `docs/DATABASE.md`. The Docker failover drill is `TEST_DOCKER_FAILOVER=1 npx vitest run server/db/cluster/failover.docker.test.ts`.

## Rule: every failure gets a finding and a unit test (most important rule here)

Whenever a test, soak run, CI job or manual check turns up a failure:

1. **Log it** in `docs/FINDINGS.md` with the next id (`F-008`, ...): what was seen with numbers and
   timestamps, the defect it points to, status **Open**, and the test that pins it.
2. **Write a unit test that reproduces it** before or alongside any fix. Its name starts with the id
   (`it('F-008: ...')`). If the failure is not in a unit you can test yet, extract the logic into one
   (as `tools/swarmCore.ts` was for the soak harness). A finding without a test is not done.
3. While the bug is open the test is `it.fails(...)`, so `npm test` stays green. Before you commit one, flip
   it to `it` once and check it fails **on its assertion**, not on a typo or a crash. `it.fails` passes on any error.
4. When it is fixed: `it.fails` → `it`, finding → **Fixed** with the commit.
5. **Keep the data.** Soak and simulation results go in `docs/soak/<date>-<name>/` (summaries, logs,
   CSV exports from the MES, a few screenshots, a README). Raw captures stay in the ignored `captures/`.

6. **Teach the running log to see it.** If the failure can be spotted while the game runs, add a detector that
   writes a `finding` entry with the id (`src/telemetry/runLog.ts` for run-level signs, `gameLog.ts` for the
   browser, `server/runLog.ts` for the MES, `server/db/cluster/` for the database, `classifyHarnessLine` in `tools/swarmCore.ts` for the soak), with a
   test, and add it to the "Seen live" table in `docs/FINDINGS.md`. `npm run trend` reads the log back.

## Notes
- Branch from `main`, PR into `main`; don't force-push shared branches.
- The headless lines (`tools/line.ts`) and the browser use the same sim (`src/factory/`).
