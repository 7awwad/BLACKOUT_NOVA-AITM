'use client';
import { useEffect, useRef, useState } from 'react';
import { SEA_SHIPS, SEA_SIZE, randomFleet, type SeaView } from '@/lib/rules/sea.ts';

const coord = (cell: number) => String.fromCharCode(65 + Math.floor(cell / SEA_SIZE)) + (cell % SEA_SIZE + 1);

type Shot = { cell: number; hit: boolean; sunk: boolean };
function Board({ fleet, shots, onCell, disabled, target, preview = [], badPreview, onHover, label, fresh, enemy }: {
  enemy?: boolean; fleet?: number[][] | null; shots: Shot[]; onCell?: (c: number) => void; disabled?: boolean; target?: number | null;
  preview?: number[]; badPreview?: boolean; onHover?: (c: number | null) => void; label: string; fresh?: number | null;
}) {
  const ships = new Set(fleet?.flat() ?? []);
  return (
    <div className="sea-board" role="grid" aria-label={label} onMouseLeave={() => onHover?.(null)}>
      <span className="axis" />
      {Array.from({ length: SEA_SIZE }, (_, i) => <span className="axis" key={'c' + i}>{i + 1}</span>)}
      {Array.from({ length: SEA_SIZE }, (_, r) => (
        <div className="sea-row" role="row" key={r}>
          <span className="axis">{String.fromCharCode(65 + r)}</span>
          {Array.from({ length: SEA_SIZE }, (_, c) => {
            const cell = r * SEA_SIZE + c;
            const shot = shots.find((s) => s.cell === cell);
            const cls = ['cell', ships.has(cell) && 'ship', shot && (shot.hit ? 'hit' : 'miss'), shot?.sunk && 'sunk', target === cell && 'target',
              preview.includes(cell) && (badPreview ? 'bad' : 'preview'), fresh === cell && 'fresh'].filter(Boolean).join(' ');
            const status = shot ? (shot.hit ? (shot.sunk ? 'hit, ship sunk' : 'hit') : 'miss') : ships.has(cell) ? 'your ship' : enemy ? 'not fired at' : 'water';
            return (
              <button type="button" role="gridcell" key={cell} className={cls} disabled={disabled || !onCell || !!shot}
                aria-label={`${coord(cell)}, ${status}${target === cell ? ', targeted' : ''}`}
                onClick={() => onCell?.(cell)} onMouseEnter={() => onHover?.(cell)} onFocus={() => onHover?.(cell)} />
            );
          })}
        </div>
      ))}
    </div>
  );
}

export default function SeaBattle({ view, act, disabled }: { view: SeaView | null; act: (action: string, body?: object) => Promise<string | false>; disabled: boolean }) {
  const [fleet, setFleet] = useState<number[][]>(SEA_SHIPS.map(() => []));
  const [ship, setShip] = useState(0);
  const [vertical, setVertical] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const [target, setTarget] = useState<number | null>(null);
  const [firing, setFiring] = useState(false); // one shot in flight at a time (BO-20)
  const inFlight = useRef(false); // a double-click lands before the re-render, so guard with a ref too
  const draftKey = 'blackout:fleet:' + view?.id;

  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(draftKey) || 'null');
      if (Array.isArray(saved) && saved.length === SEA_SHIPS.length) setFleet(saved);
    } catch { /* ignore */ }
  }, [draftKey]);
  useEffect(() => setTarget(null), [view?.shots.length]);

  if (!view) return <div className="panel benched"><h3>Your team sits this one out</h3><p className="dim">The organiser paired other teams for Sea Battle. Watch the leaderboard; the next game can start any moment.</p></div>;

  const save = (next: number[][]) => { setFleet(next); try { sessionStorage.setItem(draftKey, JSON.stringify(next)); } catch { /* ignore */ } };
  const cellsFrom = (cell: number) => Array.from({ length: SEA_SHIPS[ship].size }, (_, i) => cell + i * (vertical ? SEA_SIZE : 1));
  const fits = (cells: number[]) => cells.every((c) => c >= 0 && c < 100) && (vertical || cells.every((c) => Math.floor(c / 10) === Math.floor(cells[0] / 10)));
  const clashes = (cells: number[]) => fleet.some((s, i) => i !== ship && s.some((c) => cells.includes(c)));
  const preview = hover !== null ? cellsFrom(hover) : [];
  const previewOk = preview.length > 0 && fits(preview) && !clashes(preview);
  const place = (cell: number) => {
    const cells = cellsFrom(cell);
    if (!fits(cells) || clashes(cells)) return;
    const next = fleet.map((s, i) => (i === ship ? cells : s));
    save(next);
    const empty = next.findIndex((s) => !s.length);
    if (empty !== -1) setShip(empty);
  };
  const placed = fleet.filter((s, i) => s.length === SEA_SHIPS[i].size).length;
  const locked = !!view.ownFleet;
  const canFire = locked && view.started && view.yourTurn && !view.winner && !disabled;
  const myLast = view.shots.at(-1), theirLast = view.incoming.at(-1);

  const status = view.winner ? (view.won ? 'You sank their fleet. +3 points.' : `${view.winner} sank your fleet.`)
    : !locked ? 'Place your five ships, then lock your fleet.'
    : !view.started ? `Fleet locked. Waiting for ${view.opponent} to lock theirs.`
    : view.yourTurn ? 'Your turn. Pick a square on their waters, then fire.'
    : `${view.opponent} is aiming. Your screen updates by itself.`;

  return (
    <section className="game sea" aria-labelledby="seaTitle">
      <header className="game-head">
        <div>
          <h2 id="seaTitle">Sea Battle</h2>
          <p className="dim">Against <b className="paper">{view.opponent}</b>. One shot per turn, hit or miss.</p>
        </div>
        <span className={`tag ${view.winner ? (view.won ? 'signal' : 'alarm') : view.yourTurn && view.started ? 'sodium' : ''}`}>
          {view.winner ? (view.won ? 'Victory' : 'Defeat') : !locked ? 'Deploying' : !view.started ? 'Waiting' : view.yourTurn ? 'Your turn' : 'Their turn'}
        </span>
      </header>
      <p className={`game-status ${view.yourTurn && view.started && !view.winner ? 'urgent' : ''}`} role="status">{status}</p>

      {!locked ? (
        <div className="sea-deploy">
          <div className="stack">
            <div className="ship-list" role="radiogroup" aria-label="Choose a ship to place">
              {SEA_SHIPS.map((s, i) => (
                <button type="button" role="radio" aria-checked={ship === i} key={s.name} className={ship === i ? 'on' : ''} disabled={disabled} onClick={() => setShip(i)}>
                  <span>{s.name}</span>
                  <span className="hull">{Array.from({ length: s.size }, (_, n) => <i key={n} className={fleet[i].length ? 'set' : ''} />)}</span>
                </button>
              ))}
            </div>
            <div className="row">
              <button type="button" className="btn ghost small" disabled={disabled} onClick={() => setVertical((v) => !v)}>Rotate: {vertical ? 'down' : 'across'}</button>
              <button type="button" className="btn ghost small" disabled={disabled} onClick={() => save(randomFleet())}>Random layout</button>
            </div>
            <button type="button" className="btn wide" disabled={disabled || placed < SEA_SHIPS.length} onClick={() => act('sea-deploy', { fleet })}>
              {placed < SEA_SHIPS.length ? `Place ${SEA_SHIPS.length - placed} more` : 'Lock fleet'}
            </button>
            <p className="tiny dim">Ships can touch but not overlap. Once locked, your layout can’t change. Who fires first is random.</p>
          </div>
          <Board label="Your waters: place ships" fleet={fleet} shots={[]} onCell={place} disabled={disabled}
            preview={preview} badPreview={!previewOk} onHover={setHover} />
        </div>
      ) : (
        <div className="sea-combat">
          <div className="stack">
            <div className="spread"><h3>Their waters</h3><span className="small dim">{view.opponentRemaining} of 5 ships afloat</span></div>
            <Board enemy label="Their waters: choose a target" shots={view.shots} onCell={canFire ? setTarget : undefined} disabled={!canFire} target={target} fresh={myLast?.cell} />
            <div className="fire-row">
              <span className="small">{target !== null ? <>Target <b className="display coord">{coord(target)}</b></> : myLast ? <>Last shot {coord(myLast.cell)}: <b>{myLast.sunk ? 'sunk' : myLast.hit ? 'hit' : 'miss'}</b></> : 'Pick a square'}</span>
              {!view.winner && <button type="button" className="btn" disabled={!canFire || target === null || firing}
                onClick={async () => { if (target === null || inFlight.current) return; inFlight.current = true; setFiring(true); try { await act('sea-fire', { cell: target }); } finally { setFiring(false); setTimeout(() => { inFlight.current = false; }, 600); } }}>Fire</button>}
            </div>
          </div>
          <div className="stack">
            <div className="spread"><h3>Your fleet</h3><span className="small dim">{view.remaining} of 5 afloat</span></div>
            <Board label="Your fleet and their shots" fleet={view.ownFleet} shots={view.incoming} fresh={theirLast?.cell} />
            <p className="small dim">{theirLast ? <>They fired at {coord(theirLast.cell)}: <b className="paper">{theirLast.sunk ? 'sunk' : theirLast.hit ? 'hit' : 'miss'}</b></> : 'No incoming fire yet.'}</p>
          </div>
        </div>
      )}
    </section>
  );
}
