// The run's grade as the inspector's rubber stamp. It does not just appear: the inspector hovers over the report card
// first (longer for a better run), then the stamp slams down, the card is knocked, sparks fly and it sounds like what
// it is, from a dull thud for a D to the works for GOD (stamp.ts has the numbers). Loaded with the report card.
//
// Its `.grade` holds the rating and the score and nothing else, and is in the page from the start (the playtest bot
// reads the first `.review .grade`: F-054).

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { RunReview } from '../factory/review.ts';
import { soundOn } from './sound.ts';
import { sparkAt, stampShow, stampTier } from './stamp.ts';
import './GradeStamp.css';

/** The stamp's sounds: a drum roll while the inspector hovers, a thud for each landing, then a tune for the rating. */
function stampSound() {
  let ctx: AudioContext | null = null;
  const tone = (freq: number, dur: number, type: OscillatorType, vol: number, at = 0, to?: number) => {
    if (!soundOn()) return;
    try {
      ctx ??= new AudioContext();
      const t = ctx.currentTime + at;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t);
      if (to) osc.frequency.exponentialRampToValueAtTime(to, t + dur);
      gain.gain.setValueAtTime(vol, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + dur + 0.02);
    } catch {
      // No audio device, or the browser has not allowed sound yet.
    }
  };
  const note = (semis: number) => 262 * 2 ** (semis / 12);
  return {
    /** A roll that tightens and rises toward the landing. */
    roll(ms: number) {
      for (let t = 0, gap = 120; t < ms - 80; t += gap, gap = Math.max(34, gap * 0.9)) tone(150 + (t / ms) * 240, 0.05, 'square', 0.025, t / 1000);
    },
    /** Rubber on paper on a desk: lower and louder with power. */
    thud(power: number, at = 0) {
      tone(110 - power * 6, 0.32 + power * 0.03, 'sine', 0.22 + power * 0.03, at, 38);
      tone(70, 0.08, 'square', 0.06 + power * 0.01, at);
    },
    /** What the rating sounds like, after the last landing. */
    tune(power: number, at: number) {
      if (power === 0) return [0, -4, -9].forEach((s, i) => tone(note(s - 12), 0.34, 'sawtooth', 0.05, at + i * 0.22));
      if (power === 1) return [0, -2].forEach((s, i) => tone(note(s), 0.25, 'triangle', 0.07, at + i * 0.16));
      const run = [0, 4, 7, 12, 16, 19, 24, 28, 31, 36].slice(0, 1 + power + (power >= 5 ? 2 : 0));
      run.forEach((s, i) => tone(note(s), 0.3, 'triangle', 0.08, at + i * 0.075));
      // A chord to land on, and for the top ratings a shimmer over it.
      if (power >= 3) [0, 4, 7, 12].forEach((s) => tone(note(s + 12), 0.9, 'sine', 0.05, at + run.length * 0.075));
      if (power >= 5) for (let i = 0; i < power * 3; i++) tone(note(24 + ((i * 7) % 17)), 0.12, 'sine', 0.03, at + 0.5 + i * 0.07);
    },
  };
}

export function GradeStamp({ grade, score, run }: { grade: RunReview['grade']; score: number; run: number }) {
  const tier = stampTier(score);
  const show = stampShow(tier.power);
  const still = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  // hover: the inspector takes aim (the stamp is in the page, unseen); down: it has landed.
  const [down, setDown] = useState(still);
  const slot = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (still) return;
    const sfx = stampSound();
    // The weeks count up first (about a second); then the wait, then the landing.
    const lead = 900;
    const timers: ReturnType<typeof setTimeout>[] = [];
    // The card's own words name the grade ("Grade B pays 25%..."): kept out of focus until the stamp has said it.
    const card = slot.current?.closest('.review');
    card?.classList.add('stamping');
    timers.push(setTimeout(() => sfx.roll(show.suspenseMs), lead));
    for (let k = 0; k < show.slams; k++) {
      timers.push(
        setTimeout(() => {
          setDown(true);
          card?.classList.remove('stamping');
          sfx.thud(tier.power);
          // The card takes the blow: knocked down and sideways, then it settles.
          const px = show.shakePx * (k === show.slams - 1 ? 1 : 0.6);
          card?.animate(
            [
              { transform: 'translate(0, 0)' },
              { transform: `translate(${-px * 0.4}px, ${px}px)` },
              { transform: `translate(${px * 0.5}px, ${-px * 0.5}px)` },
              { transform: `translate(${-px * 0.25}px, ${px * 0.3}px)` },
              { transform: 'translate(0, 0)' },
            ],
            { duration: 240 + tier.power * 40, easing: 'ease-out' },
          );
        }, lead + show.suspenseMs + k * 260),
      );
    }
    timers.push(setTimeout(() => sfx.tune(tier.power, 0), lead + show.suspenseMs + (show.slams - 1) * 260 + 180));
    return () => {
      timers.forEach(clearTimeout);
      card?.classList.remove('stamping');
    };
    // Once, when the report card appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className={`stamp-slot p${tier.power} ${down ? 'down' : 'hover'}`} ref={slot}>
      {!down && (
        <span className="stamp-wait" role="status">
          Inspecting<i>.</i>
          <i>.</i>
          <i>.</i>
        </span>
      )}
      <div className={`stamp g-${grade} ${tier.power >= 7 ? 'god' : ''}`} style={{ '--slams': show.slams } as CSSProperties}>
        {/* Rough edges, as ink on paper has. */}
        <svg width="0" height="0" aria-hidden>
          <filter id="stamp-ink">
            <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" result="n" />
            <feDisplacementMap in="SourceGraphic" in2="n" scale="3" />
          </filter>
        </svg>
        <span className="stamp-ring">Gammon Gauntlet · Quality Assurance</span>
        <span className="stamp-label">Grade</span>
        <div className={`grade g-${grade}`} aria-label={`Grade ${tier.rating}`}>
          <span>{tier.rating}</span>
          <small>{score}/100</small>
        </div>
        <b className="stamp-word">{tier.word}</b>
        <span className="stamp-ring">Run {run} · Inspected</span>
      </div>
      {down && !still && show.sparks > 0 && (
        <div className={`sparks ${show.shower ? 'shower' : ''}`} aria-hidden>
          {Array.from({ length: show.sparks }, (_, i) => {
            const s = sparkAt(i, show.sparks, tier.power);
            return <i key={i} style={{ '--x': `${s.x}px`, '--y': `${s.y}px`, '--t': `${s.delay}ms`, '--z': `${s.size}px`, '--h': s.hue } as CSSProperties} />;
          })}
        </div>
      )}
    </div>
  );
}
