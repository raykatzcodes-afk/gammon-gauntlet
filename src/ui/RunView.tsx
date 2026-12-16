// The roguelike: climb nine floors of opponents with 10 HP. Wins pay chips and
// a relic pick; losses cost HP and you replay the floor. Every run event is
// reported to the MES in the background (see src/telemetry).

import { useCallback, useEffect, useRef, useState } from 'react';
import { pipCount, type Move } from '../engine/board.ts';
import { canDouble, canEndTurn, offerDouble, undoTurn } from '../engine/game.ts';
import { FLOORS, RELICS, SHOP, type RelicId } from '../rogue/content.ts';
import {
  applyOne,
  canReroll,
  finishTurn,
  planMoves,
  reroll,
  respondToDouble,
  result,
  roll,
  THEM,
  YOU,
  type Match,
} from '../rogue/match.ts';
import { makeRng, randomSeed, type Rng } from '../rogue/rng.ts';
import { buy, canBuy, chooseReward, leaveShop, newRun, settleMatch, type Run, type ShopItem, type Step } from '../rogue/run.ts';
import { report } from '../telemetry/client.ts';
import { BoardView, type DicePrompt } from './BoardView.tsx';
import { diceFaces, useCheckerInput } from './useCheckerInput.ts';

/** Keep in step with the `tumble` animation in App.css. */
const ROLL_MS = 1100;
const AUTO_PASS_MS = 1400;
const AI_THINK_MS = 450;
const AI_MOVE_MS = 420;

function begin(): { run: Run; rng: Rng } {
  const seed = randomSeed();
  const rng = makeRng(seed);
  const step = newRun(crypto.randomUUID(), seed, rng);
  report(step.events);
  return { run: step.run, rng };
}

export function RunView({ active }: { active: boolean }) {
  const [{ run, rng }, setState] = useState(begin);
  const rngRef = useRef(rng);
  rngRef.current = rng;
  const [rolling, setRolling] = useState(true);
  const [plan, setPlan] = useState<Move[] | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const setRun = useCallback((next: Run) => setState((s) => ({ ...s, run: next })), []);
  const apply = useCallback(
    (step: Step) => {
      report(step.events);
      setRun(step.run);
    },
    [setRun],
  );
  const setMatch = useCallback((m: Match) => setState((s) => ({ ...s, run: { ...s.run, match: m } })), []);

  const match = run.phase === 'match' ? run.match : null;
  const game = match?.game ?? null;
  const yourTurn = game?.turn === YOU;

  useEffect(() => {
    if (!rolling) return;
    const t = setTimeout(() => setRolling(false), ROLL_MS);
    return () => clearTimeout(t);
  }, [rolling]);

  // The opponent: roll, think, then play its moves one at a time.
  useEffect(() => {
    if (!match || !game || rolling || game.turn !== THEM) return;
    if (game.phase === 'rolling') {
      const t = setTimeout(() => {
        setMatch(roll(match, rngRef.current));
        setRolling(true);
      }, AI_THINK_MS);
      return () => clearTimeout(t);
    }
    if (game.phase !== 'moving') return;
    if (plan === null) {
      const t = setTimeout(() => setPlan(planMoves(match, rngRef.current)), AI_THINK_MS);
      return () => clearTimeout(t);
    }
    const t = setTimeout(() => {
      if (plan.length === 0) {
        setPlan(null);
        setMatch(finishTurn(match));
        return;
      }
      const next = applyOne(match, plan[0]);
      setPlan(next.game.phase === 'gameOver' ? null : plan.slice(1));
      setMatch(next);
    }, AI_MOVE_MS);
    return () => clearTimeout(t);
  }, [match, game, rolling, plan, setMatch]);

  const input = useCheckerInput(
    game ?? (null as never),
    (g) => match && setMatch({ ...match, game: g }),
    !!game && yourTurn && !rolling,
  );
  const { clearSelection } = input;

  const turnDone = !!game && yourTurn && !rolling && canEndTurn(game);
  const noMoves = turnDone && game!.played.length === 0;

  const doRoll = useCallback(() => {
    if (!match || rolling || match.game.phase !== 'rolling' || match.game.turn !== YOU) return;
    setNote(null);
    setMatch(roll(match, rngRef.current));
    setRolling(true);
  }, [match, rolling, setMatch]);

  const endTurn = useCallback(() => {
    if (match && turnDone) setMatch(finishTurn(match));
  }, [match, turnDone, setMatch]);

  const double = useCallback(() => {
    if (!match || !yourTurn || !canDouble(match.game)) return;
    const after = respondToDouble({ ...match, game: offerDouble(match.game) });
    setNote(
      after.game.phase === 'gameOver'
        ? `${match.floor.name} drops your double.`
        : `${match.floor.name} takes. The cube is on ${after.game.cube.value}.`,
    );
    setMatch(after);
  }, [match, yourTurn, setMatch]);

  const undo = useCallback(() => {
    if (match && yourTurn && match.game.phase === 'moving' && match.game.played.length > 0) {
      setMatch({ ...match, game: undoTurn(match.game) });
    }
  }, [match, yourTurn, setMatch]);

  const doReroll = () => {
    if (!match || !canReroll(match)) return;
    setMatch(reroll(match, rngRef.current));
    setRolling(true);
  };

  useEffect(() => {
    if (!noMoves) return;
    const t = setTimeout(endTurn, AUTO_PASS_MS);
    return () => clearTimeout(t);
  }, [noMoves, endTurn]);

  useEffect(() => {
    if (!active || !game) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        if (game.phase === 'rolling') doRoll();
        else endTurn();
      } else if (e.key === 'd') double();
      else if (e.key === 'u' || e.key === 'Backspace') {
        e.preventDefault();
        undo();
      } else if (e.key === 'Escape') clearSelection();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, game, doRoll, endTurn, double, undo, clearSelection]);

  const settle = () => {
    apply(settleMatch(run, rngRef.current));
    setPlan(null);
    setNote(null);
    setRolling(true);
  };

  const restart = () => {
    setState(begin());
    setPlan(null);
    setNote(null);
    setRolling(true);
  };

  return (
    <section className="view run" hidden={!active}>
      <Hud run={run} />
      {match && game && (
        <>
          <Opponent match={match} />
          <BoardView
            board={game.board}
            turn={game.turn}
            dice={diceFaces(game)}
            rolling={rolling}
            prompt={
              (yourTurn && game.phase === 'rolling'
                ? 'roll'
                : turnDone && game.played.length > 0
                  ? 'confirm'
                  : null) as DicePrompt
            }
            canDouble={yourTurn && canDouble(game)}
            cube={game.cube}
            movable={input.movable}
            selected={input.selected}
            targets={input.targets}
            {...input.boardHandlers}
            onRoll={doRoll}
            onDouble={double}
            onConfirm={endTurn}
          />
          <div className="panel">
            <p className="status">
              <span className={`chip chip-${game.phase === 'gameOver' ? game.winner : game.turn}`} />
              {statusLine(match, rolling, turnDone)}
            </p>
            {note && <p className="note">{note}</p>}
            <div className="pips">
              Pips: you {pipCount(game.board, YOU)} · {match.floor.name} {pipCount(game.board, THEM)}
            </div>
            <div className="actions">
              {game.phase === 'gameOver' ? (
                <button className="primary" onClick={settle}>
                  {result(match).won ? 'Collect winnings' : 'Take the hit'}
                </button>
              ) : (
                <>
                  {yourTurn && game.phase === 'moving' && (
                    <button onClick={undo} disabled={game.played.length === 0}>
                      Undo
                    </button>
                  )}
                  {match.relics.includes('loadedDie') && (
                    <button onClick={doReroll} disabled={!canReroll(match) || rolling} title={RELICS.loadedDie.text}>
                      🎲 Reroll ({match.rerollsLeft})
                    </button>
                  )}
                </>
              )}
            </div>
            <p className="hint">
              Click or drag a checker to a highlighted point. Double-click sends it as far as it can go. Space rolls or
              ends your turn, D doubles, U undoes. Losing costs 2 HP per point, so think twice before you double.
            </p>
          </div>
        </>
      )}
      {run.phase === 'reward' && <Reward run={run} onPick={(r) => apply(chooseReward(run, r, rngRef.current))} />}
      {run.phase === 'shop' && (
        <Shop
          run={run}
          onBuy={(item) => apply(buy(run, item))}
          onLeave={() => {
            setRun(leaveShop(run, rngRef.current));
            setRolling(true);
          }}
        />
      )}
      {(run.phase === 'cleared' || run.phase === 'dead') && <Summary run={run} onRestart={restart} />}
    </section>
  );
}

function statusLine(m: Match, rolling: boolean, turnDone: boolean): string {
  const g = m.game;
  const them = m.floor.name;
  if (g.phase === 'gameOver') {
    const r = result(m);
    const kind = r.won ? r.winKind : r.lossCode;
    const words: Record<string, string> = {
      SINGLE: 'You win',
      GAMMON: 'Gammon! You win',
      BACKGAMMON: 'Backgammon! You win',
      DROP: 'They dropped. You win',
      LOST: `${them} wins`,
      GAMMONED: `Gammoned. ${them} wins`,
      BACKGAMMONED: `Backgammoned. ${them} wins`,
      DROPPED: `${them} wins`,
    };
    return `${words[kind!]} ${g.points} point${g.points === 1 ? '' : 's'}.`;
  }
  if (rolling) return g.turn === YOU ? 'You roll…' : `${them} rolls…`;
  if (g.turn === THEM) return `${them} is thinking…`;
  if (g.phase === 'rolling') return 'Your roll';
  if (g.opening && g.played.length === 0) return `Opening roll: you ${g.opening.white}, ${them} ${g.opening.black}. You go first`;
  if (!turnDone) return 'Your move';
  return g.played.length === 0 ? 'No legal moves, passing…' : 'Tap the dice to end your turn';
}

function Hud({ run }: { run: Run }) {
  return (
    <div className="hud">
      <ol className="floors" aria-label="Floors">
        {FLOORS.map((f) => {
          const state = f.number < run.floor || run.phase === 'cleared' ? 'done' : f.number === run.floor ? 'here' : 'ahead';
          return (
            <li key={f.number} className={`floor ${state}${f.boss ? ' boss' : ''}`} title={`${f.number}. ${f.name}`}>
              {f.boss ? '☠' : f.number}
            </li>
          );
        })}
      </ol>
      <div className="meters">
        <span className="hp" title="HP">
          <span className="hp-bar" style={{ width: `${(100 * Math.max(0, run.hp)) / run.maxHp}%` }} />
          <span className="hp-text">
            ♥ {Math.max(0, run.hp)} / {run.maxHp}
          </span>
        </span>
        <span className="chips-count" title="Chips">
          ◎ {run.chips}
        </span>
      </div>
      <ul className="relic-bar" aria-label="Relics">
        {run.relics.length === 0 && <li className="muted">No relics yet</li>}
        {run.relics.map((r) => (
          <li key={r} title={`${RELICS[r].name}: ${RELICS[r].text}`}>
            {RELICS[r].icon}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Opponent({ match }: { match: Match }) {
  const f = match.floor;
  return (
    <div className={`opponent${f.boss ? ' boss' : ''}`}>
      <strong>
        Floor {f.number}: {f.name}
      </strong>
      <span className="muted"> · {f.boss ? `${f.title}. ${f.boss.text}` : f.title}</span>
    </div>
  );
}

function RelicCard({ id, onClick, footer }: { id: RelicId; onClick?: () => void; footer?: string }) {
  const r = RELICS[id];
  return (
    <button className="relic-card" onClick={onClick} disabled={!onClick}>
      <span className="relic-icon">{r.icon}</span>
      <strong>{r.name}</strong>
      <span>{r.text}</span>
      {footer && <span className="relic-footer">{footer}</span>}
    </button>
  );
}

function Reward({ run, onPick }: { run: Run; onPick: (r: RelicId | null) => void }) {
  const last = run.log[run.log.length - 1];
  return (
    <div className="screen">
      <h2>Floor {run.floor} cleared</h2>
      <p className="muted">
        Beat {last?.opponent} ({last?.how.toLowerCase()}). Choose a relic:
      </p>
      <div className="relic-grid">
        {run.offer.map((id) => (
          <RelicCard key={id} id={id} onClick={() => onPick(id)} />
        ))}
      </div>
      <button className="quiet" onClick={() => onPick(null)}>
        Skip for 10 chips
      </button>
    </div>
  );
}

function Shop({ run, onBuy, onLeave }: { run: Run; onBuy: (i: ShopItem) => void; onLeave: () => void }) {
  return (
    <div className="screen">
      <h2>The chip shop</h2>
      <p className="muted">You have ◎ {run.chips} and ♥ {run.hp} / {run.maxHp}.</p>
      <div className="shop">
        <button onClick={() => onBuy('heal')} disabled={!canBuy(run, 'heal')}>
          Patch up: +{SHOP.heal.amount} HP · ◎ {SHOP.heal.cost}
        </button>
        <button onClick={() => onBuy('maxHp')} disabled={!canBuy(run, 'maxHp')}>
          Thicker hide: +{SHOP.maxHp.amount} max HP · ◎ {SHOP.maxHp.cost}
        </button>
      </div>
      {run.offer[0] && (
        <div className="relic-grid">
          <RelicCard
            id={run.offer[0]}
            onClick={canBuy(run, 'relic') ? () => onBuy('relic') : undefined}
            footer={run.shopRelicSold ? 'Sold' : `◎ ${SHOP.relic.cost}`}
          />
        </div>
      )}
      <button className="primary" onClick={onLeave}>
        On to floor {run.floor + 1}
      </button>
    </div>
  );
}

function Summary({ run, onRestart }: { run: Run; onRestart: () => void }) {
  const won = run.phase === 'cleared';
  return (
    <div className="screen">
      <h2>{won ? 'The House falls. Run cleared!' : `Knocked out on floor ${run.floor}`}</h2>
      <p className="muted">
        ◎ {run.chips} chips · {run.relics.length} relic{run.relics.length === 1 ? '' : 's'} · seed {run.seed}
      </p>
      <table className="log">
        <thead>
          <tr>
            <th>Floor</th>
            <th>Opponent</th>
            <th>Result</th>
          </tr>
        </thead>
        <tbody>
          {run.log.map((l, i) => (
            <tr key={i}>
              <td>{l.floor}</td>
              <td>{l.opponent}</td>
              <td className={l.won ? 'good' : 'bad'}>
                {l.won ? 'Won' : 'Lost'} {l.points} ({l.how.toLowerCase()})
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <button className="primary" onClick={onRestart}>
        New run
      </button>
    </div>
  );
}
