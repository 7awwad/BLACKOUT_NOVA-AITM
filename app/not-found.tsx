// A branded "page not found" in place of the framework default (BO-27).
import Link from 'next/link';
import './game.css';

export default function NotFound() {
  return (
    <main className="center-screen">
      <div className="join-card">
        <Link className="wordmark" href="/">BLACKOUT<span className="bulb" /></Link>
        <h1 className="join-title">This page is in the dark</h1>
        <p className="dim">The link may be mistyped, or the event may have ended and expired. Events and results are kept for 7 days.</p>
        <div className="row">
          <Link className="btn" href="/play">Join a game</Link>
          <Link className="btn ghost" href="/">Back to the start</Link>
        </div>
      </div>
    </main>
  );
}
