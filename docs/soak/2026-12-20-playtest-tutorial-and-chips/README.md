# Playtest bot, 2026-12-20: the tutorial and the shop's link chips (F-049, F-050)

`tools/playtest.ts` against the demo build (`npx vite --mode demo --port 5288`), viewport 1280x800, strategy
`cheapest`, on a fresh browser each time.

| Run | Command | Result |
|---|---|---|
| `before/` | `RUNS=1 MAX_MIN=2`, F-049 fixed, F-050 not | 0 of 1 runs. The bot opened at 06:39:34 and pressed Go only at 06:44:06, after its 2 minutes were up: 1 "purchase" that was a 🔧 Kiln drying Mk II → chip, then 9 shop-tab clicks that waited 30 s each |
| `after/` | `RUNS=3 MAX_MIN=5`, both fixed | 3 of 3 runs, Go 2 s after opening, 10 purchases, 0 errors. Grades B 51, C 39, C 32; 89, 96 and 114 sets shipped |

Before F-049 was fixed the bot could not press Go at all (the tutorial's welcome card covers it), which a separate
Playwright check showed: `locator.click: Timeout 5000ms exceeded` on `.start-row button.primary`.

`before/start.jpg` is the first screen with the tutorial marked done by the seed (no card). `after/run-03.jpg` is the
third run's review.
