// The tutorial for first-time players: a tour of steps, each pointing at one thing on the page.
// A step either waits for the player to do something (press Go, open a tab), or has a Next button.
// The steps read the page itself (is the HUD up? is this tab selected?), so the game's code only
// marks what they point at with data-tour attributes and never has to drive the tour.
//
// This file is the pure half (steps, and which one is current); Tutorial.tsx draws it.

/** Whether a visible element matches the selector. */
export type Query = (selector: string) => boolean;

export interface TourStep {
  id: string;
  title: string;
  text: string;
  /** What it points at (the first visible match). None: a card in the middle of the screen. */
  target?: string;
  /** Shown while the step is not ready yet (the run has not got there). */
  wait?: string;
  /** The step can be shown (default: always). */
  ready?: (q: Query) => boolean;
  /** The player did what it asks: on to the next step. Steps without one have a Next button only. */
  done?: (q: Query) => boolean;
  /** Done once its target has been on the screen and is gone again (a card picked, a button used). */
  doneWhenGone?: boolean;
  /** No longer makes sense (the run it is about has ended): passed over. */
  skip?: (q: Query) => boolean;
  /** Shown over the MES dashboard too (the rest only on the factory floor). */
  anywhere?: boolean;
  /** What the Next button says (default "Next"). */
  next?: string;
}

const running = (q: Query) => q('.hud');
const between = (q: Query) => q('[data-tour="go"]');
/** A run has ended and its review is up. */
const ended = (q: Query) => between(q) && q('.between > .summary');
const tab = (id: string) => `[data-tour="tab-${id}"]`;

export const TOUR: readonly TourStep[] = [
  {
    id: 'welcome',
    title: '👋 Welcome, plant manager',
    text: 'You run a factory that builds backgammon sets. Each run is a string of weeks; between runs you spend what it earned on a better line. This tour takes about two minutes, and you play while it runs.',
    next: 'Show me around',
  },
  {
    id: 'go',
    title: 'Start your first run',
    text: 'Your line is already built: stations that turn walnut into backgammon sets. The bank is empty, so there is nothing to buy yet. Press Go to run week 1.',
    target: '[data-tour="go"]',
    done: running,
  },
  {
    id: 'line',
    title: 'The line',
    text: 'Sets ride the belt from board stock to shipping, and the operators walk to the machines. Point at a machine to see its health and to service or repair it: a worn machine puts more defects into the sets.',
    target: '.stage3d',
    ready: running,
    skip: ended,
  },
  {
    id: 'fail',
    title: 'Keep failures under the line',
    text: 'Every station can put a defect into a set, and defects get more common every week. If too many sets fail over the last 3 weeks, the factory shuts down and the run ends. Test stations catch defects before they reach a customer.',
    target: '[data-tour="fail"]',
    ready: running,
    skip: ended,
  },
  {
    id: 'report',
    title: 'The weekly report',
    text: 'At the end of each week the line stops and its report is in this tab: what you made and earned, and under "What went wrong, and where" the station each lost set came from. That is where to spend next.',
    target: '[data-tour="dock-report"]',
    wait: 'Week 1 is running. At the end of it, the line stops for a report.',
    ready: (q) => q('.s3-next'),
    skip: ended,
  },
  {
    id: 'next-week',
    title: 'On to the next week',
    text: 'Press this to start the next week. Every 2 weeks you pick an upgrade card first.',
    target: '.s3-next',
    ready: (q) => q('.s3-next'),
    doneWhenGone: true,
    skip: ended,
  },
  {
    id: 'upgrade',
    title: 'Pick an upgrade',
    text: 'The line waits for you to pick an upgrade card: they are in the Weekly report tab, which blinks. Pick one. It lasts until this run ends, so pick the one that fixes what the report says goes wrong.',
    // The cards when the weekly report is open; else its tab, which blinks while a card waits.
    target: '.dock-pane:not([hidden]) .week-upgrade, [data-tour="dock-report"].blink',
    wait: 'Every 2 weeks the line offers you an upgrade card. Play on.',
    ready: (q) => q('.week-upgrade'),
    doneWhenGone: true,
    skip: ended,
  },
  {
    id: 'autoweek',
    title: 'Let the weeks run',
    text: 'Tick this to run week after week without stopping. The line still stops when there is an upgrade card to pick.',
    target: '[data-tour="autoweek"]',
    ready: running,
    skip: ended,
  },
  {
    id: 'shop-mid',
    title: 'Spend while it runs',
    text: 'The shop is open during a run too: tools, test stations, staff and materials. Whatever you buy stays yours for every run after this one.',
    target: '[data-tour="shop-btn"]',
    ready: running,
    skip: ended,
  },
  {
    id: 'stop',
    title: 'How a run ends',
    text: 'A run ends when failures pass the limit, or when you press Stop run. The bank and all you bought carry over. Play this run out; the tour carries on when it ends.',
    target: '[data-tour="stop"]',
    ready: running,
    done: ended,
    next: 'Got it',
  },
  {
    id: 'review',
    title: 'Run review',
    text: 'How the run went, week by week, and why it stopped. Now spend the bank on a better line.',
    target: '.between > .summary',
    wait: 'The tour carries on when this run ends.',
    ready: ended,
  },
  {
    id: 'build-tab',
    title: 'Build the line',
    text: 'Open Build the line.',
    target: tab('line'),
    ready: between,
    done: (q) => q(`${tab('line')}[aria-selected="true"]`),
  },
  {
    id: 'belt',
    title: 'Stations',
    text: 'Solid tiles are your stations. Dashed ones are steps, tests and aids you can add: drag one from the bin below onto the line, or click it and press Install. Click any station to see its rivals, upgrade paths and parts.',
    target: '.belt',
    ready: between,
  },
  {
    id: 'parts',
    title: 'Parts',
    text: 'Parts plug into the sockets on stations and change what they do, each with a cost. Open the Parts drawer.',
    target: '[data-tour="drawer-parts"]',
    ready: between,
    done: (q) => q('[data-tour="drawer-parts"][aria-selected="true"]'),
  },
  {
    id: 'needs',
    title: 'Parts that need something',
    text: 'Some parts need a layer under them in the plant row, like an MES or a SECS/GEM host. A card marked "needs …" does nothing without it: click the card, then the "Get …" link, and you go straight to the part to buy.',
    target: '.partgrid',
    ready: between,
  },
  {
    id: 'shop',
    title: 'The shop',
    text: 'Machines and their Mk upgrades, test stations, materials, staff, robots, and later the bosses and shareholders that restart runs for you.',
    target: tab('shop'),
    ready: between,
  },
  {
    id: 'products',
    title: 'Product & build spec',
    text: 'Tool up for a smarter product (LED boards, GPS trackers...) for a bigger margin a set. Each new product unlocks more stations and parts. Under the products is the build spec: the board material and the parts each set is made of, with its bill of materials.',
    target: tab('products'),
    ready: between,
  },
  {
    id: 'review-tab',
    title: 'The run review stays here',
    text: 'The review of your last run is kept in this tab until the next one ends: profit and failures week by week, and the causes, biggest first. Come back to it before you spend.',
    target: tab('review'),
    ready: between,
    // No run has ended yet (the tour was restarted before the first one): nothing to show.
    skip: (q) => between(q) && !q(tab('review')),
  },
  {
    id: 'mes',
    title: 'Run statistics in the MES',
    text: 'Every week of every run reports to the MES, as a real line reports to a fab\'s MES over SECS/GEM. The MES dashboard shows the statistics across all your runs: yield by station, the defect Pareto, the weekly failure rate, which upgrade cards made runs last, and the recent runs. Open it.',
    target: '[data-tour="mes-tab"]',
    done: (q) => q('[data-tour="mes-tab"][aria-selected="true"]'),
    anywhere: true,
  },
  {
    id: 'end',
    anywhere: true,
    title: "🎓 That's the tour",
    text: 'Back on the Factory floor, spend what you earned and press Start next run. Switching to the MES dashboard never stops a run. Take the tour again with 🎓 Tutorial at the top of the page.',
    next: 'Finish',
  },
];

/**
 * The step to show: from `at` on, steps that are done or no longer make sense are passed over.
 * `gone` holds the ids of doneWhenGone steps whose target has been seen. Returns TOUR.length at the end.
 */
export function currentStep(at: number, q: Query, gone: ReadonlySet<string>, steps: readonly TourStep[] = TOUR): number {
  let i = at;
  while (i < steps.length) {
    const s = steps[i];
    const seenAndGone = s.doneWhenGone && gone.has(s.id) && !(s.target && q(s.target));
    if (s.skip?.(q) || s.done?.(q) || seenAndGone) i++;
    else break;
  }
  return i;
}

/** Saved between visits: how far the player got, and whether the tour is over (finished or skipped). */
export interface TourSave {
  at: number;
  over: boolean;
}
const KEY = 'gammon-gauntlet-tutorial';

export function loadTour(): TourSave | null {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<TourSave> | null;
    if (!raw || typeof raw.at !== 'number') return null;
    return { at: Math.max(0, Math.min(TOUR.length, Math.floor(raw.at))), over: !!raw.over };
  } catch {
    return null;
  }
}
export function storeTour(t: TourSave): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(t));
  } catch {
    // Private mode: the tour just starts again next time.
  }
}

/** Whether the tour starts by itself: a player who has never finished a run and never closed it, or one partway through it. */
export const tourOnArrival = (saved: TourSave | null, runs: number) => (saved ? !saved.over : runs === 0);

/** The event the 🎓 Tutorial button sends: the tour starts again from the top. */
export const TOUR_EVENT = 'gg-tutorial';
