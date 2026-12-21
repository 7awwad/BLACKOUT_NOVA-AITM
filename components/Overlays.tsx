'use client';
// Full-screen moments: the power cut, a new game arriving, pause and the result.
import { useEffect, useRef, useState } from 'react';

export function BlackoutOverlay({ onDone, awards }: { onDone: () => void; awards?: string | null }) {
  const [step, setStep] = useState<'cut' | 'alert'>('cut');
  useEffect(() => {
    navigator.vibrate?.([120, 60, 120, 60, 300]);
    const t = setTimeout(() => setStep('alert'), 1500);
    return () => clearTimeout(t);
  }, []);
  return (
    <div className={`blackout ${step}`} role="alertdialog" aria-modal="true" aria-labelledby="boTitle">
      <div className="blackout-inner">
        <p className="display bo-word" id="boTitle">BLACKOUT</p>
        {step === 'alert' && (
          <div className="bo-body">
            <p>The power is down and every game has stopped. The coordinator’s number is split across QR cards hidden around the venue, and some cards are bluffs.</p>
            {awards && <p className="callout">{awards}</p>}
            <button className="btn big" type="button" onClick={onDone} autoFocus>Start the hunt</button>
          </div>
        )}
      </div>
    </div>
  );
}

export function StageIntro({ name, number, onDone, opponent }: { name: string; number: number; opponent?: string | null; onDone: () => void }) {
  // Keep the latest callback without restarting the timer on every re-render.
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => { const t = setTimeout(() => done.current(), 2600); return () => clearTimeout(t); }, []);
  return (
    <div className="stage-intro" role="status" onClick={onDone}>
      <div>
        <p className="small dim">Game {number}</p>
        <p className="display stage-name">{name}</p>
        {opponent !== undefined && <p className="lede">{opponent ? <>You’re up against <b className="paper">{opponent}</b></> : 'Your team sits this one out'}</p>}
      </div>
    </div>
  );
}

export function PausedOverlay() {
  return (
    <div className="pause-overlay" role="status">
      <p className="display">Paused</p>
      <p className="dim">The organiser stopped the clock. Hold tight.</p>
    </div>
  );
}

export function Finale({ winner, me, pin }: { winner: string | null; me?: string; pin?: string }) {
  const mine = !!winner && winner === me;
  return (
    <div className={`finale ${mine ? 'mine' : ''}`}>
      <p className="small dim">{winner ? 'First correct call' : 'Round over'}</p>
      <p className="display finale-name">{winner ?? 'The lights are back on'}</p>
      <p className="lede">{mine ? 'That’s you. Your team won BLACKOUT.' : winner ? 'won BLACKOUT. Thanks for playing.' : 'The organiser ended the round. Check the leaderboard for the final standings.'}</p>
      {pin && <a className="btn ghost" href={`/results/${pin}`}>See the full results</a>}
    </div>
  );
}
