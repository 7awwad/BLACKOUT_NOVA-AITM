'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { playerSession, type PlayerSession } from '@/lib/client.ts';

export default function JoinBox() {
  const router = useRouter();
  const [pin, setPin] = useState('');
  const [saved, setSaved] = useState<PlayerSession | null>(null);
  useEffect(() => setSaved(playerSession.get()), []);
  return (
    <div className="joinbox">
      <form onSubmit={(e) => { e.preventDefault(); if (pin.length === 6) router.push('/play?pin=' + pin); }}>
        <label className="field">
          <span>Event PIN</span>
          <input className="input pin-input" inputMode="numeric" autoComplete="off" maxLength={6} placeholder="000000"
            value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))} aria-describedby="pinHelp" />
        </label>
        <button className="btn big" type="submit" disabled={pin.length !== 6}>Join the game</button>
      </form>
      <p id="pinHelp" className="small dim">Your organiser shows the PIN on screen.</p>
      {saved && <p className="small">Already playing? <a href={'/play?pin=' + saved.pin}>Return to {saved.team}</a></p>}
    </div>
  );
}
