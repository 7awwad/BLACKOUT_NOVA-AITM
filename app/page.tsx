import Link from 'next/link';
import BuiltBy from '@/components/BuiltBy.tsx';
import City from '@/components/City.tsx';
import JoinBox from '@/components/JoinBox.tsx';
import './landing.css';

export default function Home() {
  return (
    <>
      <header className="wrap topnav">
        <Link className="wordmark" href="/">BLACKOUT<span className="bulb" /></Link>
        <nav className="row small">
          <a href="#how">How it works</a>
          <Link className="btn ghost small" href="/host">Host an event</Link>
        </nav>
      </header>

      <main>
        <section className="wrap hero">
          <div className="hero-copy">
            <h1>Lights out.<br />First call wins.</h1>
            <p className="lede">A live team game for your college event. Teams battle through mini games, then the power cuts. Hunt five QR cards across campus, dodge the bluffs, rebuild a phone number, and be the first to call it.</p>
            <JoinBox />
          </div>
          <City />
        </section>

        <section className="wrap how" id="how" aria-labelledby="howTitle">
          <h2 id="howTitle">How a round goes</h2>
          <ol className="steps">
            <li>
              <h3>Join with the PIN</h3>
              <p>The organiser puts a 6-digit PIN on screen. Each team types it on one phone, picks a name, and they’re in.</p>
            </li>
            <li>
              <h3>Win mini games</h3>
              <p>The organiser runs Riddle &amp; logic, Sea Battle, Rocket Shootout or the Reaction round, and chooses who plays whom. Every win climbs the leaderboard.</p>
            </li>
            <li>
              <h3>BLACKOUT</h3>
              <p>Without warning, the organiser cuts the power. Games stop on every screen, and the top teams receive abilities.</p>
            </li>
            <li>
              <h3>Hunt and call</h3>
              <p>Five hidden QR cards hold two digits each, and two bluff cards lock your scanner for 30 seconds. Put the digits in order and call the coordinator. The first correct call wins.</p>
            </li>
          </ol>
        </section>

        <section className="wrap games" aria-labelledby="gamesTitle">
          <h2 id="gamesTitle">Four mini games</h2>
          <div className="game-grid">
            <article>
              <svg viewBox="0 0 120 80" aria-hidden="true" className="game-art">
                <rect width="120" height="80" rx="6" fill="#1a2633" />
                {[0, 1, 2].map((i) => <rect key={i} x={14} y={14 + i * 20} width={92} height={12} rx={2} fill={i === 1 ? '#f4a62a' : '#2a3a4c'} />)}
                <text x="60" y="47" textAnchor="middle" fontSize="9" fontWeight="700" fill="#1d1405" fontFamily="sans-serif">63</text>
              </svg>
              <h3>Riddle &amp; logic</h3>
              <p className="dim">All teams race the same riddles. Two points a solve, a bonus for solving first, and a hint costs one.</p>
            </article>
            <article>
              <svg viewBox="0 0 120 80" aria-hidden="true" className="game-art">
                <rect width="120" height="80" rx="6" fill="#16303a" />
                {Array.from({ length: 6 }, (_, r) => Array.from({ length: 9 }, (_, c) => <rect key={r + '-' + c} x={9 + c * 11.5} y={8 + r * 11.5} width={10} height={10} rx={1} fill={r === 2 && c > 2 && c < 7 ? '#5f6d7b' : '#1c4250'} />))}
                <circle cx={60.5} cy={36.5} r={6} fill="none" stroke="#ef4b3f" strokeWidth="2" />
                <circle cx={83.5} cy={59.5} r={2} fill="#93a0ad" />
              </svg>
              <h3>Sea Battle</h3>
              <p className="dim">Two teams, two hidden fleets, one shot each turn. Sink all five ships to win three points.</p>
            </article>
            <article>
              <svg viewBox="0 0 120 80" aria-hidden="true" className="game-art">
                <rect width="120" height="80" rx="6" fill="#163a2c" />
                <rect x="112" y="26" width="8" height="28" fill="#0d141c" />
                <line x1="60" y1="0" x2="60" y2="80" stroke="#2f6b52" />
                <rect x="38" y="35" width="16" height="10" rx="3" fill="#f4a62a" />
                <circle cx="64" cy="40" r="4" fill="#ece6d6" />
                <path d="M68 40 L106 33" stroke="#ece6d6" strokeDasharray="3 3" />
                <rect x="103" y="30" width="5" height="16" rx="2" fill="#57c7b0" />
              </svg>
              <h3>Rocket Shootout</h3>
              <p className="dim">Car-football penalties. Aim and boost your shot, or read the striker and dive. Best of five kicks.</p>
            </article>
            <article>
              <svg viewBox="0 0 120 80" aria-hidden="true" className="game-art">
                <rect width="120" height="80" rx="6" fill="#152230" />
                <circle cx="60" cy="40" r="24" fill="#0d141c" stroke="#24364a" strokeWidth="3" />
                <circle cx="60" cy="40" r="17" fill="#4ade80" />
                <circle cx="22" cy="40" r="5" fill="#ef4b3f" opacity="0.5" />
                <circle cx="98" cy="40" r="5" fill="#2a3a4c" />
              </svg>
              <h3>Reaction round</h3>
              <p className="dim">Every team at once. Tap when the light turns green, not on the red flash. The fastest three score each round.</p>
            </article>
          </div>
        </section>

        <section className="wrap abilities" aria-labelledby="abTitle">
          <div>
            <h2 id="abTitle">The leaderboard pays out at BLACKOUT</h2>
            <p className="dim">When the power cuts, the top three teams get abilities to use during the hunt. They work on every phone the team has signed in.</p>
          </div>
          <table className="award-table">
            <thead><tr><th scope="col">Place</th><th scope="col">Abilities</th></tr></thead>
            <tbody>
              <tr><td>1st</td><td><b>Reveal</b> one missing fragment without its card, and one <b>Jam</b></td></tr>
              <tr><td>2nd</td><td>One <b>Jam</b> and one <b>Shield</b></td></tr>
              <tr><td>3rd</td><td>One <b>Shield</b></td></tr>
            </tbody>
          </table>
          <dl className="ability-defs">
            <div><dt>Jam</dt><dd>Freezes another team’s scanner and decoder for 45 seconds.</dd></div>
            <div><dt>Shield</dt><dd>Blocks the next Jam aimed at your team.</dd></div>
            <div><dt>Reveal</dt><dd>Hands you the digits of one fragment you haven’t found.</dd></div>
          </dl>
        </section>
      </main>

      <footer className="wrap foot small dim">
        <span className="row"><span>BLACKOUT Event</span><BuiltBy /></span>
        <span className="row"><Link href="/host">Host an event</Link><a href="https://github.com/7awwad/BLACKOUT_NOVA-AITM">Source code</a></span>
      </footer>
    </>
  );
}
