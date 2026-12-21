'use client';
import { use, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import QRCode from 'qrcode';
import { QR_STYLES, qrDataUrl, qrSvg } from '@/lib/qrArt.ts';
import { api, ClientError, formatClock, hostedEvents, useCountdown, useLiveSync, useToasts } from '@/lib/client.ts';
import type { hostView } from '@/lib/rules/mission.ts';
import type { Riddle, StageKind } from '@/lib/rules/types.ts';
import Toasts from '@/components/Toasts.tsx';
import Modal from '@/components/Modal.tsx';
import Leaderboard from '@/components/Leaderboard.tsx';
import '../../desk.css';
import '../../game.css';

type HostMission = ReturnType<typeof hostView>;
// Finder colours for the printed cards: all dark enough for a phone camera.
const CARD_ACCENTS = ['#0d141c', '#8c1d12', '#1f3a5f', '#0d141c', '#4a1f5f', '#8c1d12', '#1f3a5f'];
const ordinal = (n: number) => n + (['th', 'st', 'nd', 'rd'][(n % 100 > 10 && n % 100 < 14) ? 0 : n % 10] ?? 'th');
type Tab = 'run' | 'teams' | 'riddles' | 'cards' | 'log';
const GAME_NAMES: Record<StageKind, string> = { riddles: 'Riddle & logic', sea: 'Sea Battle', rocket: 'Rocket Shootout', reaction: 'Reaction round' };
const DUELS: StageKind[] = ['sea', 'rocket'];
const AWARDS: Record<number, string> = { 1: 'Reveal + Jam', 2: 'Jam + Shield', 3: 'Shield' };

export default function DeskPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [key, setKey] = useState<string | null | undefined>(undefined);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    let stop = false;
    const roleOf = async (k: string) => {
      try { return (await api<{ role: 'host' | 'cohost' }>('/api/events/' + id, { headers: { 'x-host-key': k } })).role; } catch { return null; }
    };
    const open = async () => {
      const fromHash = new URLSearchParams(location.hash.slice(1)).get('key');
      const saved = hostedEvents.get(id);
      if (!fromHash) { if (!stop) setKey(saved?.key ?? null); return; }
      history.replaceState(null, '', location.pathname);
      const role = await roleOf(fromHash);
      // Never let a co-host link replace the organiser's own key on this device (BO-03).
      if (role === 'cohost' && saved?.key && saved.key !== fromHash && (await roleOf(saved.key)) === 'host') {
        if (stop) return;
        setNotice('This device already has the organiser desk, so it stays the organiser desk. Open the co-host link on your helper’s phone instead.');
        setKey(saved.key);
        return;
      }
      hostedEvents.save({ id, pin: saved?.pin ?? '', name: saved?.name ?? 'Event', key: fromHash, role: role ?? undefined, createdAt: saved?.createdAt ?? Date.now() });
      if (!stop) setKey(fromHash);
    };
    open();
    // Pasting a desk link while already on this page only changes the hash (BO-26).
    const onHash = () => { if (location.hash.includes('key=')) { setKey(undefined); open(); } };
    window.addEventListener('hashchange', onHash);
    return () => { stop = true; window.removeEventListener('hashchange', onHash); };
  }, [id]);
  if (key === undefined) return <main className="center-screen"><p className="dim">Opening the desk…</p></main>;
  if (!key) return (
    <main className="center-screen">
      <div className="join-card">
        <Link className="wordmark" href="/">BLACKOUT<span className="bulb" /></Link>
        <h1 className="join-title">This desk is private</h1>
        <p className="dim">Only the organiser’s device or the private desk link can open this event’s controls. If you’re a player, join with the PIN instead.</p>
        <Link className="btn wide" href="/play">Join as a player</Link>
      </div>
    </main>
  );
  return <Desk key={key} id={id} hostKey={key} notice={notice} />;
}

function Desk({ id, hostKey, notice }: { id: string; hostKey: string; notice: string }) {
  const { toasts, push, dismiss } = useToasts();
  useEffect(() => { if (notice) push(notice, 'ok'); }, [notice, push]);
  const [m, setM] = useState<HostMission | null>(null);
  const [denied, setDenied] = useState('');
  const [offline, setOffline] = useState(false);
  const [tab, setTab] = useState<Tab>('run');
  const [busy, setBusy] = useState(false);
  const [origin, setOrigin] = useState('');
  const [role, setRole] = useState<'host' | 'cohost'>('host');
  const [cohostLink, setCohostLink] = useState('');
  useEffect(() => setOrigin(location.origin), []);
  const headers = useMemo(() => ({ 'x-host-key': hostKey }), [hostKey]);

  const load = useCallback(async () => {
    try {
      const r = await api<{ mission: HostMission; role: 'host' | 'cohost' }>('/api/events/' + id, { headers });
      setM(r.mission); setRole(r.role); setOffline(false);
      const saved = hostedEvents.get(id);
      const name = (r.mission.practice ? 'Practice: ' : '') + r.mission.name;
      if (saved && saved.key === hostKey && (saved.pin !== r.mission.pin || saved.name !== name || saved.role !== r.role)) hostedEvents.save({ ...saved, pin: r.mission.pin, name, role: r.role });
    } catch (e) {
      if (e instanceof ClientError && (e.status === 403 || e.status === 404)) setDenied(e.message); else setOffline(true);
    }
  }, [id, headers, hostKey]);
  useEffect(() => { load(); }, [load]);
  useLiveSync(id, load, !denied && m?.phase !== 'ended');

  const act = useCallback(async (action: string, body: object = {}) => {
    setBusy(true);
    try {
      const r = await api<{ mission: HostMission; message?: string; cohostKey?: string | null }>('/api/events/' + id, { body: { action, ...body }, headers });
      setM(r.mission); if (r.message) push(r.message, 'ok');
      if (action === 'cohost' && r.cohostKey) setCohostLink(`${location.origin}/host/${id}#key=${r.cohostKey}`);
      if (action === 'cohost-revoke') setCohostLink('');
      return true;
    } catch (e) { push((e as Error).message, 'error'); return false; } finally { setBusy(false); }
  }, [id, headers, push]);

  const running = !!m && m.phase !== 'lobby' && m.phase !== 'ended' && !m.pausedAt;
  const left = useCountdown(m?.left, m?.serverNow, running);

  if (denied) return <main className="center-screen"><div className="join-card"><h1 className="join-title">Can’t open this desk</h1><p className="callout alarm">{denied}</p><Link className="btn" href="/host">Back to your events</Link></div></main>;
  if (!m) return <main className="center-screen"><p className="dim">Connecting to mission control…</p></main>;

  const joinUrl = `${origin}/play?pin=${m.pin}`;
  const deskLink = `${origin}/host/${id}#key=${hostKey}`;
  const copy = async (text: string, what: string) => { try { await navigator.clipboard.writeText(text); push(`${what} copied.`, 'ok'); } catch { push('Copy failed. Select the text and copy it by hand.', 'error'); } };

  return (
    <div className={`desk phase-${m.phase}`}>
      <header className="desk-bar no-print">
        <div className="wrap desk-bar-inner">
          <Link className={`wordmark ${m.phase === 'hunt' ? 'out' : ''}`} href="/host">BLACKOUT<span className="bulb" /></Link>
          <div className="desk-title"><b>{m.name}</b>{m.practice && <span className="tag sodium">Practice</span>}</div>
          <button type="button" className="pin-chip" onClick={() => copy(joinUrl, 'Join link')} title="Copy the player join link">PIN <b className="num">{m.pin}</b></button>
          <div className="clock-box">
            <span className={`clock ${m.pausedAt ? 'paused' : left <= 60 && running ? 'low' : ''}`}>{formatClock(left)}</span>
            {m.phase !== 'lobby' && m.phase !== 'ended' && (
              <div className="row" style={{ gap: 6 }}>
                <button className="btn ghost small" disabled={busy} onClick={() => act(m.pausedAt ? 'resume' : 'pause')}>{m.pausedAt ? 'Resume' : 'Pause'}</button>
                <button className="btn ghost small" disabled={busy} onClick={() => act('extend', { minutes: 5 })} title="Add five minutes">+5 min</button>
              </div>
            )}
          </div>
        </div>
        <nav className="wrap tabs" aria-label="Desk sections">
          {((role === 'host' ? ['run', 'teams', 'riddles', 'cards', 'log'] : ['run', 'teams', 'cards', 'log']) as Tab[]).map((t) => (
            <button key={t} className={tab === t ? 'on' : ''} aria-current={tab === t ? 'page' : undefined} onClick={() => setTab(t)}>
              {{ run: 'Run the round', teams: `Teams (${m.teams.length})`, riddles: 'Riddles', cards: 'QR cards', log: 'Activity' }[t]}
            </button>
          ))}
        </nav>
        {offline && <p className="offline">Reconnecting to mission control…</p>}
        {/* At 0:00 the round waits for a decision instead of silently refusing every move. */}
        {left === 0 && (m.phase === 'games' || m.phase === 'hunt') && !m.pausedAt && (
          <div className="timeup-bar" role="alert">
            <span><b>Time is up.</b> Players can’t make moves until you add time{role === 'host' ? ', or end the round from Run the round' : ''}.</span>
            <button className="btn small" disabled={busy} onClick={() => act('extend', { minutes: 5 })}>Add 5 minutes</button>
          </div>
        )}
        {role === 'cohost' && <p className="cohost-bar">Co-host desk: you can confirm calls, adjust points and abilities, and pause the clock. The organiser runs the games and BLACKOUT.</p>}
      </header>

      <main className="wrap desk-main">
        {tab === 'run' && <Run m={m} act={act} busy={busy} joinUrl={joinUrl} origin={origin} cohost={role === 'cohost'} />}
        {tab === 'teams' && <Teams m={m} act={act} busy={busy} cohost={role === 'cohost'} />}
        {/* Kept mounted while hidden so unsaved edits survive switching tabs (BO-09). */}
        {role === 'host' && <div hidden={tab !== 'riddles'}><RiddleEditor m={m} act={act} busy={busy} /></div>}
        {tab === 'cards' && <Cards m={m} origin={origin} />}
        {tab === 'log' && (
          <section className="panel">
            <h2 className="h-small">Activity</h2>
            <ol className="log">{m.log.map((l, i) => <li key={i}><time className="num">{new Date(l.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</time><span>{l.text}</span></li>)}</ol>
          </section>
        )}
        <section className="panel desk-links no-print">
          <h2 className="h-small">Links</h2>
          <div className="link-row"><span><b>Players</b><span className="dim small">{joinUrl}</span></span><button className="btn ghost small" onClick={() => copy(joinUrl, 'Join link')}>Copy</button></div>
          <div className="link-row"><span><b>Big screen</b><span className="dim small">{origin}/screen/{m.pin}</span></span><a className="btn ghost small" href={`/screen/${m.pin}`} target="_blank" rel="noreferrer">Open</a></div>
          <div className="link-row"><span><b>Results to share</b><span className="dim small">{origin}/results/{m.pin}</span></span><a className="btn ghost small" href={`/results/${m.pin}`} target="_blank" rel="noreferrer">Open</a></div>
          <div className="link-row"><span><b>{role === 'host' ? 'This desk, on another device' : 'This co-host desk, on another device'}</b><span className="dim small">Keep this private. {role === 'host' ? 'Anyone with it can run your event.' : 'Anyone with it can confirm calls and change points.'}</span></span><button className="btn ghost small" onClick={() => copy(deskLink, 'Private desk link')}>Copy</button></div>
          {role === 'host' && (
            <div className="link-row">
              <span><b>Co-host link</b><span className="dim small">{cohostLink ? 'Send this to your helper. It’s shown once; making a new one turns the old one off.' : m.hasCohost ? 'A co-host link is active.' : 'For a helper who confirms calls and keeps score, but can’t start games, trigger BLACKOUT or end the round.'}</span>{cohostLink && <code className="cohost-link" title="Use Copy to send it">{cohostLink.replace(/key=.*/, 'key=•••••• (hidden, use Copy)')}</code>}</span>
              <span className="row" style={{ gap: 6 }}>
                {cohostLink && <button className="btn small" onClick={() => copy(cohostLink, 'Co-host link')}>Copy</button>}
                <button className="btn ghost small" disabled={busy} onClick={() => act('cohost')}>{m.hasCohost ? 'New link' : 'Create'}</button>
                {m.hasCohost && <button className="btn ghost small" disabled={busy} onClick={() => act('cohost-revoke')}>Turn off</button>}
              </span>
            </div>
          )}
        </section>
      </main>
      <Toasts toasts={toasts} dismiss={dismiss} />
    </div>
  );
}

type ActFn = (action: string, body?: object) => Promise<boolean>;

function Run({ m, act, busy, joinUrl, origin, cohost }: { m: HostMission; act: ActFn; busy: boolean; joinUrl: string; origin: string; cohost: boolean }) {
  const [confirmBlackout, setConfirmBlackout] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const winner = m.teams.find((t) => t.id === m.winner);

  return (
    <div className="run-grid">
      <div className="stack">
        {m.phase === 'lobby' && <Lobby m={m} act={act} busy={busy} joinUrl={joinUrl} origin={origin} cohost={cohost} />}
        {m.phase === 'games' && <>
          {m.stage ? <LiveStage m={m} act={act} busy={busy} cohost={cohost} /> : cohost ? <section className="panel"><h2>Between games</h2><p className="dim">The organiser is choosing the next game.</p></section> : null}
          {!cohost && <NextGame key={(m.stage?.kind ?? "none") + m.stages.length} m={m} act={act} busy={busy} />}
          {!cohost && <section className="panel blackout-panel">
            <div>
              <h2>Cut the power</h2>
              <p className="dim">BLACKOUT stops every game on every screen, hands out abilities from the leaderboard, and opens the QR hunt. It can’t be undone.</p>
            </div>
            <button className="btn alarm big" disabled={busy || !!m.pausedAt} onClick={() => setConfirmBlackout(true)}>Trigger BLACKOUT</button>
          </section>}
        </>}
        {(m.phase === 'hunt' || m.phase === 'ended') && <HuntDesk m={m} act={act} busy={busy} />}
        {m.phase === 'ended' && (
          <section className="panel finale">
            <p className="small dim">{winner ? 'First correct call' : 'Round over'}</p>
            <p className="display finale-name">{winner?.name ?? 'Ended'}</p>
          </section>
        )}
        {!cohost && m.phase !== 'ended' && m.phase !== 'lobby' && <button className="linkish small end-link" onClick={() => setConfirmEnd(true)}>End the round without a winner</button>}
      </div>
      <aside className="stack desk-side">
        <section className="panel">
          <div className="spread"><h2 className="h-small">Leaderboard</h2><span className="tiny dim">Adjust points</span></div>
          <Leaderboard rows={m.leaderboard} extra={(r) => (
            <span className="adjust">
              <button aria-label={`Remove a point from ${r.name}`} disabled={busy} onClick={() => act('points', { teamId: r.id, delta: -1 })}>−</button>
              <button aria-label={`Add a point to ${r.name}`} disabled={busy} onClick={() => act('points', { teamId: r.id, delta: 1 })}>+</button>
            </span>
          )} />
          {m.phase === 'games' && <p className="tiny dim">At BLACKOUT: 1st gets Reveal + Jam, 2nd Jam + Shield, 3rd Shield. Teams on 0 points get nothing.</p>}
        </section>
        <section className="panel">
          <h2 className="h-small">Latest</h2>
          <ol className="log short">{m.log.slice(0, 8).map((l, i) => <li key={i}><time className="num">{new Date(l.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</time><span>{l.text}</span></li>)}</ol>
        </section>
      </aside>

      {confirmBlackout && (
        <Modal onClose={() => setConfirmBlackout(false)} role="alertdialog" labelledBy="boConfirm">
            <h2 id="boConfirm">Trigger BLACKOUT?</h2>
            <p className="dim">{m.stage ? `${GAME_NAMES[m.stage.kind]} will stop mid-game. ` : ''}Every team moves to the QR hunt. Abilities go out like this:</p>
            <ul className="award-preview">
              {m.leaderboard.filter((r) => r.points > 0 && AWARDS[r.rank]).map((r) => <li key={r.id}><b>{r.name}</b><span className="dim">#{r.rank}, {AWARDS[r.rank]}</span></li>)}
              {!m.leaderboard.some((r) => r.points > 0 && AWARDS[r.rank]) && <li className="dim">No team has points, so nobody gets abilities.</li>}
            </ul>
            <p className="small dim">Make sure all the QR cards, bluffs included, are hidden before you press it.</p>
            <div className="row">
              <button className="btn alarm" disabled={busy} onClick={async () => { if (await act('blackout')) setConfirmBlackout(false); }}>Cut the power</button>
              <button className="btn ghost" data-autofocus onClick={() => setConfirmBlackout(false)}>Not yet</button>
            </div>
        </Modal>
      )}
      {confirmEnd && (
        <Modal onClose={() => setConfirmEnd(false)} role="alertdialog" labelledBy="endConfirm">
            <h2 id="endConfirm">End the round?</h2>
            <p className="dim">Every screen stops and shows the final leaderboard. No team is named the winner. This can’t be undone.</p>
            <div className="row">
              <button className="btn alarm" disabled={busy} onClick={async () => { if (await act('end')) setConfirmEnd(false); }}>End the round</button>
              <button className="btn ghost" data-autofocus onClick={() => setConfirmEnd(false)}>Keep playing</button>
            </div>
        </Modal>
      )}
    </div>
  );
}

function JoinQr({ url }: { url: string }) {
  const [src, setSrc] = useState('');
  useEffect(() => { if (url.startsWith('http')) QRCode.toDataURL(url, { width: 360, margin: 1, color: { dark: '#0d141c', light: '#ece6d6' } }).then(setSrc).catch(() => setSrc('')); }, [url]);
  return src ? <img className="join-qr" src={src} alt={`QR code to join: ${url}`} /> : <div className="join-qr" />;
}

function Lobby({ m, act, busy, joinUrl, origin, cohost }: { m: HostMission; act: ActFn; busy: boolean; joinUrl: string; origin: string; cohost: boolean }) {
  return (
    <section className="panel lobby">
      <div className="lobby-join">
        <div className="stack">
          <h2>Players join here</h2>
          <p className="lede">Go to <b className="paper">{origin.replace(/^https?:\/\//, '')}/play</b> and enter</p>
          <p className="display big-pin num">{m.pin.slice(0, 3)} {m.pin.slice(3)}</p>
          <p className="small dim">Or scan the code. Put this on the projector with the big-screen link below.</p>
        </div>
        <JoinQr url={joinUrl} />
      </div>
      <div className="spread">
        <h3>{m.teams.length === 0 ? 'Waiting for teams…' : `${m.teams.length} team${m.teams.length > 1 ? 's' : ''} in`}</h3>
        {!cohost && <button className="btn big" disabled={busy || m.teams.length < 2} onClick={() => act('start')}>Start the round</button>}
      </div>
      <ul className="team-pills">{m.teams.map((t) => <li key={t.id}>{t.name}</li>)}</ul>
      {m.teams.length < 2 && <p className="tiny dim">You need at least two teams to start. The clock starts when you press Start.</p>}
    </section>
  );
}

function autoPairs(m: HostMission, mode: 'rank' | 'shuffle'): string[][] {
  const ids = mode === 'rank' ? m.leaderboard.map((r) => r.id) : [...m.teams.map((t) => t.id)].sort(() => Math.random() - 0.5);
  const out: string[][] = [];
  for (let i = 0; i + 1 < ids.length; i += 2) out.push([ids[i], ids[i + 1]]);
  return out;
}

function NextGame({ m, act, busy }: { m: HostMission; act: ActFn; busy: boolean }) {
  const order: StageKind[] = ['riddles', 'sea', 'rocket', 'reaction'];
  const [kind, setKind] = useState<StageKind>(m.stage ? order[(order.indexOf(m.stage.kind) + 1) % order.length] : 'riddles');
  const [rounds, setRounds] = useState(5);
  const [pairs, setPairs] = useState<string[][]>(() => autoPairs(m, 'rank'));
  const teamIds = m.teams.map((t) => t.id).join();
  useEffect(() => { setPairs(autoPairs(m, 'rank')); }, [teamIds]); // eslint-disable-line react-hooks/exhaustive-deps
  const used = new Set(pairs.flat());
  const benched = m.teams.filter((t) => !used.has(t.id));
  const setSlot = (row: number, side: number, id: string) => {
    setPairs((p) => {
      const next = p.map((x) => [...x]);
      const prev = next[row][side];
      // Swapping keeps every team in exactly one slot.
      for (const pair of next) for (let s = 0; s < 2; s++) if (pair[s] === id) pair[s] = prev;
      next[row][side] = id;
      return next;
    });
  };
  const duel = DUELS.includes(kind);
  const valid = !duel || (pairs.length > 0 && pairs.every((p) => p[0] && p[1] && p[0] !== p[1]));

  return (
    <section className="panel stack next-game">
      <div className="spread">
        <h2>{m.stage ? 'Switch to the next game' : 'Choose the first game'}</h2>
        {m.stages.length > 0 && <span className="tiny dim">{m.stages.length} played: {m.stages.map((s) => GAME_NAMES[s.kind]).reverse().join(', ')}</span>}
      </div>
      <div className="game-picker" role="radiogroup" aria-label="Game">
        {order.map((k) => (
          <button key={k} type="button" role="radio" aria-checked={kind === k} className={kind === k ? 'on' : ''} onClick={() => setKind(k)}>
            <b>{GAME_NAMES[k]}</b>
            <span className="small dim">{{ riddles: `All teams at once, ${m.riddles.length} riddles`, sea: 'Pairs of teams, hidden fleets', rocket: 'Pairs of teams, car-football penalties', reaction: 'All teams at once, fastest tap on green' }[k]}</span>
          </button>
        ))}
      </div>
      {kind === 'reaction' && (
        <label className="field rounds-field">
          <span>Rounds <span className="hint">About 10 seconds each. Best on the big screen with sound on.</span></span>
          <select className="input" value={rounds} onChange={(e) => setRounds(Number(e.target.value))}>{[3, 4, 5, 6, 7, 8, 10].map((n) => <option key={n} value={n}>{n} rounds</option>)}</select>
        </label>
      )}
      {duel && (
        <div className="stack">
          <div className="spread">
            <h3>Who plays whom</h3>
            <span className="row">
              <button type="button" className="btn ghost small" onClick={() => setPairs(autoPairs(m, 'rank'))}>Pair by ranking</button>
              <button type="button" className="btn ghost small" onClick={() => setPairs(autoPairs(m, 'shuffle'))}>Shuffle</button>
            </span>
          </div>
          <ol className="pairs">
            {pairs.map((p, i) => (
              <li key={i}>
                <select className="input" value={p[0]} onChange={(e) => setSlot(i, 0, e.target.value)} aria-label={`Duel ${i + 1}, first team`}>{m.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
                <span className="vs">vs</span>
                <select className="input" value={p[1]} onChange={(e) => setSlot(i, 1, e.target.value)} aria-label={`Duel ${i + 1}, second team`}>{m.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
                {pairs.length > 1 && <button type="button" className="linkish tiny" onClick={() => setPairs((x) => x.filter((_, n) => n !== i))}>Remove duel</button>}
              </li>
            ))}
          </ol>
          <div className="row small">
            {benched.length > 0 && <span className="dim">Sitting out: {benched.map((t) => t.name).join(', ')}</span>}
            {benched.length >= 2 && <button type="button" className="linkish small" onClick={() => setPairs((x) => [...x, [benched[0].id, benched[1].id]])}>Add a duel for them</button>}
          </div>
        </div>
      )}
      <button className="btn big" disabled={busy || !valid || !!m.pausedAt} onClick={() => act('stage', { kind, pairs: duel ? pairs : undefined, rounds: kind === 'reaction' ? rounds : undefined })}>
        {m.stage ? (m.stage.kind === kind ? `Restart ${GAME_NAMES[kind]} as a new game` : `End ${GAME_NAMES[m.stage.kind]} and start ${GAME_NAMES[kind]}`) : `Start ${GAME_NAMES[kind]} on every screen`}
      </button>
      {m.pausedAt && <p className="tiny dim">Resume the round to switch games.</p>}
    </section>
  );
}

function LiveStage({ m, act, busy, cohost }: { m: HostMission; act: ActFn; busy: boolean; cohost: boolean }) {
  const s = m.stage!;
  const name = (id: string) => m.teams.find((t) => t.id === id)?.name ?? '—';
  return (
    <section className="panel stack live-stage">
      <div className="spread">
        <div><span className="tag signal"><span className="dot live" /> Live on every screen</span><h2>Game {s.number}: {GAME_NAMES[s.kind]}</h2></div>
        {!cohost && <button className="btn ghost" disabled={busy} onClick={() => act('end-stage')}>Finish this game</button>}
      </div>
      {s.kind === 'riddles' && (
        <table className="desk-table">
          <thead><tr><th>Riddle</th><th>Answer</th><th>Solved by</th></tr></thead>
          <tbody>{s.riddles!.map((r, i) => {
            const solvers = s.solves!.filter((x) => x.riddle === i);
            return <tr key={i}><td>{r.title}</td><td className="dim">{r.answer}</td><td>{solvers.length ? solvers.map((x) => name(x.team)).join(', ') : <span className="dim">Nobody yet</span>}</td></tr>;
          })}</tbody>
        </table>
      )}
      {s.kind === 'sea' && (
        <ul className="duels">{s.sea!.map((g) => (
          <li key={g.id}>
            <b>{name(g.teams[0])} <span className="dim">vs</span> {name(g.teams[1])}</b>
            <span className={`tag ${g.winner ? 'signal' : ''}`}>{g.winner ? `${name(g.winner)} won` : g.startedAt ? `${name(g.turn)} to fire, ${g.shots.length} shots so far` : `${Object.keys(g.fleets).length} of 2 fleets locked`}</span>
          </li>
        ))}</ul>
      )}
      {s.kind === 'reaction' && m.reactionLive && (() => {
        const v = m.reactionLive;
        const played = v.results.length;
        return (
          <div className="stack">
            <p className="dim">{played >= v.rounds ? 'All rounds played. Finish the game or start the next one.' : `Round ${Math.min(played + 1, v.rounds)} of ${v.rounds} is on every screen.`}</p>
            {v.results.length > 0 && (
              <table className="desk-table">
                <thead><tr><th>Round</th><th>Fastest</th><th>2nd</th><th>3rd</th></tr></thead>
                <tbody>{v.results.map((r) => (
                  <tr key={r.round}><td>{r.round + 1}</td>{[0, 1, 2].map((n) => <td key={n}>{r.top[n] ? <>{r.top[n].name} <span className="dim num">{r.top[n].ms} ms</span></> : <span className="dim">—</span>}</td>)}</tr>
                ))}</tbody>
              </table>
            )}
          </div>
        );
      })()}
      {s.kind === 'rocket' && (
        <ul className="duels">{s.rocket!.map((g) => (
          <li key={g.id}>
            <b>{name(g.teams[0])} <span className="num">{g.goals[g.teams[0]]} – {g.goals[g.teams[1]]}</span> {name(g.teams[1])}</b>
            <span className={`tag ${g.winner || g.draw ? 'signal' : ''}`}>{g.winner ? `${name(g.winner)} won` : g.draw ? 'Draw' : `Kick ${g.kicks.length + 1}, ${name(g.turn!.attacker)} shooting`}</span>
          </li>
        ))}</ul>
      )}
      <p className="tiny dim">{m.stage?.kind === 'reaction' ? 'Points are added after each round. Finishing early skips the rounds not yet played.' : 'Points are added as soon as a duel or riddle is won. Finishing the game early leaves unfinished duels without points.'}</p>
    </section>
  );
}

function HuntDesk({ m, act, busy }: { m: HostMission; act: ActFn; busy: boolean }) {
  const [confirm, setConfirm] = useState<string | null>(null);
  const team = m.teams.find((t) => t.id === confirm);
  const list = m.coordinatorList;
  const many = list.length > 1;
  // Verification order, so the organiser can tell who got there first across coordinators.
  const order = m.teams.filter((t) => t.readyAt).sort((a, b) => a.readyAt! - b.readyAt!).map((t) => t.id);
  return (
    <section className="panel stack">
      <div className="spread">
        <h2>{m.phase === 'hunt' ? 'The hunt is on' : 'Hunt results'}</h2>
        {many ? <span className="tag alarm">{list.length} coordinators{m.practice ? ', practice numbers' : ''}</span>
          : <span className="tag alarm">Number {m.practice ? 'is a practice dummy' : `ends in ${m.phone.slice(-4)}`}</span>}
      </div>
      {many && (
        <ul className="coord-list">
          {list.map((c, i) => (
            <li key={i}><b>{c.label}</b><span className="dim small num">{m.practice ? 'practice' : `ends in ${c.phone.slice(-4)}`}, {((n) => `${n} team${n === 1 ? '' : 's'}`)(m.teams.filter((t) => t.coord === i).length)}</span></li>
          ))}
        </ul>
      )}
      <p className="dim small">{many
        ? 'Each team rebuilds and calls its own coordinator’s number, so calls are spread out. When a call comes in, the coordinator tells you the team name. Confirm the team that verified the number first: the Verified column shows the order.'
        : 'When a team calls, check your call log. Confirm the first team that called with the right team name. Only teams that verified the number can be confirmed.'}</p>
      <div className="table-scroll">
        <table className="desk-table hunt-table">
          <thead><tr><th>Team</th>{many && <th>Calls</th>}<th>Fragments</th><th>Abilities</th><th>Status</th><th><span className="sr-only">Action</span></th></tr></thead>
          <tbody>{m.leaderboard.map((r) => {
            const t = m.teams.find((x) => x.id === r.id)!;
            return (
              <tr key={t.id} className={m.winner === t.id ? 'win-row' : ''}>
                <td data-label="Team"><b>{t.name}</b><span className="tiny dim block">#{r.rank}, {t.points} pts</span></td>
                {many && <td data-label="Calls" className="nowrap">{list[t.coord]?.label}</td>}
                <td data-label="Fragments"><span className="frag-dots">{m.fragments.map((_, i) => <i key={i} className={i < t.clues.length ? 'on' : ''} />)}</span>{(t.bluffs?.length ?? 0) > 0 && <span className="tiny dim block">{t.bluffs!.length} bluff{t.bluffs!.length > 1 ? 's' : ''}</span>}</td>
                <td className="ability-cell" data-label="Abilities">
                  {(['reveal', 'jam', 'shield'] as const).map((k) => (
                    <span key={k} className="ab">
                      {k} {t.abilities[k]}
                      {m.phase === 'hunt' && <><button aria-label={`Take a ${k} from ${t.name}`} disabled={busy || t.abilities[k] < 1} onClick={() => act('grant', { teamId: t.id, kind: k, delta: -1 })}>−</button><button aria-label={`Give a ${k} to ${t.name}`} disabled={busy} onClick={() => act('grant', { teamId: t.id, kind: k, delta: 1 })}>+</button></>}
                    </span>
                  ))}
                  {t.shield && <span className="tag signal tiny">Shield up</span>}
                </td>
                <td data-label="Status">{m.winner === t.id ? <span className="tag signal">Winner</span> : t.readyAt ? <span className="tag sodium">{many ? `Verified ${ordinal(order.indexOf(t.id) + 1)}` : 'Has the number'}</span> : t.jammedFor > 0 ? <span className="tag alarm">Jammed {t.jammedFor}s</span> : <span className="dim small">Hunting</span>}</td>
                <td className="hunt-action">{m.phase === 'hunt' && <button className="btn small signal" aria-label={`Confirm ${t.name}’s call`} disabled={busy || !t.readyAt || !!m.winner} onClick={() => setConfirm(t.id)}>Confirm call</button>}</td>
              </tr>
            );
          })}</tbody>
        </table>
      </div>
      {team && (
        <Modal onClose={() => setConfirm(null)} role="alertdialog" labelledBy="winConfirm">
            <h2 id="winConfirm">Confirm {team.name}?</h2>
            <p className="dim">They become the winner of BLACKOUT, and every screen shows the result. This ends the round.</p>
            <div className="row">
              <button className="btn signal" disabled={busy} onClick={async () => { if (await act('winner', { teamId: team.id })) setConfirm(null); }}>Yes, {team.name} called first</button>
              <button className="btn ghost" data-autofocus onClick={() => setConfirm(null)}>Go back</button>
            </div>
        </Modal>
      )}
    </section>
  );
}

function Teams({ m, act, busy, cohost }: { m: HostMission; act: ActFn; busy: boolean; cohost: boolean }) {
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [removing, setRemoving] = useState<{ id: string; name: string } | null>(null);
  return (
    <section className="panel stack">
      <h2>Teams</h2>
      <p className="dim small">A team adds more phones by choosing “My team already joined” and typing its team code. Teams can only be removed before the round starts.</p>
      {m.teams.length === 0 ? <p className="dim">No teams yet. Share the PIN to get them in.</p> : (
        <div className="table-scroll">
          <table className="desk-table">
            <thead><tr><th>Team</th><th>Team code</th><th>Phones</th><th>Points</th><th><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>{m.teams.map((t) => (
              <tr key={t.id}>
                <td>{editing?.id === t.id ? (
                  <form className="row" onSubmit={async (e) => { e.preventDefault(); if (await act('rename', { teamId: t.id, name: editing.name })) setEditing(null); }}>
                    <input className="input" autoFocus maxLength={24} value={editing.name} onChange={(e) => setEditing({ id: t.id, name: e.target.value })} aria-label="Team name" />
                    <button className="btn small" disabled={busy}>Save</button>
                    <button type="button" className="linkish small" onClick={() => setEditing(null)}>Cancel</button>
                  </form>
                ) : <b>{t.name}</b>}</td>
                <td className="display num team-code-cell">{t.rejoin}</td>
                <td className="num">{t.devices}</td>
                <td className="num">{t.points}</td>
                <td><div className="row" style={{ justifyContent: 'flex-end' }}>
                  {editing?.id !== t.id && <button className="btn ghost small" aria-label={`Rename ${t.name}`} onClick={() => setEditing({ id: t.id, name: t.name })}>Rename</button>}
                  {m.phase === 'lobby' && !cohost && <button className="btn ghost small" aria-label={`Remove ${t.name}`} disabled={busy} onClick={() => setRemoving({ id: t.id, name: t.name })}>Remove</button>}
                </div></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
      {removing && (
        <Modal onClose={() => setRemoving(null)} role="alertdialog" labelledBy="removeConfirm">
          <h2 id="removeConfirm">Remove {removing.name}?</h2>
          <p className="dim">Their phones go back to the join screen and are told the team was removed. They can join again as a new team while the lobby is open.</p>
          <div className="row">
            <button className="btn alarm" disabled={busy} onClick={async () => { if (await act('remove', { teamId: removing.id })) setRemoving(null); }}>Remove team</button>
            <button className="btn ghost" data-autofocus onClick={() => setRemoving(null)}>Keep them</button>
          </div>
        </Modal>
      )}
    </section>
  );
}

function RiddleEditor({ m, act, busy }: { m: HostMission; act: ActFn; busy: boolean }) {
  const [draft, setDraft] = useState<Riddle[]>(() => structuredClone(m.riddles));
  const locked = m.stage?.kind === 'riddles';
  const [dirty, setDirty] = useState(false);
  const change = (fn: (d: Riddle[]) => Riddle[]) => { setDraft(fn); setDirty(true); };
  const edit = (i: number, k: keyof Riddle, v: string) => change((d) => d.map((r, n) => (n === i ? { ...r, [k]: v } : r)));
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  return (
    <section className="panel stack">
      <div className="spread"><h2>Riddles</h2><span className="tiny dim">Used the next time you start Riddle &amp; logic</span></div>
      {locked && <p className="callout small">A riddle game is running. Finish it before editing.</p>}
      <form className="stack" onSubmit={async (e) => { e.preventDefault(); if (await act('riddles', { riddles: draft })) setDirty(false); }}>
        {draft.map((r, i) => (
          <fieldset key={i} className="riddle-edit" disabled={locked || busy}>
            <legend>Riddle {i + 1}</legend>
            <label className="field"><span>Title</span><input required maxLength={200} value={r.title} onChange={(e) => edit(i, 'title', e.target.value)} /></label>
            <label className="field"><span>Question</span><textarea required rows={3} maxLength={1000} value={r.question} onChange={(e) => edit(i, 'question', e.target.value)} /></label>
            <div className="two">
              <label className="field"><span>Answer <span className="hint">Case, spaces and a leading “a” or “the” are ignored</span></span><input required maxLength={200} value={r.answer} onChange={(e) => edit(i, 'answer', e.target.value)} autoComplete="off" /></label>
              <label className="field"><span>Hint <span className="hint">Required. Costs the team 1 point</span></span><input required maxLength={200} value={r.hint} onChange={(e) => edit(i, 'hint', e.target.value)} /></label>
            </div>
            {draft.length > 1 && <button type="button" className="linkish small" onClick={() => change((d) => d.filter((_, n) => n !== i))}>Remove riddle {i + 1}</button>}
          </fieldset>
        ))}
        <div className="row">
          {draft.length < 8 && <button type="button" className="btn ghost" disabled={locked} onClick={() => change((d) => [...d, { title: '', question: '', answer: '', hint: '' }])}>Add a riddle</button>}
          <button className="btn" disabled={locked || busy}>Save riddles</button>
          {dirty && <span className="small dim" role="status">Unsaved changes</span>}
        </div>
      </form>
    </section>
  );
}

function Cards({ m, origin }: { m: HostMission; origin: string }) {
  // Every card gets its own QR style and card shape. Bluff cards get them too, so nothing on paper gives them away.
  const images = useMemo(() => origin
    ? m.cards.map((c, i) => qrDataUrl(qrSvg(`${origin}/play?pin=${m.pin}&clue=${c.token}`, QR_STYLES[i % QR_STYLES.length], CARD_ACCENTS[i % CARD_ACCENTS.length])))
    : [], [m.cards, m.pin, origin]);
  const real = m.cards.filter((c) => !c.bluff).length;
  const bluffs = m.cards.length - real;
  return (
    <section className="stack">
      <div className="panel spread no-print">
        <div>
          <h2>QR cards</h2>
          <p className="dim small">
            {bluffs
              ? `Print all ${m.cards.length} cards and hide them before you trigger BLACKOUT. ${real} cards each hold two digits of the number. The other ${bluffs} are bluffs: a team that scans one is locked out for 30 seconds. Only this screen shows which is which.`
              : `Print these ${real} cards and hide them before you trigger BLACKOUT.`}
            {' '}Teams scan them inside the game. If a camera fails, they type the code under the QR.
          </p>
          {bluffs > 0 && (
            <ul className="card-key">
              {m.cards.map((c) => <li key={c.token} className={c.bluff ? 'bluff' : ''}><b>{c.name}</b> {c.bluff ? 'bluff' : 'real'}</li>)}
            </ul>
          )}
        </div>
        <button className="btn" onClick={() => window.print()}>Print the cards</button>
      </div>
      <div className="qr-cards">
        {m.cards.map((c, i) => (
          <article key={c.token} className={`qr-card frame-${i % QR_STYLES.length}`}>
            <p className="qr-brand">BLACKOUT</p>
            <p className="qr-frag">{c.name}</p>
            {images[i] ? <img src={images[i]} alt={`QR card ${c.name}`} /> : <div className="qr-blank" />}
            <p className="qr-help">Scan inside the BLACKOUT game, or type this code:</p>
            <p className="qr-token">{c.token}</p>
            <p className="qr-event">{m.name}</p>
            {c.bluff && <span className="tag alarm no-print bluff-flag">Bluff</span>}
          </article>
        ))}
      </div>
    </section>
  );
}
