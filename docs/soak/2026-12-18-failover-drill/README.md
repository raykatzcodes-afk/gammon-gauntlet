# Failover drill 2026-12-18: kill the primary database under load

`TEST_DOCKER_FAILOVER=1 npx vitest run server/db/cluster/failover.docker.test.ts` on branch `feature/db-cluster`
Docker Desktop 29.10 on Windows 11, 24 cores. The test starts a stack of its own
(`gg-failover-drill`: front end, backend, `db-1` .. `db-4`, the failover controller, the backup jobs; no lines, no
analytics node), sends one whole run every 250 ms through the front end, kills `db-1` with `docker kill`, and
starts it again at the end. What went wrong on the way is in [`docs/FINDINGS.md`](../../FINDINGS.md) (F-018).

| File | What it is |
|---|---|
| `db-failover-2026-12-18.jsonl` | The failover controller's log of the last drill: every node check that failed, the promotion, the rejoin |
| `db-router-2026-12-18.jsonl` | The MES's database router: which node it wrote to, when it lost it, how long each held-up write waited |

Three drills, all with every run recorded (none lost, none refused):

| Drill (UTC) | Primary first failed a check | New primary ready | Writes that waited | Slowest write | Old primary back as a backup |
|---|---|---|---|---|---|
| 18:20, before the F-018 fix | 18:20:52 | `db-2`, 23.5 s later | 67 | 35,993 ms | yes |
| 18:24, after | 18:24:51 | `db-2`, 6.8 s later | 32 | 8,597 ms | yes, 38 ms after it answered |
| 18:38, final code (these logs) | 18:38:15 | `db-2`, 6.9 s later | 31 | 8,614 ms | yes, 41 ms after it answered |

The first drill's logs were overwritten by the second (the test starts from an empty shared folder); its figures
are from the test's output and the log lines quoted in F-018.
