'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import BuiltBy from '@/components/BuiltBy.tsx';
import { useRouter } from 'next/navigation';
import { api, hostedEvents, useToasts, type HostedEvent } from '@/lib/client.ts';
import Toasts from '@/components/Toasts.tsx';
import '../desk.css';

export default function HostHome() {
  const router = useRouter();
  const { toasts, push, dismiss } = useToasts();
  const [events, setEvents] = useState<HostedEvent[]>([]);
  const [form, setForm] = useState({ name: 'BLACKOUT Event', phone: '', duration: '60' });
  const phoneOk = /^[6-9]\d{9}$/.test(form.phone);
  const [busy, setBusy] = useState(false);
  useEffect(() => setEvents(hostedEvents.all()), []);

  const create = async (practice: boolean) => {
    setBusy(true);
    try {
      const r = await api<{ id: string; pin: string; hostKey: string }>('/api/events', { body: { ...form, duration: Number(form.duration), practice } });
      hostedEvents.save({ id: r.id, pin: r.pin, name: (practice ? 'Practice: ' : '') + form.name, key: r.hostKey, createdAt: Date.now() });
      router.push('/host/' + r.id);
    } catch (e) { push((e as Error).message, 'error'); setBusy(false); }
  };

  return (
    <div className="desk-home">
      <header className="wrap topbar">
        <Link className="wordmark" href="/">BLACKOUT<span className="bulb" /></Link>
        <span className="dim small">Organiser</span>
      </header>
      <main className="wrap host-grid">
        <form className="panel stack" onSubmit={(e) => { e.preventDefault(); create(false); }}>
          <div>
            <h1 className="host-title">Host an event</h1>
            <p className="dim">You get a private desk to run the round, a PIN for players, and QR cards to print.</p>
          </div>
          <label className="field"><span>Event name</span>
            <input required maxLength={60} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </label>
          <div className="two">
            <label className="field"><span>Coordinator’s mobile <span className="hint">The number teams must call</span></span>
              <input type="tel" inputMode="numeric" pattern="[6-9][0-9]{9}" maxLength={10} placeholder="10-digit number" aria-describedby="phoneHelp" aria-invalid={!!form.phone && !phoneOk} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value.replace(/\D/g, '').slice(0, 10) })} />
              {/* Say why Create event is greyed out (BO-23). */}
              <span id="phoneHelp" className={`tiny ${form.phone && !phoneOk ? 'field-error' : 'dim'}`}>{form.phone && !phoneOk ? 'Enter a 10-digit Indian mobile number starting with 6, 7, 8 or 9.' : 'Needed for a real event, not for practice.'}</span>
            </label>
            <label className="field"><span>Round length <span className="hint">Minutes, games and hunt together</span></span>
              <input type="number" min={5} max={180} required value={form.duration} onChange={(e) => setForm({ ...form, duration: e.target.value })} />
            </label>
          </div>
          <p className="small dim">Only you see the coordinator’s number. Teams see it after they rebuild it from the three QR cards.</p>
          <div className="row">
            <button className="btn big" disabled={busy || !phoneOk}>Create event</button>
            <button type="button" className="btn ghost" disabled={busy} onClick={() => create(true)}>Create a practice event</button>
          </div>
          <p className="tiny dim">A practice event uses a dummy number and adds scan buttons, so you can rehearse the whole round without printing anything.</p>
        </form>

        <section className="stack">
          <h2 className="h-small">Your events on this device</h2>
          {events.length === 0 ? <p className="dim small">Events you create appear here. To open one on another device, use its desk link.</p> : (
            <ul className="event-list">
              {events.map((e) => (
                <li key={e.id}>
                  <Link href={'/host/' + e.id}><b>{e.name}</b><span className="dim small">PIN {e.pin}, created {new Date(e.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</span></Link>
                  <button className="linkish tiny" type="button" onClick={() => { hostedEvents.remove(e.id); setEvents(hostedEvents.all()); }}>Forget</button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
      <footer className="wrap host-foot"><BuiltBy /></footer>
      <Toasts toasts={toasts} dismiss={dismiss} />
    </div>
  );
}
