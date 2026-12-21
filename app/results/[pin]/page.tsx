'use client';
// Shareable results: final standings, what happened in every game, and the hunt.
import { use, useEffect, useState } from 'react';
import Link from 'next/link';
import BuiltBy from '@/components/BuiltBy.tsx';
import { api } from '@/lib/client.ts';
import type { resultsView } from '@/lib/rules/mission.ts';
import '../../game.css';
import '../results.css';

type Results = ReturnType<typeof resultsView>;

export default function ResultsPage({ params }: { params: Promise<{ pin: string }> }) {
  const { pin } = use(params);
  const [r, setR] = useState<Results | null>(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  useEffect(() => { api<Results>('/api/results/' + pin).then(setR).catch((e) => setError(e.message)); }, [pin]);

  if (error) return <main className="center-screen"><div className="join-card"><Link className="wordmark" href="/">BLACKOUT<span className="bulb" /></Link><h1 className="join-title">No results here</h1><p className="callout alarm">{error}</p></div></main>;
  if (!r) return <main className="center-screen"><p className="dim">Loading results…</p></main>;

  const share = async () => {
    const url = location.href;
    const text = r.winner ? `${r.winner} won BLACKOUT at ${r.event.name}!` : `BLACKOUT results from ${r.event.name}`;
    try {
      if (navigator.share) await navigator.share({ title: 'BLACKOUT results', text, url });
      else { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2500); }
    } catch { /* the person closed the share sheet */ }
  };
  const time = (at: number) => new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

  return (
    <div className="results">
      <header className="wrap results-top no-print">
        <Link className="wordmark" href="/">BLACKOUT<span className="bulb" /></Link>
        <span className="row"><button className="btn ghost small" onClick={() => window.print()}>Print</button><button className="btn small" onClick={share}>{copied ? 'Link copied' : 'Share results'}</button></span>
      </header>
      <main className="wrap results-main">
        <section className="results-hero">
          <p className="dim">{r.event.name}{r.event.practice ? ' (practice)' : ''}, {new Date(r.event.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}</p>
          {r.winner ? <>
            <p className="small dim">First correct call</p>
            <h1 className="results-winner">{r.winner}</h1>
          </> : <h1 className="results-winner muted-win">{r.phase === 'ended' ? 'No winning call' : 'Still in play'}</h1>}
          {r.phase !== 'ended' && <p className="callout small">This event hasn’t finished yet. Results update until it ends.</p>}
        </section>

        <div className="results-grid">
          <section>
            <h2>Standings</h2>
            <ol className="board">{r.leaderboard.map((row) => {
              const t = r.teams.find((x) => x.name === row.name);
              return (
                <li key={row.id} className={row.name === r.winner ? 'me' : ''}>
                  <span className="rank">{row.rank}</span>
                  <span className="who">{row.name}<span className="tiny dim block">{t ? `${t.fragments}/${r.totalFragments ?? 3} fragments${t.ready ? ', had the number' : ''}` : ''}</span></span>
                  <span className="pts">{row.points}<small>pts</small></span>
                </li>
              );
            })}</ol>
          </section>
          <section>
            <h2>The games</h2>
            {r.games.length === 0 ? <p className="dim">No games were played.</p> : (
              <ol className="game-recap">{r.games.map((g) => (
                <li key={g.number}>
                  <h3>{g.number}. {g.name}{g.live && <span className="tag signal small"> live</span>}</h3>
                  <ul>{g.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
                </li>
              ))}</ol>
            )}
          </section>
        </div>

        {r.hunt.length > 0 && (
          <section className="hunt-timeline">
            <h2>The hunt</h2>
            <ol>{r.hunt.map((h, i) => <li key={i}><time className="num">{time(h.at)}</time><span>{h.text}</span></li>)}</ol>
          </section>
        )}
      </main>
      <footer className="wrap foot small dim no-print"><span>BLACKOUT Event. Anyone with this link can see these results for 7 days.</span><span className="row"><Link href="/host">Host your own event</Link><BuiltBy /></span></footer>
    </div>
  );
}
