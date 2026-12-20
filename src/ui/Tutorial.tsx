// The tutorial's card and the ring around what it points at (steps in tutorial.ts). It looks at the
// page four times a second: which step is current, whether its target is on screen and where. The
// ring lets clicks through, so the player does each thing on the real button. Drawn in a portal on
// <body> so the app's zoom (fit.ts) does not move it off its target.

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { TOUR, TOUR_EVENT, currentStep, loadTour, storeTour, tourOnArrival, type Query, type TourSave } from './tutorial.ts';

/** The first match that is drawn (panes of the other screen are in the page, hidden). */
function firstVisible(selector: string): HTMLElement | null {
  for (const el of document.querySelectorAll<HTMLElement>(selector)) if (el.getClientRects().length > 0) return el;
  return null;
}
const query: Query = (s) => firstVisible(s) !== null;

interface View {
  i: number;
  ready: boolean;
  box: { x: number; y: number; w: number; h: number } | null;
}
const same = (a: View | null, b: View) =>
  !!a && a.i === b.i && a.ready === b.ready && JSON.stringify(a.box) === JSON.stringify(b.box);

const CARD_W = 340;

export function Tutorial({ shown, runs }: { shown: boolean; runs: number }) {
  const [tour, setTour] = useState<TourSave | null>(() => {
    const saved = loadTour();
    return tourOnArrival(saved, runs) ? (saved ?? { at: 0, over: false }) : null;
  });
  const [view, setView] = useState<View | null>(null);
  const gone = useRef(new Set<string>());
  const scrolled = useRef(-1);

  // 🎓 Tutorial at the top of the page: from the start again.
  useEffect(() => {
    const again = () => {
      gone.current = new Set();
      scrolled.current = -1;
      setTour({ at: 0, over: false });
    };
    window.addEventListener(TOUR_EVENT, again);
    return () => window.removeEventListener(TOUR_EVENT, again);
  }, []);

  useEffect(() => {
    if (tour) storeTour(tour);
  }, [tour]);

  const at = tour && !tour.over ? tour.at : null;
  // Off the factory floor (the MES dashboard) only the steps marked anywhere show.
  const visible = shown || (at !== null && !!TOUR[at]?.anywhere);
  useEffect(() => {
    if (at === null || !visible) return;
    const look = () => {
      const i = currentStep(at, query, gone.current);
      if (i !== at) {
        setTour({ at: i, over: i >= TOUR.length });
        return;
      }
      const step = TOUR[i];
      const ready = step.ready?.(query) ?? true;
      const el = ready && step.target ? firstVisible(step.target) : null;
      if (el && step.doneWhenGone) gone.current.add(step.id);
      if (el && scrolled.current !== i) {
        scrolled.current = i;
        const r = el.getBoundingClientRect();
        if (r.top < 0 || r.bottom > window.innerHeight) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
      const r = el?.getBoundingClientRect();
      const next: View = { i, ready, box: r ? { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) } : null };
      setView((v) => (same(v, next) ? v : next));
    };
    look();
    const t = setInterval(look, 250);
    window.addEventListener('scroll', look, true);
    window.addEventListener('resize', look);
    return () => {
      clearInterval(t);
      window.removeEventListener('scroll', look, true);
      window.removeEventListener('resize', look);
    };
  }, [at, visible]);

  if (at === null || !visible || !view || view.i !== at) return null;
  const step = TOUR[at];
  const nextStep = () => setTour({ at: at + 1, over: at + 1 >= TOUR.length });
  const quit = () => setTour({ at, over: true });
  const box = view.box;
  const middle = !step.target;
  // The card sits under its target, or over it when there is no room below, else in the corner.
  let pos: React.CSSProperties = {};
  if (box && !middle) {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const left = Math.max(8, Math.min(vw - CARD_W - 8, box.x + box.w / 2 - CARD_W / 2));
    if (box.y + box.h + 230 < vh) pos = { left, top: box.y + box.h + 12 };
    else if (box.y > 240) pos = { left, bottom: vh - box.y + 12 };
    else pos = { right: 16, bottom: 16 };
  }
  const waiting = !view.ready && !!step.wait;
  return createPortal(
    <>
      {middle && <div className="tour-backdrop" />}
      {box && !middle && (
        <div className="tour-ring" style={{ left: box.x - 6, top: box.y - 6, width: box.w + 12, height: box.h + 12 }} aria-hidden />
      )}
      <div
        className={`tour-card ${middle ? 'middle' : ''} ${!box && !middle ? 'corner' : ''} ${waiting ? 'waiting' : ''}`}
        style={pos}
        role="dialog"
        aria-label="Tutorial"
      >
        <div className="tour-head">
          <b>{step.title}</b>
          <span className="tour-count">
            {at + 1} / {TOUR.length}
          </span>
        </div>
        <p>{waiting ? step.wait : step.text}</p>
        <div className="tour-actions">
          {at < TOUR.length - 1 && (
            <button type="button" className="linkish tour-skip" onClick={quit}>
              Skip tutorial
            </button>
          )}
          {step.done || step.doneWhenGone || waiting ? (
            <button type="button" className="quiet" onClick={nextStep}>
              {step.next ?? 'Skip this step'}
            </button>
          ) : (
            <button type="button" className="primary" onClick={at === TOUR.length - 1 ? quit : nextStep}>
              {step.next ?? 'Next'}
            </button>
          )}
        </div>
      </div>
    </>,
    document.body,
  );
}
