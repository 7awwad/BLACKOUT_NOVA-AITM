'use client';
// Reaction round. Every screen runs the same timeline against the server's clock,
// so the light changes at the same moment on every phone and on the projector.
import { useEffect, useRef, useState } from 'react';
import { DECOY_MS, REACTION_BREAK_MS, REACTION_READY_MS, type ReactionView } from '@/lib/rules/reaction.ts';
import { serverClock } from '@/lib/client.ts';

export type LightState = 'ready' | 'wait' | 'decoy' | 'go' | 'closed' | 'break' | 'done';

export function reactionState(v: ReactionView, serverTime: number): { state: LightState; round: number; countdown: number } {
  if (serverTime >= v.endsAt) return { state: 'done', round: v.rounds - 1, countdown: 0 };
  if (serverTime < v.firstStart) return { state: 'ready', round: 0, countdown: Math.ceil((v.firstStart - serverTime) / 1000) };
  for (let i = v.timeline.length - 1; i >= 0; i--) {
    const r = v.timeline[i];
    if (serverTime < r.start) continue;
    if (serverTime >= r.closeAt) return { state: serverTime < r.closeAt + REACTION_BREAK_MS ? 'closed' : 'break', round: i, countdown: 0 };
    if (serverTime >= r.goAt) return { state: 'go', round: i, countdown: 0 };
    if (r.decoyAt !== null && serverTime >= r.decoyAt && serverTime < r.decoyAt + DECOY_MS) return { state: 'decoy', round: i, countdown: 0 };
    return { state: 'wait', round: i, countdown: 0 };
  }
  return { state: 'break', round: Math.max(0, v.timeline.length - 2), countdown: 0 };
}

/** Server time on this device, corrected by the offset seen in the last response. */
export function useServerTime(serverNow: number | undefined) {
  const offset = useRef(0);
  const [, tick] = useState(0);
  useEffect(() => { if (serverNow) offset.current = serverNow - Date.now(); }, [serverNow]);
  useEffect(() => {
    let raf = 0;
    const loop = () => { tick((n) => (n + 1) % 1e6); raf = requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
  return serverClock() ?? Date.now() + offset.current;
}

const LABEL: Record<LightState, string> = {
  ready: 'Get ready', wait: 'Wait for green…', decoy: 'Not yet!', go: 'TAP!', closed: 'Round over', break: 'Next round', done: 'Finished',
};

export function Light({ state, size = 'phone' }: { state: LightState; size?: 'phone' | 'screen' }) {
  return (
    <div className={`light ${state} ${size}`} aria-hidden="true">
      <span className="bulb-ring"><span className="bulb-core" /></span>
    </div>
  );
}

export default function Reaction({ view, serverNow, act, refresh, disabled }: {
  view: ReactionView; serverNow: number; act: (action: string, body?: object) => Promise<string | false>; refresh: () => Promise<void>; disabled: boolean;
}) {
  const now = useServerTime(serverNow);
  const { state, round, countdown } = reactionState(view, now);
  const greenAt = useRef<{ round: number; at: number } | null>(null);
  const [mine, setMine] = useState<Record<number, string>>({});
  const tapped = mine[round] !== undefined || view.yourTaps.includes(round);

  // Remember the instant this phone showed green, to time the reaction locally.
  if (state === 'go' && greenAt.current?.round !== round) greenAt.current = { round, at: performance.now() };

  // Ask for results right after a round closes, and the next round's timing.
  const closeAt = view.timeline[round]?.closeAt;
  useEffect(() => {
    if (!closeAt) return;
    const wait = closeAt + 1700 - now;
    if (wait < 0 || wait > 20000) return;
    const t = setTimeout(() => { refresh(); }, wait);
    return () => clearTimeout(t);
  }, [closeAt]); // eslint-disable-line react-hooks/exhaustive-deps

  const tap = async () => {
    if (disabled || tapped || !['wait', 'decoy', 'go'].includes(state)) return;
    const early = state !== 'go';
    const ms = early ? 0 : Math.round(performance.now() - (greenAt.current?.at ?? performance.now()));
    navigator.vibrate?.(early ? [60, 40, 60] : 30);
    setMine((m) => ({ ...m, [round]: early ? 'False start' : `${ms} ms` }));
    await act('react', { round, ms, early });
  };

  const last = view.results.at(-1);
  const showResult = (state === 'closed' || state === 'break' || state === 'done') && last;
  const myLine = (r: NonNullable<typeof last>) => r.you === 'false' ? 'False start: you tapped before green.' : r.you === 'none' ? 'You didn’t tap this round.' : typeof r.you === 'number' ? `You: ${r.you} ms` : '';

  return (
    <section className="game reaction" aria-labelledby="reactionTitle">
      <header className="game-head">
        <div>
          <h2 id="reactionTitle">Reaction round</h2>
          <p className="dim">Tap when the light turns <b className="go-word">green</b>. A red flash is a trap. Fastest three each round score 3, 2 and 1.</p>
        </div>
        <span className="tag sodium">Round {Math.min(round + 1, view.rounds)} of {view.rounds}</span>
      </header>

      <button type="button" className={`tap-pad ${state}`} onPointerDown={(e) => { e.preventDefault(); tap(); }} onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); tap(); } }}
        disabled={disabled} aria-live="assertive" aria-label={tapped ? `Tapped: ${mine[round] ?? 'recorded'}` : LABEL[state]}>
        <Light state={state} />
        <span className="tap-label display">{state === 'ready' ? countdown || 'Go' : tapped && ['wait', 'decoy', 'go'].includes(state) ? (mine[round] ?? 'Tapped') : LABEL[state]}</span>
        {state === 'ready' && <span className="small dim">First light in {countdown}s. Keep a finger ready.</span>}
      </button>

      {showResult && (
        <div className="round-result" key={last.round}>
          <h3>Round {last.round + 1}</h3>
          {last.top.length ? (
            <ol className="podium">{last.top.map((t, i) => <li key={t.name}><b>{t.name}</b><span className="num">{t.ms} ms</span><span className="tag sodium">+{3 - i}</span></li>)}</ol>
          ) : <p className="dim">Nobody tapped in time.</p>}
          <p className="small">{myLine(last)}</p>
        </div>
      )}
      {state === 'done' && view.stagePoints.length > 0 && (
        <p className="small dim">This game: {view.stagePoints.map((p) => `${p.name} ${p.points}`).join(', ')}. Waiting for the organiser’s next game.</p>
      )}
      <p className="tiny dim">Your reaction is timed on this phone, from the moment it shows green. Tapping before green scores nothing for that round.</p>
    </section>
  );
}

export { REACTION_READY_MS };
