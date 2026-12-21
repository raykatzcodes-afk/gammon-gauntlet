# Gammon Gauntlet

A manufacturing shop-floor simulation for a small factory that makes **backgammon sets**, with a roguelike
upgrade loop and a leaderboard on top. Press **Go**, watch the line run (its operators and robots at work on it),
and spend what it earns on a better one before bad quality shuts the plant down. First time? A short tutorial
walks you through it, and you can skip it.

## ▶ Play it now

**[raykatzcodes-afk.github.io/gammon-gauntlet](https://raykatzcodes-afk.github.io/gammon-gauntlet/)**: opens in your
browser, nothing to install. Press **Go**. It works on a phone too (one column, taps instead of drag and drop), and
**Add to Home Screen** installs it like an app.

| In the first minute | Where |
|---|---|
| Take the tour: 20 short cards that point at the real buttons (skip it any time) | starts by itself the first time; **🎓 Tutorial** at the top brings it back |
| Watch a line build backgammon sets in 3D, week by week, with its staff and robots at the stations, until quality shuts it down | **Go**, on the first screen |
| Build the line yourself: add stations, pick a rival for a step, choose upgrade paths, fit parts with trade-offs | **Build the line** tab under the line (click any station) |
| Get your run graded S to D, with a bonus to spend on the next one | the **run review**, when a run ends |
| Put your name on the leaderboard and see how many weeks have been played | name field by **Go**; **Leaderboard & coverage** tab |
| Read the plant like a manufacturing engineer: yield, Pareto, SPC, and 100+ figures on money, quality, stations and staff | **[MES dashboard](https://raykatzcodes-afk.github.io/gammon-gauntlet/#mes)** tab |

![Figure 1, the factory floor: the run's live figures, the quality-hold gauge, an event, the 3D line of 75 stations with its staff and robots, the workbench tabs and the weekly report, each numbered and explained](docs/screens/factory-floor.png)

![Figure 5, the MES dashboard: eleven pages, the yield figures, where every set went, yield by plant area, then yield by station, the defect Pareto and an I-chart of the weekly failure rate](docs/screens/dashboard.png)

More figures, each with its parts numbered and explained: [building the line](#build-the-line) (rival stations,
upgrade paths, parts), [ERP, MES and SECS/GEM as parts](#build-the-line), [the run review](#how-a-run-is-graded),
[the tutorial](#the-tutorial) and [the phone layout](#playing-on-a-phone).

**On a phone** it is the same game in one column: the line snakes in short rows, you tap where a desktop drags,
and **Add to Home Screen** puts it on the home screen, where it opens full screen like an app
([more](#playing-on-a-phone)).

That page is the demo build: static files, with the MES running in your browser and three simulated production
lines already at work, so the dashboard has a plant to show at once. The real thing behind it is a Node server on
a MariaDB cluster with failover, and headless lines that report over SECS/GEM (HSMS), the protocol fab equipment
speaks. One command runs all of it: `docker compose up --build`, then http://localhost:8080.

**What is in here, for someone reading the code:** a React + three.js front end; a deterministic factory
simulation shared by the browser and the headless lines; a SECS-II / HSMS / GEM implementation written from the
standards; an MES on MariaDB (migrations, a 4-node cluster with a failover controller, backups, four storage
engines; every week's detail in twelve tables); 430+ tests, a findings log where every failure gets a test
(`docs/FINDINGS.md`, 51 so far), and CI on GitHub Actions.

**Contents:** [Quick start](#quick-start) · [Player's guide](#players-guide) · [The rules in full](#the-rules-in-full) ·
[The plant systems](#the-plant-systems-around-it) · [Install](#install) · [Run it](#run-it) · [Tests](#tests) ·
[Database](#database) · [Where things are](#where-things-are)

## Quick start

Four ways to run it, from least to most. All but the first need the code and, for the next two, Node 24 (see [Install](#install)).

| You want | Commands | Then open |
|---|---|---|
| **Just to play, nothing installed** | none | [the demo](https://raykatzcodes-afk.github.io/gammon-gauntlet/) |
| **Just to play, from the code** | `npm install` then `npm run dev` (or `npm run demo` for the demo build, with its dashboard) | http://localhost:5173 |
| **To play with the MES dashboard** (data kept in memory) | `npm run server` in one terminal, `npm run dev` in another | http://localhost:5173, dashboard tab |
| **The whole factory in Docker**: front end, backend, a MariaDB cluster with failover, analytics, two automatic lines | `docker compose up --build` (needs only Docker; the first build takes a few minutes) | http://localhost:8080 |

In Docker, everything you play is stored in MariaDB and survives restarts. To get a stack of your own with an
empty database and no automatic lines: `npm run stack -- up play --lines 0`, then open the address it prints
(http://localhost:18000 for the first one). More in [Run it](#run-it) and [docs/DATABASE.md](docs/DATABASE.md).

## Player's guide

**In one sentence:** you manage a factory that makes backgammon sets; each week the line builds a batch, some
sets come out wrong, and you spend what you earn on a better line before bad quality shuts the plant down.
**Your score is the sets shipped in one run.**

### Your first run

The first time you open the game, the **tutorial** walks you through all of this (next section). The short version:

1. Type a name in **Your name on the leaderboard** if you want one (letters, digits, spaces, up to 20), then press
   **▶ Go**. Week 1 runs by itself: about 10 sets travel down the line, station by station.
2. Read the **weekly report** when the line stops: sets made, money in and out, what went wrong and at which
   station, and what is coming next week.
3. Press **▶ Start week 2** (on the stage and under the report). Tick **Auto-continue weeks** if you would rather
   watch; the **1× 2× 4× 8×** buttons set the speed, and **M** turns the sound on and off.
4. Every 2 weeks you must **pick 1 of 3 upgrade cards** before the next week starts. A card lasts until the run ends.
5. Open the **shop** whenever you like, also in the middle of a run. What you buy is on the line from next week.
6. The run ends in a **quality hold** (below), or when you press **Stop run**. The **run review** grades it, says
   why it ended and what to buy next, and pays a bonus into your bank. Press **▶ Start next run** with a stronger
   plant.

The dark bar at the bottom of the screen is the **floor terminal**: press **show log** to watch every station step,
every set stamped PASS, SCRAP or RETURNED, and each week's books scroll by.

### The tutorial

![Figure 6, the tutorial: its second card rings the Go button, with Skip tutorial and Skip this step, and the 🎓 Tutorial button that starts it again](docs/screens/tutorial.png)

A first-time player (no finished run yet) gets a short tour of 20 cards. Each card rings the real button and waits
for you to press it before it moves on:

- **During the first run:** Go, the 3D line, the failure gauge, the weekly report, Start week 2, the upgrade cards,
  auto-continue, the shop and how a run ends.
- **After the run:** the run review, Build the line, the stations on it, the Parts drawer, parts that need another
  part, the shop and products, then the **📋 Run review** tab and the **MES dashboard** with the statistics of all
  your runs.

**Skip tutorial** is on every card, and **Skip this step** on any card that waits. The tour remembers where you
were after a reload. **🎓 Tutorial** at the top of the page starts it again. On a phone the cards sit along the
bottom of the screen.

### Build the line

![Figure 2, every station is a decision: the line in process order with the CNC step selected, then its card's three choices, which station stands in the step, its upgrade paths, and the parts that fit it](docs/screens/line-builder.png)

![Figure 3, the parts bin: parts and power budget, ten categories, filters by effect, the S1F1 heartbeat part with its gains and costs, the SECS/GEM host it needs, where it can go, and its week before and after](docs/screens/parts.png)

Under the line there is a **workbench** with five tabs that never move: **Build the line** (lit yellow: it is where
improving the line starts), **Live stations & tester** (what a run opens on: the test readings and the run's upgrade
cards over every station), the shop, **📦 Product & build spec** (the products, with the build spec under them) and
the weekly report (its tab blinks when an upgrade card has to be picked; it never opens by itself). On a wide window the 3D line and the
workbench stand side by side and the workbench is as tall as the window. Products can be unlocked and switched mid-run: the new product is on
the line from the next week (the run's header, "Building ▾", opens the tab too). Between runs the same builder sits
in the **🏭 Build the line** tab.

- **The line** is a strip of every place a station can stand on your product, in process order. Stations you
  have are solid; the ones you could add are dashed **sockets** with their price (TEST, AID or an extra STEP). The
  small squares on a station are its **part sockets**.
- **The parts bin** under it has two drawers. **Stations** filters by Steps, Tests, Aids and what you can place
  now; **🧩 Parts** filters by category. **Drag a card onto the line** to buy and install it (double-click or
  **Install** do the same; on a touch screen tap the card, then **Install**). **Drag a bought station off the
  line** to store it: it stays yours and goes back for nothing.
- **Click any station** (on the strip, or its machine on the 3D line) and its card on the right shows:
  - **what it brings to this line:** sets and dollars a week by week 10, and the failure rate with and without it;
  - **parts here:** its sockets (a test has two, a machine one per Mk) and **Parts that fit here**;
  - **which station stands here:** the standard one or a **rival** (a waterjet for the CNC router, a master carver,
    an AI vision fixture...), 40 rivals for 33 steps. Rivals unlock with finished runs; once bought, swap them in
    and out any week for nothing;
  - **its upgrades:** three levels, and at each one of two paths (Speed or Precision for a machine, Sensitive or
    Forgiving for a test). A path can be changed later by paying for its level again;
  - **parts for this station,** each with **Buy & fit**;
  - what it does, what goes wrong there and which tests catch it; during a run, its wear, **Service** and **Repair**.

  Every option shows what it would do to your week in dollars and in failing points, green for what you gain
  and red for what it costs. Faster stations add 2 sets a week at most: the line runs at the pace of its slowest
  step.
- **New stations open as you play.** A product's own steps come with it. A higher-tier test or aid that has work
  on a lower product (a 3D solder-paste inspector on the walnut line, say) opens after 3, 6, 10 or 15 finished
  runs, by its tier.
- During a run a station you place stands on the 3D line at once; the sets go through it from next week. The
  operators and robots on the 3D line walk to the stations they work; **Hide staff** clears them away.

### The wafer fab: make your own chips

Once you build the **Smart LED set** (the first product with a circuit board), the line builder offers an optional
**wafer fab**: twenty stations that turn sand into the chips pick and place puts on the board, through the eight
stages a real fab works in:

| Stage | Stations | What happens |
|---|---|---|
| 1. Wafer manufacturing | 🏖️ Sand to polysilicon · 🔮 Czochralski crystal puller · 💿 Wafer saw & polish | Sand is melted into nine-nines pure silicon, pulled into a single-crystal ingot, sliced into thin wafers and polished mirror-flat |
| 2. Oxidation | 🌋 Oxidation furnace | Oxygen or water vapour grows an oxide film that protects the surface and stops current leaking between circuits |
| 3. Photolithography | 🎞️ Photomask shop · 🌀 Photoresist coat track · 🔦 Lithography scanner · 🧴 Develop & hard bake · 🧐 After-develop inspection (a test) | The circuit design is written on a glass photomask, printed through light onto photoresist, developed and inspected |
| 4. Etching | ⚡ Plasma etcher (dry etch) · 🫧 Wet etch & strip bench | Gas plasma, then liquid chemicals, remove what is not pattern |
| 5. Deposition & ion implantation | 🌡️ Deposition furnace (CVD) · 🎯 Ion implanter | Ultra-thin insulating films are laid down; impurities fired in make the silicon conduct |
| 6. Metal wiring | 🧶 Metal wiring | Thin layers of aluminium, titanium and tungsten carry the signals |
| 7. Electrical die sorting | 🔬 Electrical die sorting (a test) | Every chip on the wafer is probed; the defective ones are sorted out and the yield is measured |
| 8. Packaging | 🔪 Dicing saw · 📍 Die attach · 🪡 Wire bonder · 🧩 Moulding & marking · ✅ Final test (a test) | The wafer is diced, each chip placed on a substrate, wire-bonded, moulded, labelled and final-tested |

- **One step at a time:** each station opens once the one before it is bought. An ISO 3 fab cleanroom (an aid)
  opens with the resist track.
- **A tree, not a line:** in 3D the fab is a branch behind the plant, its wafers riding its stations, and an
  overhead hoist rail carries the chips down to pick and place.
- **Is it worth it?** Each step on its own sells spare output (+1% a set). With all twenty on the line the plant
  has **its own silicon**: every set sells for 60% more and its parts cost 40% less. On a bare smart line that pays
  back the fab's $73,200 in under 90 weeks (about 78), on the tracked set in under 50 (about 40), and faster with more sets a week.
- **The catch:** four more operators, and every fab step can spoil a chip (a new fault class, *Silicon*) that only
  the fab's own three tests catch before it reaches the board: after-develop inspection, die sorting (the big one)
  and final test.

### What happens to a set

| A set is | Meaning | Money |
|---|---|---|
| **Good** | Right first time | You are paid its margin |
| **Reworked** | A test caught a fault and it was fixed | Paid, after the rework |
| **Scrapped** | A test caught a fault that could not be fixed | You lose the parts |
| **Escape** | No test caught the fault: a customer gets it and sends it back | You pay the return, the costliest outcome |

**Quality hold:** when scrapped sets plus escapes reach **20% of the last 3 weeks' sets**, the plant is shut
down and the run is over. The gauge above the line shows where you stand. Defect rates climb a little every
week, so a line that is fine in week 3 is not fine in week 15 unless you improve it.

### How a run is graded

![Figure 4, the run review: why the run ended, the grade out of 100, the performance bonus, the books, and the costliest causes with why and the fix](docs/screens/run-review.png)

When a run ends, the **run review** scores it out of 100 and grades it. The grade sets a bonus, a share of the
run's profit, paid into the bank on top of what the weeks already earned:

| Part of the score | Points | Full marks for |
|---|---|---|
| Weeks the plant ran | 30 | 30 weeks |
| Sets shipped of those started | 30 | 97% |
| Kept defects from customers | 20 | no returns (0 points at 8% returned) |
| Profit margin | 20 | 50% of sales kept |

| Grade | Score | Bonus |
|---|---|---|
| **S** | 85+ | 60% of the run's profit |
| **A** | 70+ | 40% |
| **B** | 50+ | 25% |
| **C** | 30+ | 12% |
| **D** | below 30 | 5% |

The review also shows what shut the plant down (the failed sets of the last weeks, set by set, and the stations
behind them), the costliest causes over the whole run, and what to buy next.

### The leaderboard

- The **header** counts every week played: everyone's, when the game reports to a shared MES, or this browser's
  on the demo.
- **Leaderboard & coverage** (between runs) ranks finished runs by **sets shipped**; an earlier run wins a tie.
  Your runs show your name and **(you)**; runs without a name show as Anonymous.
- On the demo the record is your browser's own: you are up against its three automatic production lines and
  whoever else played in that browser. Run the MES (`npm run server`, or Docker) and every browser that plays
  against it shares one leaderboard.
- **Your high scores** (the table beside it) are this browser's best runs, kept with your save.

### The MES dashboard

The **MES dashboard** tab is the plant as its manufacturing system sees it. **Overview** has line yield,
first-pass and rolled throughput yield, escapes, yield by station, the defect Pareto, an I-MR control chart of
the weekly failure rate, the history of every run and the production lines' equipment and alarms. Ten more
pages read every week's detail: **Money** (where a dollar of sales goes, cost by week), **Quality** (how sets
ended, where faults are made and what catches them), **Stations** (defect rate by wear and by machine tier),
**Materials & spec**, **People & robots**, **Events & upkeep**, **Shop & plant**, **Parts**, **Run reviews** and
**Data**.
Every chart has a **Table** switch. Open it straight away with
[`#mes`](https://raykatzcodes-afk.github.io/gammon-gauntlet/#mes).

### Playing on a phone

![Figure 7, on a phone: the run's figures and gauge, the 3D line snaked to fit the screen, and a station's card with its rival stations](docs/screens/phone.png)

Phones (and any window up to 700 px wide, or a phone held sideways) get a one-column layout:

- The intro shrinks to one line; **How it works ▾** opens the rest. **Go** spans the screen.
- The 3D line snakes in even rows sized to the screen, with an icon under each station. **Tap a station** for its
  card (wear, defects, repair and service); tap anywhere else to close it.
- In **Build the line**, tap a parts-bin card, then **Install**. Tap a station on the line, then **Take off the
  line** to store it.
- The floor terminal is hidden; the weekly report has the same figures.
- **Add to Home Screen** (Safari's Share menu) or **Install app** (Chrome's menu) puts the game on the home screen
  with its own icon; it opens full screen. It still needs a connection to load.

### What to spend on

| Shop tab | What it does for you |
|---|---|
| **Test stations** | Catch a class of defect (solder, seal, RF...) before it ships. The cure for escapes |
| **Process aids** | Cut the defects other stations make (nitrogen reflow, ESD floor...) |
| **Tools & machines** | Each step's machine has three tiers: more sets, fewer defects, fewer people, new options |
| **Plant improvements** | 13 improvements, 5 levels each, that last from run to run |
| **Board materials**, **Parts & finishes** | The build spec: what a set costs to make, what it sells for, how hard it is to build |
| **Staff**, **Robots** | A short-handed line makes fewer sets and more defects. 15 robots walk, roll, fly or ride a rail on the 3D line: floor cleaners, a robot dog, a hexapod inspector, drones, a blimp, overhead hoists, a gantry crane, cobot and snake arms, androids, and the **🍺 beerbot**: up to 10 (an HR manager allows one) keep the crew on for overtime, +3% sets a week each and overtime pay. Past two, each week has a chance of a 🍻 tipsy week (+50% defects) or a 🤕 hangover day (a day lost), 6% for each beerbot over two. The brew goes up a tier at a time (questionable lager, garage IPA, mystery moonshine, a neuro-ale synthesiser), trading overtime against risk, and four parts change the odds (a hydration station, a breathalyser turnstile, a pub-quiz league, hangover nanobots) |
| **🧩 Parts** (Build the line, the bin's Parts drawer) | Modifiers you fit onto stations. A station has a socket (a test two, a machine one per Mk), and a part changes that station: carbide bits cut the CNC's defects and raise its parts bill, a guard band makes a test catch more and fail more good sets, metrology teaches a test a class it did not catch, a refurbished copy wears its station faster. Plant-wide parts go in the **plant row** at the end of the belt: an ERP needs an MES under it, an MES a SECS/GEM host; big tools draw ⚡, and over the plant's supply the line browns out. 189 parts in 10 categories (tooling, patterning, etch & finish, metrology, test & probe, automation, quality systems, ERP · MES · SECS/GEM, facilities, experimental) unlock a few at a time. Each copy comes with a trait (refurbished, overclocked, calibrated, haunted...), and parts that belong together make **combos** (metrology right after a tooled step closes the loop; host + MES + ERP is the full stack). The line carries 3 parts to begin with and up to 25. The inspector shows a part's week with and without it, and a station what it brings to the line by week 10 |
| **Giga projects** (between runs only) | Big permanent projects: own sawmill, second shift, clean room, lights-out factory |

Between runs you can also tool up for the next **product**: classic hardwood, then smart LED, tracked travel,
mil-spec sealed and autonomous magnetic. Each is harder to make and worth more.

### Things worth knowing

- **Escapes hurt most.** The **coverage panel** between runs shows how much of each defect class your tests
  catch and which test would close a gap. Buy that test first.
- **Put a test right after the step that makes the fault.** Rework is easy there, and rarely works on an
  electronics fault once the set has been potted.
- **Tests can fail a good set.** Such a set usually passes its retest; it is the price of testing.
- **Stations wear.** Hover or tap a station on the 3D line, or open **Live stations & tester**, for its health; **Service**
  takes off half its wear, **Repair** ends a breakdown at once. A worn or broken station glows amber or red.
- **Events** start in about half the weeks and last 1-4 weeks. The outside world: a trade route shut by a ship
  wedged in a canal, tariffs, a supplier down, an AI startup buying up your parts, a cloud outage. Your own
  plant: an ESD outbreak (someone wore a fleece on the electronics floor), an AI-powered hack, a chatbot that
  rewrote the work instructions, firmware pushed on a Friday, a reply-all storm. Good news too: a viral clip, a
  trade deal, an AI scheduler that works and nobody dares touch. A **company holiday** stops the line and asks:
  the 🎰 casino (up to 10 spins of roulette with your bank; **Back to work** when you are done) or a **$50 cash
  prize**. An **HR manager** (shop, Staff) keeps the company away from the casino: the cash, with no stop.
- **Shareholders** (Staff, once you have tooled for the tracked travel set; $250,000 for the first) are owners, not
  staff: they stay through a shutdown, each adds 5% to the run review's bonus, and they unlock **🎩 Auto-restart
  runs**. With it ticked, a finished run starts the next by itself, hires the operators the line needs and buys
  another shareholder if the bank covers it: the plant farms on its own.
- **A boss** (Staff, from the first run) does the same for a set number of runs, then retires: a shift boss restarts
  10 runs ($1,500), a plant boss 25 (smart LED set), a site boss 100 (tracked travel), a regional boss 500
  (mil-spec) and the big boss 1,000 (autonomous). A higher level can replace a lower one; a retired boss can be hired
  again. The boss stays through a shutdown.
- **A part that needs a layer** (an MES, a SECS/GEM host, an ERP) wears a "needs ..." tag, and its inspector ends in
  a **Get ... →** link that opens the part to buy or fit. Before one has unlocked, it says when the first one does.
- **A choice locked behind a machine** (🔧 in the build spec, or a red machine chip in the shop) takes you to that
  machine in the line builder, with its upgrade lit and what the next Mk unlocks.
- **Weeks survived is the score.** A lit box at the top of the 3D factory keeps the count, with a bar filling toward
  your record (then toward the next rank: small shop at 5 weeks, proper works at 10, going concern at 15... immortal line
  at 100). The week the record falls, a new rank and round milestones get a cheer over the line. When the run ends
  the number counts up, big, with how it stands: a new record, "so close: 1 week short", its place among your last
  runs in a small chart, and the number to beat next time. It is first on the report card too, and beside Go.
- **The grade is stamped on the report card.** The inspector hovers first ("Inspecting...", longer for a better run,
  with the bonus line out of focus so nothing gives it away), then a rubber stamp slams down, the card is knocked,
  sparks fly and it sounds like what it is. Above the game's S the stamp has ratings of its own: **S+** from 90,
  **S++** from 95 (it lands twice) and **GOD** from 99 (three times, in every colour). The grade that sets the bonus
  and goes to the MES is still D to S.
- **Your tab stays yours.** Nothing switches the workbench's tab for you. When an upgrade card has to be picked the
  line waits and the Weekly report tab blinks; with auto-continue on, one of the cards is picked at random.
- **The floor terminal** (the bar at the bottom) opens the run the way a host does (HSMS select, S1F13, S2F41 START),
  and after every week adds a digest: the S6F11 lot report, quality against the limits, the stations that cost the
  most, costs, staff, alarms (S5F1) and the beerbots' odds. Its title bar shows where the run stands. Drag its top
  edge or press **⤢ size** to make it taller. It also takes typed commands, and runs none of them: each gets a
  developer's excuse (try `help`, `sudo`, `git push`, `rm -rf /`).
- **A greyed-out button is a shortcut.** When what it waits for can be got somewhere, the button stays grey (dashed,
  with a 🔒 and an arrow) and a click goes there: a part with no socket on the line lists the stations it fits and
  goes to the one you pick in the line builder; a wafer-fab step goes to the step before it; an improvement capped by
  its machine goes to the machine; anything of a later product goes to that product in Products; a brew goes to the
  beerbot. When there is nowhere to go (more runs to finish, HR's one beerbot) it says why. Buttons that only lack
  money say how much is missing.
- **Upgrade cards show their effects as chips**, green for what you gain and red for what it costs. Cards
  marked ⚖️ Trade-off give with one hand and take with the other (an AI copilot: +3 sets a week, all defects +15%).
- **A few shop items are on sale** after each run (a dot marks the tab).
- **Your progress is saved in the browser**: bank, upgrades, high scores and your leaderboard name. When a run
  ends the staff leave and the stock in house (materials and part options) is used up; machines, improvements,
  stations, robots and giga projects stay, and restocking something you had before costs less than the first time.

## The rules in full

The factory builds one of five products a run, each harder to make and worth more:

| Product | Tier | What it adds | Margin / return cost |
|---|---|---|---|
| 🎲 Classic hardwood set | 0 | Walnut board, inlay, checkers, dice, cube, cups | $25 / $40 |
| 💡 Smart LED set | 1 | PCBA under the board: LEDs light legal moves, Bluetooth app | $60 / $100 |
| 📡 Tracked travel set | 2 | GNSS + LTE-M tracker, battery pack, eSIM, geofence and tamper alerts | $120 / $220 |
| 🛡️ Mil-spec sealed set | 3 | Machined, hard-anodised IP67 case, gasket, potted electronics, secure element | $240 / $480 |
| 🧲 Autonomous magnetic set | 4 | Magnetic checkers on an XY gantry, Hall sensors, dice camera, AI opponent | $450 / $900 |

- The line is a catalogue of **145 stations** in process order (`src/factory/content.ts`), in eleven areas:
  board shop, SMT/PCBA, smart board, tracker, rugged case, mechatronics, assembly, sealing, environmental lab,
  final test, pack & ship. A run's **route** is every station of its product's tier or lower that comes with
  the product or has been bought, and that suits the board's material: 15 stations for a bare walnut classic set
  (stock, kiln, glue-up, CNC, carving, sanding, point painting, finishing, checkers, dice, hardware, felt, assembly,
  test, pack), up to about 140 for a fully equipped autonomous one.
- **Process** stations can give a set a defect of a **class** (SOLDER, RF, SEAL, MAGNET, AI...). **Test** stations
  catch only the classes they test for, and can false-fail a good set: pressure chamber, gasket compression,
  IP67, helium leak, RF test (frequency error, noise floor, TX power), Bluetooth, distance & relay, GNSS simulator,
  OTA chamber, SPI, AOI, X-ray, ICT, burn-in, salt fog, vibration, shock, HALT, magnet pull force, gantry
  repeatability, AI move test and more. Each shows its **readings** on the floor (`src/factory/measure.ts`).
  **Aid** stations (nitrogen reflow, ESD floor, robot dispenser...) cut other stations' defects.
- **Every step is a choice** (`src/factory/rivals.ts`). **40 rivals** can stand in 33 of the steps (a waterjet
  for the CNC router, a master carver, an AI vision fixture...); each gives something and costs something, unlocks
  with finished runs, and once bought swaps in for nothing. Every station also has **three upgrade levels with two
  paths each** (Speed or Precision, Automate or Lean, Overdrive or Craft for a machine; Sensitive or Forgiving,
  Stronger or Leaner for a test...). A test or aid of a higher tier with work on a lower product opens there after
  3, 6, 10 or 15 finished runs.
- **Parts** (`src/factory/modules.ts`) are modifiers fitted to stations: **189** in 10 categories, from carbide bits
  to an ERP, an MES and SECS/GEM hosts, up to experimental ones. A test has two sockets, a machine one per Mk, and
  the **plant row** at the end of the line has 8 for plant-wide parts. The line carries 3 parts at first and can be
  extended to 25. Each copy comes with a trait (standard, or one of 9 others: refurbished, overclocked, calibrated, haunted...), parts that belong
  together make **14 combos**, a part that needs a layer (an ERP needs an MES, an MES a SECS/GEM host) idles
  without it, and big tools draw power: over the supply the line browns out.
- A defect no test catches goes to a customer and comes back as a return. Rework is easy when a test sits right
  after the step that made the fault, rarely works on an electronics fault after potting, and a false-failed set
  usually passes its retest. The between-runs **coverage panel** shows how much of each class the line catches
  and which test would fix a gap.
- Time goes **week by week** (one lot = one week, about 10 sets to start with). A set is **good**, **reworked**,
  **scrapped** or an **escape**. Defect rates climb every week; when **scrap + escapes** reach **20% of the last 3
  weeks**, the factory goes on **quality hold**. After each week the line stops on a **weekly report**: output,
  money (sales, parts & materials, wages, returns), what went wrong and where, and what is coming.
- **Events** start in about 5 weeks in 10 and last 1-4 weeks (27 of them): part shortage, company holiday, tariff on a
  material or a part, supplier down (switch material), breakdown, flu, a shut trade route (everything bought in costs
  40% more), an ESD outbreak (electronics and finishing defects +80%), an AI-powered hack, a cloud outage, a chatbot
  rewriting the work instructions, a hallucinating inspection AI (tests fail twice as many good sets), firmware pushed
  on a Friday, consultants, a crypto-mining intern, a reply-all storm; bulk deal, rush order, visiting master, audit
  passed, a viral clip, a trade deal, an AI scheduler that works, an open-source fix, a conference talk.
- Every set has a **build spec**, changeable any week: the **board material** (walnut, bamboo, mahogany, polymer,
  aluminium, carbon fibre, malachite & onyx; each makes its blank its own way) and one option for each of **points,
  finish, checkers, dice, hardware and lining** (28 options). Each choice has a part cost, a price, an effect on
  sets a week and on defects, and the **tools** it needs. The parts used at every station add up to the **cost of
  a set**, paid for every set started.
- The build spec's **📑 Bill of materials** opens to every part of a set: the station that uses it, where it comes
  from (bought in, a build-spec pick, fab consumables, or chips from your own wafer fab), its price this week against
  list and what moved it (a shut trade route, a trade deal, giga projects, parts, robots, own silicon), its share of
  a set, a week's spend, and the defects made at its station this run. The MES keeps it every week (`lot_bom`), and
  the dashboard's Parts page shows where the parts money went.
- Every step has a **machine with three tiers** (24 ladders, 72 machines: kilns, presses, mills, printers, dice
  mills, kitting, SMT lines...). A higher Mk makes more sets, fewer defects, needs fewer people and unlocks
  materials and options. The line needs **staff** (wages every week; short-handed lines make fewer sets and more
  defects; extra hands help less and less).
- Every 2 weeks you pick **1 of 3 upgrade cards** (the code and the MES call them kaizens; 33 cards, some of them a mixed blessing).
- The **shop is open during the run** (weekly profit goes to the bank as it is made): machines, improvement levels
  (13 improvements, 5 levels), test and aid stations, materials, part options and staff; what you buy is on the line
  from the next week. Between runs you can also tool up for the next **product** and build **giga projects** (own
  sawmill, hardware foundry, polymer plant, second shift, clean room, lights-out factory...). A few shop items are
  on sale after each run. Score = sets shipped in one run.
- **Owners and bosses** restart runs by themselves. **Shareholders** (from the tracked travel set, $250,000 for the
  first) stay through a shutdown, add 5% each to the run review's bonus and unlock auto-restart for good. A **boss**
  does it for a set number of runs and retires: 10, 25, 100, 500 or 1,000 runs, by level, from the first run.

## The plant systems around it

```
 browser (React)  ──HTTP──►  ┌──────────── MES server (Node/TS) ────────────┐
                             │  /api/events /api/dashboard /api/analytics   │
                             │  /api/leaderboard  /api/tools/...            │
 line ×N (headless) ─HSMS──► │  HSMS host: S1F13, S6F11, S5F1, S2F41        │──► MariaDB (or memory)
     ◄──── S2F41 START/STOP ─┤  stores runs, lots, defects, kaizens,        │     v_* views for BI
                             │  equipment, alarms                           │
                             └──────────────────────────────────────────────┘
```

- **MES** (`server/mes/`): records each run, each lot's outcome counts and defect codes, kaizen picks,
  equipment state and alarms. Both the browser and the headless lines report to it.
- **Headless production lines** (`tools/line.ts`) are the factory's equipment. Between runs each one buys
  tests for the defect classes it barely catches, then the next product, then the cheapest upgrade
  (`progress.ts` `nextPurchase`), so lines climb the product ladder on their own. They run the same simulation
  and report over **SECS/GEM**: establish communications (S1F13), event reports (S6F11) for run started,
  lot completed, kaizen picked and run ended, alarms (S5F1) for the quality warning and the quality hold.
  The MES can send them remote commands (S2F41 START / STOP).
- **MES dashboard** tab, eleven pages. **Overview**: line yield, first-pass yield, rolled throughput yield, escape
  rate, yield by station, defect Pareto, an I-MR control chart of lot failure rate, kaizen effect, high scores,
  equipment with alarms, recent runs. Then ten **analytics** pages with over 100 figures read from the run detail
  (below): Money, Quality, Stations, Materials & spec, People & robots, Events & upkeep, Shop & plant, Parts, Run
  reviews and Data. Every chart has a Table switch.
- **Run detail** (`src/telemetry/detail.ts`, `server/mes/detailTables.ts`): on top of the four book-keeping events
  a run reports what its plant is made of (`PLANT_REPORTED`), every week in full (`LOT_DETAIL`: sales, parts, wages
  and returns; staffing and payroll; what moved the lot size; the events going on; the build spec; every station's
  wear and defect chance; and for every fault where it was made, what caught it and how the set ended), every
  purchase (`PURCHASE`), every paid repair or service (`MAINTENANCE`) and the run review (`RUN_REVIEWED`). The MES
  keeps them in twelve tables (migration `007_run_detail.sql`) and answers the analytics at `/api/analytics`.
- **Counter and leaderboard** (`GET /api/leaderboard`, `src/ui/leaderboard.tsx`): every week anyone has played
  (shown in the header) and the best finished runs by sets shipped. A browser run carries the name its player gave
  (letters, digits, spaces and `. _ -`, 20 at most; migration `008_players.sql`). On the demo the record is the
  visitor's own browser, unless the site is built with `GLOBAL_MES_URL` (a repository variable) pointing at a real
  MES started with `CORS_ORIGIN=https://<owner>.github.io`: then the demo reports there and shows everyone's.

## Install

What a machine needs before anything here runs:

| Requirement | Version | Needed for |
|---|---|---|
| **Node.js** | 24 or newer (`.nvmrc` says 24) | Everything. Node runs the TypeScript server and tools directly, so there is no build step for them. Node 22 is not supported. |
| **npm** | the one that ships with Node 24 | Installing the packages below |
| **Git** | any recent | Getting the code; the commit hook |
| A browser with **WebGL** | Chrome, Edge, Firefox or Safari, current | The 3D line and the rendered set. Without WebGL the game still plays: it falls back to the flat station grid and a flat picture of the set. |
| **Docker** with Compose | optional | `docker compose up`: front end, backend, a MariaDB cluster (1 primary + 3 backups with failover and backups), an analytics node and two lines, each in its own container ([docs/DATABASE.md](docs/DATABASE.md)) |
| **MariaDB** 10.11+ or **MySQL** 8.4 | optional | Keeping MES data between restarts (`DATABASE_URL`). Without it the MES keeps data in memory. Migration 006 has so far been run only on MariaDB 11 and 11.4 (see `docs/TODO.md`). |

First-time setup, on Windows, macOS or Linux:

```bash
git clone https://github.com/raykatzcodes-afk/gammon-gauntlet.git
cd gammon-gauntlet
npm install                             # the packages in the tables below
git config core.hooksPath .githooks     # once per clone: refuses commits that would track private files
npx playwright install chromium         # only for `npm run swarm` (the browser soak test)
npm test                                # should pass, with a few "expected fail" (open findings)
```

Then see **Run it** below. Check a setup with `node --version` (v24 or newer) and `npm run typecheck`.

Packages the game and the MES run on (`dependencies` in `package.json`):

| Package | Version | What it is for |
|---|---|---|
| `react` | ^19.2.8 | The game and the dashboard |
| `react-dom` | ^19.2.8 | Renders them in the browser |
| `three` | ^0.187.0 | The 3D line and the rendered set (loaded when a run starts) |
| `mysql2` | ^3.15.0 | The MES store on MariaDB or MySQL (only used when `DATABASE_URL` is set) |

Packages for building, testing and checking (`devDependencies`):

| Package | Version | What it is for |
|---|---|---|
| `typescript` | ~6.0.2 | Type checking (`npm run typecheck`); Node runs the `.ts` files itself |
| `vite` | ^8.3.0 | Dev server and production build |
| `@vitejs/plugin-react` | ^6.1.1 | React support for Vite |
| `vitest` | ^5.0.3 | Tests (`npm test`) |
| `@vitest/coverage-v8` | ^5.1.2 | Coverage in CI |
| `eslint, @eslint/js, typescript-eslint, eslint-plugin-react-hooks, globals` | ^9.39.5 | Lint (`npm run lint`) |
| `playwright` | ^1.66.0 | The swarm soak test and screenshots; needs a browser download (below) |
| `@types/node, @types/react, @types/react-dom, @types/three` |  | Types only |

Ports used by default: 5173 (the game in dev), 8080 (MES HTTP and the built game), 5000 (HSMS, the lines). Change the
MES ones with `PORT` and `HSMS_PORT`. Everything is on the public npm registry; nothing needs an account or a key.

## Run it

Needs Node 24 (it runs the TypeScript server directly).

```bash
npm install
npm run server          # MES: HTTP on 8080, HSMS on 5000, data in memory
npm run dev             # the game at http://localhost:5173 (proxies /api to the server)
npm run line            # a headless production line: 5 runs, reported over HSMS
DEVICE_ID=2 npm run line                                      # a second line
curl -X POST "localhost:8080/api/tools/LINE-02/START?runs=3"  # host command (S2F41) to a line
```

The dashboard is the **MES dashboard** tab, or `/#mes`.

With Docker, the whole factory, each service in its own container: the front end (nginx), the backend (the MES),
the database cluster (`db-1` .. `db-4`: 1 primary + 3 backups, a failover controller, periodic backups), an
analytics node and two lines:

```bash
docker compose up --build             # the first build takes a few minutes
docker compose up --scale line=5      # more lines
npm run stack -- up soak-1            # a stack of its own for a run: own ports, volumes and shared folder
npm run stack -- down soak-1
```

Then open http://localhost:8080 (game) or http://localhost:8080/#mes.

| In Docker | Default stack | A stack from `npm run stack -- up <name>` |
|---|---|---|
| Game and dashboard (front end) | http://localhost:8080 | the address it prints, from 18000 |
| MES API (backend) | http://localhost:8081/api/health | next port up (18001) |
| HSMS, where lines connect | localhost:5000 | 18002 |
| Database nodes `db-1` .. `db-4` | localhost:3311-3314 | 18011-18014 |
| Analytics node (ColumnStore) | localhost:3315 | 18015 |
| Logs and database backups | `shared/default/` | `shared/<name>/` |

Everyday commands:

```bash
docker compose ps                         # every container, its state and ports
docker compose logs -f backend            # follow one service (db-failover shows the cluster's decisions)
docker compose down                       # stop; the data stays in Docker's volumes
docker compose down -v                    # stop and delete the data: a fresh database next time
npm run stack -- list                     # every stack started with npm run stack, and its ports
npm run stack -- up play --lines 0        # a stack with an empty database and no automatic lines, to play in
```

See what the database collected (account `mes`, password `mes-dev-password`, database `mes`; the same settings
work in a GUI such as DBeaver or HeidiSQL on host `127.0.0.1` and the port above):

```bash
docker compose exec db-1 mariadb -umes -pmes-dev-password mes -e "SELECT run_id, stack, product, outcome, lots, shipped, line_yield_pct FROM run_results ORDER BY result_id DESC LIMIT 10"
```

Try the failover: `docker kill gammon-gauntlet-db-1-1` while a run is going. The game pauses for a few seconds
and carries on with a backup as the new primary; `docker start gammon-gauntlet-db-1-1` brings the old one back as
a backup. What each container does, how failover and backups work, and the limits:
[docs/DATABASE.md](docs/DATABASE.md). The database passwords in `docker-compose.yml` are for development.

## Tests

```bash
npm test                # factory rules, upgrade shop, SECS-II/HSMS codec, GEM reports, API, MES stores, seed soak
npm run typecheck
npm run lint
TEST_DATABASE_URL=mysql://user:pass@localhost:3306/scratch npm test   # also runs the MariaDB store tests (wipes its tables)
TEST_MIGRATE_DATABASE_URL=mysql://user:pass@localhost:3306/scratch2 npx vitest run server/db   # migrations (drops everything)
TEST_DOCKER_FAILOVER=1 npx vitest run server/db/cluster/failover.docker.test.ts   # needs Docker: kills the primary database of a stack of its own
```

`npm test` also runs the failover rules, the controller and the MES's database router against a cluster of nodes
in memory that the tests kill and restart (`server/db/cluster/failover.test.ts`).

CI (`.github/workflows/ci.yml`) runs the type check and every test, including the MariaDB store against a real
MariaDB 11 service container, then builds the Docker image, smoke-tests the Compose stack (lines must reach
the MES over HSMS and their lots must show up in the dashboard) and runs the failover drill (the primary database
is killed while runs keep coming; a backup must take over and no run may be lost). `.gitlab-ci.yml` is a larger GitLab pipeline
that runs on every merge to `main` (MariaDB 10.11-11.8 and MySQL 8.4, Node 22/24/26, seed soak, Docker smoke tests, security scans); see
[docs/CI.md](docs/CI.md).

Before your first commit in a clone, turn on the private-file check: `git config core.hooksPath .githooks`.
It refuses a commit that would track a `.env` file, a key, or anything `.gitignore` names (paths only, never contents).

## Database

In Docker the MES runs on a cluster: one primary and three backups that copy from it, a controller that promotes a
backup when the primary is lost, periodic backups to the shared folder, and four storage engines (InnoDB for the
books, MyRocks for the event log, ColumnStore and Spider for the reporting copy). Every finished run gets one row
in `run_results`. All of it is in [docs/DATABASE.md](docs/DATABASE.md). `DATABASE_NODES=db-1,db-2,db-3,db-4` tells
the MES the cluster's nodes; without it the MES uses the one server in `DATABASE_URL`:

`DATABASE_URL=mysql://user:pass@host:3306/db` selects MariaDB (10.11 or newer) or MySQL 8.4; the schema is
migrated at start-up. MySQL 8.4 logs users in with `caching_sha2_password`, which over a plain connection needs
the server's RSA key, so connect over TLS (the official MySQL image has a certificate):
`mysql://user:pass@host:3306/db?ssl={"rejectUnauthorized":false}` (URL-encode the braces and quotes if your
tool needs it).

That URL encrypts the connection but accepts any server certificate. To also verify the server, set
`DATABASE_CA` to the CA certificate (PEM) that signed it, for example `DATABASE_CA=/etc/mes/db-ca.pem`. The MES
then refuses a server it can't verify, and a `rejectUnauthorized:false` left in the URL no longer switches
verification off.

## Where things are

| Path | What |
|---|---|
| `src/factory/content.ts` | Products, defect classes, the station catalogue, materials, part options, machines, staff, events, giga projects, upgrades, kaizen cards, the base numbers |
| `src/factory/measure.ts` | The readings test stations show (seeded from the serial, never touches the run's RNG) |
| `src/factory/sim.ts` | The factory rules: one set through the line, a lot, the shutdown rule, `FactoryRun` |
| `src/factory/progress.ts` | Buying levels, stations and products; test coverage report; the headless lines' buying strategy |
| `src/ui/` | `FactoryView` (the game), `DashboardView` (SVG charts), `save.ts` (bank, levels, high scores) |
| `src/telemetry/` | Run events (the MES contract) and the browser's background reporter |
| `src/demo/` | The demo build (`npm run demo`, `npm run build:demo`, GitHub Pages): the MES's in-memory store run in the page behind the server's routes, three simulated lines, the player's runs kept in the browser |
| `server/secs/` | `secs2.ts` SECS-II item codec, `hsms.ts` HSMS framing + connection, `gem.ts` GEM messages and reports |
| `server/host.ts` | The HSMS host: establish comms, event reports, alarms, remote commands |
| `server/mes/` | The MES store interface, in-memory and MariaDB implementations, Pareto, RTY and I-chart maths |
| `server/db/migrations/` | Schema and reporting views, applied at start-up |
| `server/db/cluster/` | The database cluster: failover rules (`topology.ts`), the controller, the MES's router, their log |
| `server/db/engines.ts`, `server/db/analytics/` | Which table lives in which storage engine; the loader that fills the ColumnStore copy over a Spider link |
| `docker/db/`, `docker/frontend/` | The database images (cluster node, analytics node), the backup script, the front end's nginx settings |
| `docker-compose.yml`, `tools/stack.ts` | Every service in its own container; a stack for each run (`npm run stack`) |
| `tools/line.ts` | A headless production line (equipment) |

## SECS/GEM details

- **HSMS** (SEMI E37): 4-byte length, 10-byte header (session id, W-bit + stream, function, PType, SType,
  system bytes), SECS-II body. Select, linktest and separate are handled; T3 reply timeout is 10 s.
- **SECS-II** (SEMI E5): L, A, B, BOOLEAN, I1/I2/I4/I8, U1/U2/U4/U8, F4/F8, with 1-3 length bytes. Tests check
  the exact bytes against the standard's format codes.
- **GEM** (SEMI E30) messages used: S1F1/F2, S1F13/F14, S2F41/F42, S5F1/F2, S6F11/F12, S9F3/F5/F7. Report
  layouts are fixed in `gem.ts` (as if already defined with S2F33/S2F35). CEIDs 1001-1004 (run started, lot
  completed, kaizen picked, run ended), RPTIDs 101-104, ALID 1 = quality warning, ALID 2 = quality hold.
  Since SOFTREV 0.4.0 a lot report ends with the lot's route when it changed since the last report (a new board
  material, a station bought mid-run); migration `004_lot_routes.sql` makes station yield count each lot against
  the route it ran.
  Since SOFTREV 0.5.0 CEIDs 1010-1014 (RPTIDs 110-114) carry the run detail: plant reported, lot detail, purchase,
  maintenance and run reviewed. Their variables are one structured item (whole numbers as I4, text as A, yes/no as
  BOOLEAN, a list as `<L <A arr> ...>`, a record as `<L <A obj> <L <A name> value>...>`), so the layout can grow
  without a new report definition; the host checks every one like an event from a browser.
  CLOCK uses the 16-character `YYYYMMDDhhmmsscc` form.
- Lines dial in to the host here (the host is passive). In a real fab the host usually connects out to each
  tool; HSMS allows either, and this way the lines scale with `--scale`.

## Reporting / BI

`003_products_routes.sql` adds `runs.product` and `run_stations` (each run's route), so `v_station_yield`
judges each station on the sets that went through it, and adds `v_product_output`.
`002_reporting_views.sql` creates `v_station_yield`, `v_defect_pareto`, `v_line_yield`, `v_lot_failure`,
`v_kaizen_effect`, `v_high_scores` and `v_daily_output`. Point Power BI (MySQL/MariaDB connector) or any BI
tool at the database and import them. The in-app dashboard reads the same numbers through `/api/dashboard`.

`007_run_detail.sql` adds the run detail, one fact to a row and ready to import: `lot_details` (a week's money,
staffing, limits and line), `lot_stations` (every station in every week: wear, defect chance, defects made and
caught), `lot_flow` (where each fault was made, what caught it, how the set ended), `lot_classes`, `lot_events`,
`lot_maintenance`, `lot_options`, `plant_items`, `purchases`, `maintenance_actions`, `run_reviews` and
`review_parts`. `/api/analytics` answers about thirty grouped sums over them (`ROWSETS` in
`server/mes/detailTables.ts`; the in-memory MES runs the same descriptions, so both give the same figures).

## License

MIT. See [LICENSE](LICENSE).
