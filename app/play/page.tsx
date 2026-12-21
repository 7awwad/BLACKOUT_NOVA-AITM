'use client';
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { api, ClientError, clockSample, formatClock, playerSession, useCountdown, useLiveSync, useToasts, type PlayerSession } from '@/lib/client.ts';
import type { playerView } from '@/lib/rules/mission.ts';
import Toasts from '@/components/Toasts.tsx';
import Modal from '@/components/Modal.tsx';
import BuiltBy from '@/components/BuiltBy.tsx';
import Leaderboard from '@/components/Leaderboard.tsx';
import Riddles from '@/components/games/Riddles.tsx';
import SeaBattle from '@/components/games/SeaBattle.tsx';
import Rocket from '@/components/games/Rocket.tsx';
import Reaction from '@/components/games/Reaction.tsx';
import Hunt from '@/components/Hunt.tsx';
import { BlackoutOverlay, Finale, PausedOverlay, StageIntro } from '@/components/Overlays.tsx';
import '../game.css';

type View = ReturnType<typeof playerView>;

export default function PlayPage() {
  return <Suspense fallback={<main className="center-screen"><p className="dim">Loading…</p></main>}><Play /></Suspense>;
}

function Play() {
  const params = useSearchParams();
  const router = useRouter();
  const pinParam = (params.get('pin') ?? '').replace(/\D/g, '').slice(0, 6);
  const clue = params.get('clue');
  const { toasts, push, dismiss } = useToasts();
  const [session, setSession] = useState<PlayerSession | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [step, setStep] = useState<'loading' | 'pin' | 'team' | 'play'>('loading');
  const [offline, setOffline] = useState(false);

  // Decide where to start: an existing team on this phone, the PIN step, or the team step.
  useEffect(() => {
    const saved = playerSession.get();
    if (saved && (!pinParam || saved.pin === pinParam)) { setSession(saved); setStep('play'); return; }
    setStep(pinParam ? 'team' : 'pin');
  }, [pinParam]);

  const load = useCallback(async () => {
    if (!session) return;
    try {
      const sent = Date.now();
      const v = await api<View>('/api/play?m=' + session.missionId, { headers: { 'x-team-token': session.token } });
      clockSample(v.serverNow, sent, Date.now());
      setView(v); setOffline(false);
    } catch (e) {
      if (e instanceof ClientError && (e.status === 401 || e.status === 404 || e.status === 410)) {
        // Keep the event's PIN in the address so the join form (with "My team already joined") opens, not an error (BO-22).
        playerSession.clear(); setSession(null); setView(null);
        if (e.status !== 404 && session.pin) { router.replace('/play?pin=' + session.pin); setStep('team'); }
        else { router.replace('/play'); setStep('pin'); }
        push(e.status === 401 ? 'This phone isn’t linked to a team in this event any more. If your team still exists, choose “My team already joined” and type its code.' : e.message, 'error');
      } else setOffline(true);
    }
  }, [session, push, router]);

  useEffect(() => { if (step === 'play' && session) load(); }, [step, session, load]);
  // An ended event never changes again, so stop asking (BO-04).
  useLiveSync(session?.missionId, load, step === 'play' && !!session && view?.phase !== 'ended');

  const act = useCallback(async (action: string, body: object = {}): Promise<string | false> => {
    if (!session) return false;
    try {
      const res = await api<{ view: View; message?: string }>('/api/play', { body: { m: session.missionId, action, ...body }, headers: { 'x-team-token': session.token } });
      setView(res.view);
      if (res.message && !['hint', 'react', 'sea-deploy'].includes(action)) push(res.message, 'ok'); // the status line already says these (BO-25)
      return res.message ?? '';
    } catch (e) {
      push((e as Error).message, 'error');
      await load();
      return false;
    }
  }, [session, push, load]);

  const joined = (s: PlayerSession, v: View) => {
    playerSession.set(s); setSession(s); setView(v); setStep('play');
    router.replace('/play?pin=' + s.pin + (clue ? '&clue=' + clue : ''));
  };

  if (step === 'loading') return <main className="center-screen"><p className="dim">Loading…</p></main>;
  if (step === 'pin') return <PinStep onPin={(p) => router.push('/play?pin=' + p + (clue ? '&clue=' + clue : ''))} />;
  if (step === 'team') return <><TeamStep key={pinParam} pin={pinParam} onJoined={joined} onBack={() => router.push('/play')} push={push} /><Toasts toasts={toasts} dismiss={dismiss} /></>;
  return <>
    {view && session ? <Terminal view={view} session={session} act={act} refresh={load} offline={offline} clue={clue} onLeave={() => { playerSession.clear(); setSession(null); setView(null); router.push('/'); }} />
      : <main className="center-screen"><p className="dim">Connecting to your team…</p></main>}
    <Toasts toasts={toasts} dismiss={dismiss} />
  </>;
}

function PinStep({ onPin }: { onPin: (pin: string) => void }) {
  const [pin, setPin] = useState('');
  return (
    <main className="center-screen">
      <form className="join-card" onSubmit={(e) => { e.preventDefault(); if (pin.length === 6) onPin(pin); }}>
        <Link className="wordmark" href="/">BLACKOUT<span className="bulb" /></Link>
        <h1 className="join-title">Join a game</h1>
        <label className="field"><span>Event PIN</span>
          <input className="input pin-input" inputMode="numeric" autoFocus autoComplete="off" maxLength={6} placeholder="000000" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))} />
        </label>
        <button className="btn big wide" disabled={pin.length !== 6}>Next</button>
        <p className="small dim">The organiser shows the 6-digit PIN on the big screen.</p>
        <BuiltBy className="join-credit" />
      </form>
    </main>
  );
}

function TeamStep({ pin, onJoined, onBack, push }: { pin: string; onJoined: (s: PlayerSession, v: View) => void; onBack: () => void; push: (t: string, k?: 'ok' | 'error' | 'info') => void }) {
  const [event, setEvent] = useState<{ name: string; phase: string; teams: number } | null>(null);
  const [problem, setProblem] = useState('');
  const [mode, setMode] = useState<'new' | 'existing'>('new');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api<{ event: NonNullable<typeof event> }>('/api/join', { body: { pin, peek: true } }).then((r) => setEvent(r.event)).catch((e) => setProblem(e.message));
  }, [pin]);
  const submit = async () => {
    setBusy(true);
    try {
      const r = await api<{ missionId: string; token: string; view: View }>('/api/join', { body: mode === 'new' ? { pin, name } : { pin, code } });
      onJoined({ pin, missionId: r.missionId, token: r.token, team: r.view.team.name }, r.view);
    } catch (e) { push((e as Error).message, 'error'); } finally { setBusy(false); }
  };
  const closed = event && (event.phase === 'hunt' || event.phase === 'ended');
  return (
    <main className="center-screen">
      <form className="join-card" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <Link className="wordmark" href="/">BLACKOUT<span className="bulb" /></Link>
        {problem ? <>
          <h1 className="join-title">PIN not found</h1>
          <p className="callout alarm">{problem}</p>
          <button type="button" className="btn wide" onClick={onBack}>Try another PIN</button>
        </> : !event ? <p className="dim">Checking PIN {pin}…</p> : <>
          <div>
            <p className="small dim">PIN {pin}</p>
            <h1 className="join-title">{event.name}</h1>
            <p className="dim small">{event.teams} team{event.teams === 1 ? '' : 's'} in so far</p>
          </div>
          <div className="segmented" role="tablist">
            <button type="button" role="tab" aria-selected={mode === 'new'} className={mode === 'new' ? 'on' : ''} onClick={() => setMode('new')}>New team</button>
            <button type="button" role="tab" aria-selected={mode === 'existing'} className={mode === 'existing' ? 'on' : ''} onClick={() => setMode('existing')}>My team already joined</button>
          </div>
          {mode === 'new' ? <>
            {closed ? <p className="callout alarm small">Registration has closed. If your team already joined, choose “My team already joined”.</p> : (
              <label className="field"><span>Team name</span>
                <input className="input" autoFocus required minLength={2} maxLength={24} value={name} onChange={(e) => setName(e.target.value)} placeholder="Pick something the big screen can show" />
              </label>
            )}
          </> : (
            <label className="field"><span>Team code</span>
              <input className="input code-input" required maxLength={10} autoCapitalize="characters" autoComplete="off" spellCheck={false} value={code} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5))} placeholder="•••••" />
              <span className="hint">The 5-character code on your teammate’s screen, under the team name.</span>
            </label>
          )}
          <button className="btn big wide" disabled={busy || (mode === 'new' ? !!closed || name.trim().length < 2 : code.length !== 5)}>{mode === 'new' ? 'Join as a new team' : 'Add this phone to my team'}</button>
          <button type="button" className="linkish small" onClick={onBack}>Use a different PIN</button>
        </>}
      </form>
    </main>
  );
}

function Terminal({ view, session, act, refresh, offline, clue, onLeave }: { view: View; session: PlayerSession; act: (a: string, b?: object) => Promise<string | false>; refresh: () => Promise<void>; offline: boolean; clue: string | null; onLeave: () => void }) {
  const running = view.phase !== 'lobby' && view.phase !== 'ended' && !view.paused;
  const left = useCountdown(view.left, view.serverNow, running);
  const jamLeft = useCountdown(view.team.jammedFor, view.serverNow, view.team.jammedFor > 0 && !view.paused);
  const [intro, setIntro] = useState<{ name: string; number: number; opponent?: string | null } | null>(null);
  const [blackout, setBlackout] = useState(false);
  const [menu, setMenu] = useState(false);
  const lastStage = useRef<string | null | undefined>(undefined);
  const clueUsed = useRef(false);
  const flagKey = 'blackout:seen:' + session.missionId;

  // A new game announces itself on every screen.
  useEffect(() => {
    const id = view.stage?.id ?? null;
    if (lastStage.current !== undefined && id && id !== lastStage.current && view.phase === 'games') {
      const g = view.game;
      const opponent = g?.kind === 'sea' ? g.sea?.opponent ?? null : g?.kind === 'rocket' ? g.rocket?.opponent ?? null : undefined;
      setIntro({ name: view.stage!.name, number: view.stage!.number, opponent });
    }
    lastStage.current = id;
  }, [view.stage?.id, view.phase]); // eslint-disable-line react-hooks/exhaustive-deps

  // The power cut plays once per phone.
  useEffect(() => {
    if (view.phase !== 'hunt') return;
    try { if (sessionStorage.getItem(flagKey)) return; sessionStorage.setItem(flagKey, '1'); } catch { /* ignore */ }
    setBlackout(true);
  }, [view.phase, flagKey]);

  // A QR card scanned with the phone camera opens this page with ?clue=.
  useEffect(() => {
    if (!clue || clueUsed.current) return;
    if (view.phase === 'hunt') { clueUsed.current = true; act('scan', { token: clue }); history.replaceState(null, '', '/play?pin=' + session.pin); }
  }, [clue, view.phase, act, session.pin]);

  const abilities = Object.entries(view.team.abilities).filter(([, n]) => n > 0).map(([k, n]) => `${n} ${k}`).join(', ');
  const me = view.leaderboard.find((r) => r.id === view.team.id);
  const closed = view.phase === 'ended' || !!view.winner || view.paused || left === 0;
  const disabled = closed || offline;

  return (
    <div className={`terminal phase-${view.phase}`}>
      <header className="term-bar">
        <div className="wrap term-bar-inner">
          <span className={`wordmark ${view.phase === 'hunt' ? 'out' : ''}`}>BLACKOUT<span className="bulb" /></span>
          <button type="button" className="team-chip" onClick={() => setMenu(true)} aria-label="Team details">
            <b>{view.team.name}</b><span className="dim">{view.team.points} pts{me ? ` · #${me.rank}` : ''}</span>
          </button>
          <span className={`clock ${view.paused ? 'paused' : left <= 60 && running ? 'low' : ''}`} aria-label="Time left">{formatClock(left)}</span>
        </div>
        {offline && <p className="offline">Reconnecting… your progress is saved.</p>}
        {!offline && left === 0 && !view.paused && view.phase !== 'ended' && view.phase !== 'lobby' && <p className="offline timeup" role="status">Time is up. Waiting for the organiser to add time or end the round.</p>}
      </header>

      <main className="wrap term-main">
        <div className="term-primary">
          {view.phase === 'lobby' && (
            <section className="waiting-card">
              <span className="tag signal"><span className="dot live" /> You’re in</span>
              <h2>{view.team.name}</h2>
              <p className="dim">Stay on this screen. The organiser will start the round and the first game will appear here.</p>
              <TeamCode code={view.team.rejoin} />
            </section>
          )}
          {view.phase === 'games' && !view.game && (
            <section className="waiting-card">
              <span className="tag sodium"><span className="dot live" /> Between games</span>
              <h2>Next game loading</h2>
              <p className="dim">The organiser is choosing the next game and who plays whom. It will open here by itself.</p>
            </section>
          )}
          {view.phase === 'games' && view.game?.kind === 'riddles' && <Riddles stageId={view.stage!.id} riddles={view.game.riddles} act={act} disabled={disabled} />}
          {view.phase === 'games' && view.game?.kind === 'sea' && <SeaBattle key={view.stage!.id} view={view.game.sea} act={act} disabled={disabled} />}
          {view.phase === 'games' && view.game?.kind === 'rocket' && <Rocket key={view.stage!.id} view={view.game.rocket} act={act} disabled={disabled} />}
          {view.phase === 'games' && view.game?.kind === 'reaction' && <Reaction key={view.stage!.id} view={view.game.reaction} serverNow={view.serverNow} act={act} refresh={refresh} disabled={disabled} />}
          {view.phase === 'hunt' && <Hunt team={view.team} phone={view.phone} caller={view.caller} layout={view.layout} rivals={view.rivals} practice={view.event.practice} practiceTokens={view.practiceTokens} jamLeft={jamLeft} closed={closed || offline} act={act} />}
          {view.phase === 'ended' && <Finale winner={view.winner} me={view.team.name} pin={view.event.pin} />}
        </div>
        <aside className="term-side">
          <div className="spread"><h3>Leaderboard</h3>{view.phase === 'hunt' && abilities && <span className="tag sodium small">{abilities}</span>}</div>
          <Leaderboard rows={view.leaderboard} me={view.team.id} />
          <p className="tiny dim">At BLACKOUT, 1st place gets Reveal and Jam, 2nd gets Jam and Shield, 3rd gets Shield.</p>
        </aside>
      </main>

      {view.paused && view.phase !== 'ended' && <PausedOverlay />}
      {intro && <StageIntro {...intro} onDone={() => setIntro(null)} />}
      {blackout && <BlackoutOverlay onDone={() => setBlackout(false)} awards={abilities ? `Your team earned: ${abilities}.` : null} />}
      {menu && (
        <Modal onClose={() => setMenu(false)} labelledBy="teamTitle">
            <h2 id="teamTitle">{view.team.name}</h2>
            <p className="dim">{view.event.name}, PIN {view.event.pin}</p>
            <TeamCode code={view.team.rejoin} />
            <div className="row">
              <button className="btn" type="button" onClick={() => setMenu(false)}>Back to the game</button>
              <button className="btn ghost small" type="button" onClick={onLeave}>Sign this phone out</button>
            </div>
            <p className="tiny dim">Signing out doesn’t remove your team. Rejoin any time with the PIN and team code.</p>
        </Modal>
      )}
    </div>
  );
}

function TeamCode({ code }: { code: string }) {
  return (
    <div className="team-code">
      <span className="small dim">Team code for teammates’ phones</span>
      <span className="display code">{code}</span>
      <span className="tiny dim">They choose “My team already joined” and type this.</span>
    </div>
  );
}
