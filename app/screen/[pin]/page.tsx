'use client';
// Projector view: join instructions, the live game, the leaderboard and the hunt.
import { use, useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { api, ClientError, formatClock, useCountdown, useLiveSync } from '@/lib/client.ts';
import type { screenView } from '@/lib/rules/mission.ts';
import Leaderboard from '@/components/Leaderboard.tsx';
import { Light, reactionState, useServerTime } from '@/components/games/Reaction.tsx';
import { enableSound, sfx } from '@/lib/sound.ts';
import type { ReactionView } from '@/lib/rules/reaction.ts';
import '../../game.css';
import '../screen.css';

type Screen = ReturnType<typeof screenView>;

export default function ScreenPage({ params }: { params: Promise<{ pin: string }> }) {
  const { pin } = use(params);
  const [s, setS] = useState<Screen | null>(null);
  const [error, setError] = useState('');
  const [qr, setQr] = useState('');
  const [host, setHost] = useState('');
  const [cut, setCut] = useState(false);
  const [sound, setSound] = useState(false);
  const prevPhase = useRef<string | null>(null);
  const prev = useRef<{ stage: number | null; goals: number; winner: string | null } | null>(null);

  const load = useCallback(async () => {
    try { setS(await api<Screen>('/api/screen/' + pin)); setError(''); }
    catch (e) { if (e instanceof ClientError && e.status === 404) setError(e.message); }
  }, [pin]);
  useEffect(() => { load(); }, [load]);
  useLiveSync(s?.id, load, !error && s?.phase !== 'ended');
  useEffect(() => {
    setHost(location.host);
    QRCode.toDataURL(`${location.origin}/play?pin=${pin}`, { width: 400, margin: 1, color: { dark: '#0d141c', light: '#ece6d6' } }).then(setQr).catch(() => {});
  }, [pin]);
  useEffect(() => {
    if (!s) return;
    if (prevPhase.current === 'games' && s.phase === 'hunt') { setCut(true); if (sound) sfx.blackout(); setTimeout(() => setCut(false), 4200); }
    prevPhase.current = s.phase;
  }, [s?.phase]); // eslint-disable-line react-hooks/exhaustive-deps

  // Sound cues for changes the room should hear about.
  useEffect(() => {
    if (!s) return;
    const now = { stage: s.stage?.number ?? null, goals: s.goals, winner: s.winner };
    const was = prev.current;
    prev.current = now;
    if (!was || !sound) return;
    if (now.stage !== null && now.stage !== was.stage) sfx.chime();
    if (now.goals > was.goals) sfx.horn();
    if (now.winner && !was.winner) sfx.winner();
  }, [s, sound]);

  const running = !!s && s.phase !== 'lobby' && s.phase !== 'ended' && !s.paused;
  const left = useCountdown(s?.left, s?.serverNow, running);
  useEffect(() => { if (sound && running && left > 0 && left <= 60) sfx.tick(left <= 10); }, [left, sound, running]);

  if (error) return <main className="center-screen"><p className="display" style={{ fontSize: '3rem' }}>{error}</p></main>;
  if (!s) return <main className="center-screen"><p className="dim">Loading the big screen…</p></main>;

  return (
    <div className={`screen phase-${s.phase}`}>
      <header className="screen-top">
        <span className={`wordmark ${s.phase === 'hunt' ? 'out' : ''}`}>BLACKOUT<span className="bulb" /></span>
        <span className="screen-event">{s.event.name}</span>
        <span className="screen-join">{host}/play <b>PIN {s.event.pin}</b></span>
        <span className={`clock screen-clock ${s.paused ? 'paused' : left <= 60 && running ? 'low' : ''}`}>{s.paused ? 'PAUSED' : formatClock(left)}</span>
        <button type="button" className={`sound-toggle ${sound ? 'on' : ''}`} onClick={() => { if (sound) setSound(false); else setSound(enableSound()); }} aria-pressed={sound}>{sound ? 'Sound on' : 'Turn sound on'}</button>
      </header>

      {s.paused && s.phase !== 'ended' && <div className="pause-overlay" role="status"><p className="display">Paused</p><p className="dim">The organiser stopped the clock.</p></div>}
      <main className="screen-main">
        <section className="screen-stage">
          {s.phase === 'lobby' && (
            <div className="screen-lobby">
              <div>
                <p className="screen-kicker">Join on your phone</p>
                <p className="display screen-url">{host}/play</p>
                <p className="display screen-pin num">{s.event.pin.slice(0, 3)} {s.event.pin.slice(3)}</p>
                <p className="screen-kicker">{s.teamCount} team{s.teamCount === 1 ? '' : 's'} in</p>
              </div>
              {qr && <img className="screen-qr" src={qr} alt="QR code to join the game" />}
            </div>
          )}
          {s.phase === 'games' && (
            s.stage ? (
              <div className="screen-game" key={s.stage.number}>
                <p className="screen-kicker">Game {s.stage.number}</p>
                <p className="display screen-title">{s.stage.name}</p>
                {s.duels.length > 0 && (
                  <ul className="screen-duels">{s.duels.map((d, i) => <li key={i}><b>{d.a}</b><span className="dim">vs</span><b>{d.b}</b><span className="tag">{d.status}</span></li>)}</ul>
                )}
                {s.reaction && <ScreenReaction view={s.reaction} serverNow={s.serverNow} refresh={load} sound={sound} />}
                {s.riddles.length > 0 && (
                  <ul className="screen-duels">{s.riddles.map((r, i) => <li key={i}><b>{r.title}</b><span className="tag">{r.solvedBy ? `Solved by ${r.solvedBy}` : 'Unsolved'}</span></li>)}</ul>
                )}
              </div>
            ) : <div className="screen-game"><p className="screen-kicker">Between games</p><p className="display screen-title">Next game soon</p></div>
          )}
          {(s.phase === 'hunt' || (s.phase === 'ended' && !s.winner)) && (
            <div className="screen-game">
              <p className="display screen-title alarm-text">{s.phase === 'hunt' ? 'BLACKOUT' : 'Round over'}</p>
              {s.phase === 'hunt' && <p className="screen-kicker">{s.totalFragments === 5 ? 'Five QR cards and two bluffs are hidden around the venue. Find the real ones, rebuild the number, make the call.' : 'Three QR cards are hidden around the venue. Find them, rebuild the number, make the call.'}</p>}
              <ul className="screen-hunt">{s.hunt.map((t) => (
                <li key={t.name} className={t.ready ? 'ready' : ''}>
                  <b>{t.name}</b>
                  <span className="frag-dots big">{Array.from({ length: s.totalFragments ?? 3 }, (_, i) => <i key={i} className={i < t.fragments ? 'on' : ''} />)}</span>
                  <span className="tags">{t.ready && <span className="tag signal">Has the number</span>}{t.jammed && <span className="tag alarm">Jammed</span>}{t.shield && <span className="tag">Shield</span>}</span>
                </li>
              ))}</ul>
            </div>
          )}
          {s.phase === 'ended' && s.winner && (
            <div className="screen-game">
              <p className="screen-kicker">First correct call</p>
              <p className="display screen-winner">{s.winner}</p>
              <p className="screen-kicker">wins BLACKOUT</p>
              <p className="screen-kicker">Full results: {host}/results/{s.event.pin}</p>
            </div>
          )}
        </section>
        <aside className="screen-board">
          <p className="screen-kicker">Leaderboard</p>
          <Leaderboard rows={s.leaderboard} limit={10} />
        </aside>
      </main>

      <footer className="screen-feed" aria-live="polite">{s.feed.slice(0, 3).map((f, i) => <span key={f.at + f.text} className={i === 0 ? 'new' : ''}>{f.text}</span>)}</footer>
      {cut && <div className="blackout cut"><div className="blackout-inner"><p className="display bo-word">BLACKOUT</p></div></div>}
    </div>
  );
}

function ScreenReaction({ view, serverNow, refresh, sound }: { view: ReactionView; serverNow: number; refresh: () => Promise<void>; sound: boolean }) {
  const now = useServerTime(serverNow);
  const { state, round, countdown } = reactionState(view, now);
  const last = useRef<string>('');
  useEffect(() => {
    const key = state + round;
    if (key === last.current) return;
    last.current = key;
    if (!sound) return;
    if (state === 'go') sfx.go();
    if (state === 'decoy') sfx.decoy();
  }, [state, round, sound]);
  const closeAt = view.timeline[round]?.closeAt;
  useEffect(() => {
    if (!closeAt) return;
    const wait = closeAt + 1800 - now;
    if (wait < 0 || wait > 20000) return;
    const t = setTimeout(() => { refresh(); }, wait);
    return () => clearTimeout(t);
  }, [closeAt]); // eslint-disable-line react-hooks/exhaustive-deps
  const result = view.results.at(-1);
  const showResult = (state === 'closed' || state === 'break' || state === 'done') && result;
  const label = { ready: `Starting in ${countdown}`, wait: 'Wait for green…', decoy: 'NOT YET', go: 'TAP NOW', closed: 'Round over', break: 'Next round', done: 'Finished' }[state];
  return (
    <div className={`screen-reaction ${state}`}>
      <Light state={state} size="screen" />
      <div className="stack">
        <p className="screen-kicker">Round {Math.min(round + 1, view.rounds)} of {view.rounds}</p>
        <p className="display screen-light-label">{label}</p>
        {showResult && (
          <ol className="podium screen-podium">{result.top.length ? result.top.map((t, i) => <li key={t.name}><b>{t.name}</b><span className="num">{t.ms} ms</span><span className="tag sodium">+{3 - i}</span></li>) : <li className="dim">Nobody tapped in time</li>}</ol>
        )}
      </div>
    </div>
  );
}
