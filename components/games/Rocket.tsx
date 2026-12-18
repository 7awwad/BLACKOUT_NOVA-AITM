'use client';
// Rocket Shootout. Choices are made on a live preview of the pitch; when both
// teams have locked in, every screen replays the same simulated kick.
import { useEffect, useRef, useState } from 'react';
import { AIM_LIMIT, BALL, GOAL, KEEPER, deviationFor, keeperStartY, simulate, type Frame, type RocketView } from '@/lib/rules/rocket.ts';
import { prefersReducedMotion, useCountdown } from '@/lib/client.ts';

const VIEW = { x: 380, w: 640, h: 560 };
const OUTCOME_TEXT = { goal: 'GOAL', save: 'SAVED', post: 'OFF THE POST', wide: 'WIDE', short: 'SHORT' } as const;

function carAt(aimDeg: number, back: number) {
  const a = (aimDeg * Math.PI) / 180;
  return { x: BALL.x - Math.cos(a) * (36 + back), y: BALL.y - Math.sin(a) * (36 + back), deg: aimDeg };
}

function Pitch({ ball, keeperY, car, aimLine, keeperReach, result, shake }: {
  ball: { x: number; y: number }; keeperY: number; car: { x: number; y: number; deg: number } | null;
  aimLine?: { aim: number; spread: number } | null; keeperReach?: { y: number; dive: number } | null;
  result?: string | null; shake?: boolean;
}) {
  const stripes = Array.from({ length: 8 }, (_, i) => <rect key={i} x={VIEW.x + i * 80} y={0} width={80} height={VIEW.h} fill={i % 2 ? '#1d4a36' : '#1a4231'} />);
  const ray = (deg: number) => { const a = (deg * Math.PI) / 180; const len = (GOAL.x - BALL.x) / Math.cos(a); return { x: BALL.x + Math.cos(a) * len, y: BALL.y + Math.sin(a) * len }; };
  return (
    <svg className={`pitch ${shake ? 'shake' : ''}`} viewBox={`${VIEW.x} 0 ${VIEW.w} ${VIEW.h}`} role="img" aria-label="Rocket Shootout pitch">
      {stripes}
      <g fill="none" stroke="#5f9c80" strokeWidth="3" opacity="0.7">
        <rect x={VIEW.x - 10} y={6} width={VIEW.w + 4} height={VIEW.h - 12} />
        <rect x={810} y={110} width={150} height={340} />
        <rect x={900} y={GOAL.top - 10} width={60} height={GOAL.bottom - GOAL.top + 20} />
        <circle cx={BALL.x} cy={BALL.y} r={5} fill="#5f9c80" />
        <path d={`M810 ${BALL.y - 70} A 90 90 0 0 0 810 ${BALL.y + 70}`} />
      </g>
      {/* goal and net */}
      <rect x={GOAL.x} y={GOAL.top} width={34} height={GOAL.bottom - GOAL.top} fill="url(#net)" stroke="#ece6d6" strokeWidth="3" />
      <defs>
        <pattern id="net" width="10" height="10" patternUnits="userSpaceOnUse"><path d="M0 0 L10 10 M10 0 L0 10" stroke="#ece6d6" strokeOpacity="0.25" /></pattern>
        <radialGradient id="flame"><stop offset="0" stopColor="#fff3c4" /><stop offset="0.5" stopColor="#f4a62a" /><stop offset="1" stopColor="#ef4b3f" stopOpacity="0" /></radialGradient>
      </defs>
      <circle cx={GOAL.x} cy={GOAL.top} r={6} fill="#ece6d6" />
      <circle cx={GOAL.x} cy={GOAL.bottom} r={6} fill="#ece6d6" />

      {aimLine && (() => {
        const mid = ray(aimLine.aim), lo = ray(aimLine.aim - aimLine.spread), hi = ray(aimLine.aim + aimLine.spread);
        return (
          <g>
            <path d={`M${BALL.x} ${BALL.y} L${lo.x} ${lo.y} L${hi.x} ${hi.y} Z`} fill="#f4a62a" fillOpacity="0.14" />
            <line x1={BALL.x} y1={BALL.y} x2={mid.x} y2={mid.y} stroke="#f4a62a" strokeWidth="3" strokeDasharray="10 8" />
            <circle cx={mid.x} cy={mid.y} r={9} fill="none" stroke="#f4a62a" strokeWidth="3" />
          </g>
        );
      })()}
      {keeperReach && (
        <rect x={KEEPER.x - 4} width={KEEPER.w + 8}
          y={Math.min(keeperReach.y, keeperReach.y + keeperReach.dive * KEEPER.reach) - KEEPER.h / 2}
          height={KEEPER.h + Math.abs(keeperReach.dive) * KEEPER.reach} rx={6} fill="#57c7b0" fillOpacity="0.16" stroke="#57c7b0" strokeDasharray="6 6" />
      )}

      {/* keeper car, seen from above */}
      <g transform={`translate(${KEEPER.x + KEEPER.w / 2} ${keeperY})`}>
        <rect x={-KEEPER.w / 2} y={-KEEPER.h / 2} width={KEEPER.w} height={KEEPER.h} rx={7} fill="#57c7b0" />
        <rect x={-KEEPER.w / 2 + 4} y={-KEEPER.h / 2 + 12} width={KEEPER.w - 8} height={20} rx={3} fill="#0d141c" opacity="0.6" />
      </g>

      {/* striker car */}
      {car && (
        <g transform={`translate(${car.x} ${car.y}) rotate(${car.deg})`}>
          <ellipse cx={-40} cy={0} rx={18} ry={9} fill="url(#flame)" className="boost" />
          <rect x={-28} y={-14} width={56} height={28} rx={8} fill="#f4a62a" />
          <rect x={4} y={-10} width={16} height={20} rx={3} fill="#0d141c" opacity="0.55" />
          <rect x={-24} y={-17} width={12} height={5} rx={2} fill="#0d141c" /><rect x={-24} y={12} width={12} height={5} rx={2} fill="#0d141c" />
          <rect x={12} y={-17} width={12} height={5} rx={2} fill="#0d141c" /><rect x={12} y={12} width={12} height={5} rx={2} fill="#0d141c" />
        </g>
      )}
      <circle cx={ball.x} cy={ball.y} r={BALL.r} fill="#ece6d6" stroke="#0d141c" strokeWidth="2" />
      <path d={`M${ball.x - 6} ${ball.y - 4} l6 -4 l6 4 l-2 7 h-8 z`} fill="#0d141c" opacity="0.45" />

      {result && <text x={VIEW.x + VIEW.w / 2} y={96} textAnchor="middle" className={`pitch-result ${result === 'GOAL' ? 'goal' : ''}`}>{result}</text>}
    </svg>
  );
}

export default function Rocket({ view, act, disabled }: { view: RocketView | null; act: (action: string, body?: object) => Promise<string | false>; disabled: boolean }) {
  const [aim, setAim] = useState(6);
  const [power, setPower] = useState(0.7);
  const [pos, setPos] = useState(0.5);
  const [dive, setDive] = useState<-1 | 0 | 1>(0);
  const [replay, setReplay] = useState<{ frames: Frame[]; i: number; car: number; label: string } | null>(null);
  const seen = useRef<number | null>(null);
  const turnLeft = useCountdown(view?.turnLeft, view?.replayId, !!view?.role && !disabled);

  // Replay each new kick once.
  useEffect(() => {
    if (!view) return;
    const key = 'blackout:rocket:' + view.id;
    if (seen.current === null) { seen.current = Number(sessionStorage.getItem(key) ?? view.replayId); }
    if (view.replayId <= seen.current || !view.last) return;
    seen.current = view.replayId;
    try { sessionStorage.setItem(key, String(view.replayId)); } catch { /* ignore */ }
    const sim = simulate(view.last.kick, view.last.keep, view.last.seed);
    const label = OUTCOME_TEXT[view.last.outcome];
    if (prefersReducedMotion()) { setReplay({ frames: sim.frames, i: sim.frames.length - 1, car: 1, label }); return; }
    let raf = 0; const start = performance.now();
    const step = (t: number) => {
      const el = t - start;
      const car = Math.min(1, el / 450);
      const i = el < 450 ? 0 : Math.min(sim.frames.length - 1, Math.floor((el - 450) / (1000 / 60)));
      setReplay({ frames: sim.frames, i, car, label: i === sim.frames.length - 1 ? label : '' });
      if (i < sim.frames.length - 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [view?.replayId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Hold the result on screen for a moment, then go back to the live pitch.
  const finished = !!replay?.label;
  useEffect(() => {
    if (!finished) return;
    const t = setTimeout(() => setReplay(null), 2400);
    return () => clearTimeout(t);
  }, [finished]);

  if (!view) return <div className="panel benched"><h3>Your team sits this one out</h3><p className="dim">The organiser paired other teams for Rocket Shootout. Stay on this screen for the next game.</p></div>;

  const deciding = !!view.role && view.waitingForYou && !view.finished;
  const lastKick = view.last;
  let ball = { x: BALL.x, y: BALL.y }, keeperY = keeperStartY(deciding && view.role === 'defend' ? pos : 0.5);
  let car: ReturnType<typeof carAt> | null = carAt(deciding && view.role === 'attack' ? aim : 0, 0);
  let result: string | null = null;
  if (replay) {
    const f = replay.frames[replay.i];
    keeperY = f.ky;
    if (replay.car < 1) car = carAt(lastKick?.kick.aim ?? 0, (1 - replay.car) * 170);
    else { ball = { x: f.bx, y: f.by }; car = carAt(lastKick?.kick.aim ?? 0, -10); }
    result = replay.label || null;
  }
  const aimPreview = !replay && deciding && view.role === 'attack' ? { aim, spread: Math.abs(deviationFor(power, 1)) } : null;
  const keepPreview = !replay && deciding && view.role === 'defend' ? { y: keeperStartY(pos), dive } : null;

  const headline = view.finished
    ? (view.draw ? 'It’s a draw. +1 point each.' : view.won ? `You win ${view.goals.you}–${view.goals.them}. +3 points.` : `${view.winner} wins ${view.goals.them}–${view.goals.you}.`)
    : view.role === 'attack' ? (view.waitingForYou ? 'You’re taking this kick. Aim, boost, lock it in.' : `Kick locked. Waiting for ${view.opponent}’s keeper.`)
    : (view.waitingForYou ? `${view.opponent} is about to shoot. Place your keeper and pick a dive.` : `Keeper set. Waiting for ${view.opponent}’s kick.`);

  return (
    <section className="game rocket" aria-labelledby="rocketTitle">
      <header className="game-head">
        <div>
          <h2 id="rocketTitle">Rocket Shootout</h2>
          <p className="dim">Against <b className="paper">{view.opponent}</b>. Five kicks each, then sudden death.</p>
        </div>
        <div className="scoreline" aria-label={`Score: you ${view.goals.you}, ${view.opponent} ${view.goals.them}`}>
          <span>{view.goals.you}</span><i>–</i><span>{view.goals.them}</span>
        </div>
      </header>
      <div className="kick-history" aria-label="Kicks so far">
        {(['you', 'them'] as const).map((side) => (
          <div key={side} className="row" style={{ gap: 6 }}>
            <span className="tiny dim" style={{ width: 52 }}>{side === 'you' ? 'You' : 'Them'}</span>
            {view.history.filter((h) => h.by === side).map((h, i) => <i key={i} className={'kick ' + (h.outcome === 'goal' ? 'scored' : 'missed')} title={OUTCOME_TEXT[h.outcome]} />)}
          </div>
        ))}
      </div>
      <p className={`game-status ${deciding ? 'urgent' : ''}`} role="status">
        {headline}{deciding && <span className="turn-clock num"> {turnLeft}s</span>}
      </p>

      <Pitch ball={ball} keeperY={keeperY} car={car} aimLine={aimPreview} keeperReach={keepPreview} result={result} shake={result === 'GOAL'} />

      {deciding && view.role === 'attack' && (
        <form className="rocket-controls" onSubmit={(e) => { e.preventDefault(); act('rocket', { kick: { aim, power } }); }}>
          <label className="field">
            <span className="spread">Aim <b className="num">{aim === 0 ? 'straight' : `${Math.abs(aim)}° ${aim < 0 ? 'up' : 'down'}`}</b></span>
            <input type="range" min={-AIM_LIMIT} max={AIM_LIMIT} step={0.5} value={aim} onChange={(e) => setAim(Number(e.target.value))} disabled={disabled} />
            <span className="spread tiny dim"><span>Up</span><span>Down</span></span>
          </label>
          <label className="field">
            <span className="spread">Boost <b className="num">{Math.round(power * 100)}%</b></span>
            <input type="range" min={0} max={1} step={0.05} value={power} onChange={(e) => setPower(Number(e.target.value))} disabled={disabled} />
            <span className="hint">More boost gives the keeper less time, but the shot can drift. The shaded cone shows how far.</span>
          </label>
          <button className="btn big" disabled={disabled}>Lock in the kick</button>
        </form>
      )}
      {deciding && view.role === 'defend' && (
        <form className="rocket-controls" onSubmit={(e) => { e.preventDefault(); act('rocket', { keep: { pos, dive } }); }}>
          <label className="field">
            <span>Keeper position</span>
            <input type="range" min={0} max={1} step={0.05} value={pos} onChange={(e) => setPos(Number(e.target.value))} disabled={disabled} />
            <span className="spread tiny dim"><span>Up</span><span>Down</span></span>
          </label>
          <fieldset className="field dive" disabled={disabled}>
            <legend>Dive</legend>
            <div className="segmented">
              {([[-1, 'Up'], [0, 'Hold'], [1, 'Down']] as const).map(([d, label]) => (
                <button type="button" key={d} aria-pressed={dive === d} className={dive === d ? 'on' : ''} onClick={() => setDive(d)}>{label}</button>
              ))}
            </div>
          </fieldset>
          <button className="btn big signal" disabled={disabled}>Lock in the keeper</button>
        </form>
      )}
    </section>
  );
}
