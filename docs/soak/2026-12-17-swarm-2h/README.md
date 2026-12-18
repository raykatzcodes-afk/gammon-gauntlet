# Soak run 2026-12-17: swarm, 12 bots + 12 headless lines

`npm run swarm` (defaults: 12 bot windows, 12 HSMS lines at `PACE_MS=400`, `DURATION_MIN=120`, shots every 30 s)
on branch `12-upHILSim` at `e48840f`, MES + MariaDB in Docker. Started 2026-12-17T20:17:46Z, finished 23:24:28Z.
What went wrong is in [`docs/FINDINGS.md`](../../FINDINGS.md) (F-001 to F-007).

| File | What it is |
|---|---|
| `summary.json` | The harness's per-bot counters (strategy, runs, best shipped, upgrades bought, restarts) |
| `swarm.log` | Harness log (bot errors, reopens, failed screenshots) |
| `swarm-console.out` | Full console output including Playwright call logs |
| `lines.log` | Output of the 12 headless lines: every run's end and every upgrade bought (no timestamps) |
| `runs.csv` | Every run the MES recorded in the soak window, from MariaDB `runs` (web + tool) |
| `lots_per_minute.csv` | Lots, sets, shipped, scrapped and escapes per minute and source, from `lots` |
| `defects.csv` | Defect counts by source, station and code for runs started in the window |
| `mes-dashboard.jpg` | The MES dashboard at the end |
| `screenshots/` | Two bot-01 frames (20:42:30, 20:43:00): kaizen pick, maxed shop, bank $315,087 |

Not kept: the 2,268 window screenshots, 21 desktop shots and 162 MB of browser profiles
(still in `captures/2026-12-17T20-17-46/` on the PC that ran it).

Exported with:

```sh
docker compose exec -T db mariadb -umes -p<password> mes -B -e "<query>"   # window: 20:17:46 to 23:30:00 UTC
```
