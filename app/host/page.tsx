'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import BuiltBy from '@/components/BuiltBy.tsx';
import { useRouter } from 'next/navigation';
import { api, hostedEvents, useToasts, type HostedEvent } from '@/lib/client.ts';
import Toasts from '@/components/Toasts.tsx';
import '../desk.css';

const LENGTHS = [30, 45, 60, 90];
const MAX = 5;
const PRACTICE = 'Practice: ';

export default function HostHome() {
  const router = useRouter();
  const { toasts, push, dismiss } = useToasts();
  const [events, setEvents] = useState<HostedEvent[]>([]);
  const [form, setForm] = useState({ name: 'BLACKOUT Event', duration: '60' });
  const [count, setCount] = useState(3);
  const [coords, setCoords] = useState(() => Array.from({ length: MAX }, () => ({ name: '', phone: '' })));
  const active = coords.slice(0, count);
  const valid = (p: string) => /^[6-9]\d{9}$/.test(p);
  const dupes = active.map((c, i) => !!c.phone && active.findIndex((x) => x.phone === c.phone) !== i);
  const phoneOk = active.every((c, i) => valid(c.phone) && !dupes[i]);
  const firstBad = active.findIndex((c, i) => (!!c.phone && !valid(c.phone)) || dupes[i]);
  const setCoord = (i: number, patch: Partial<{ name: string; phone: string }>) => setCoords(coords.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  const [busy, setBusy] = useState(false);
  useEffect(() => setEvents(hostedEvents.all()), []);

  const create = async (practice: boolean) => {
    setBusy(true);
    try {
      const r = await api<{ id: string; pin: string; hostKey: string }>('/api/events', { body: { ...form, coordinators: active, duration: Number(form.duration), practice } });
      hostedEvents.save({ id: r.id, pin: r.pin, name: (practice ? PRACTICE : '') + form.name, key: r.hostKey, createdAt: Date.now() });
      router.push('/host/' + r.id);
    } catch (e) { push((e as Error).message, 'error'); setBusy(false); }
  };

  const minutes = Math.min(180, Math.max(0, Number(form.duration) || 0));
  const clock = `${minutes}:00`;
  const shownName = form.name.trim() || 'Your event';

  return (
    <div className="desk-home">
      <header className="wrap topbar">
        <Link className="wordmark" href="/">BLACKOUT<span className="bulb" /></Link>
        <span className="dim small">Organiser</span>
      </header>

      <div className="wrap host-head">
        <h1 className="host-title">Host an event</h1>
        <p className="dim">Set it up in a minute. You get a private desk to run the round, a PIN for the teams and seven QR cards to print: five real, two bluffs.</p>
      </div>

      <main className="wrap host-grid">
        <form className="panel host-form" onSubmit={(e) => { e.preventDefault(); create(false); }}>
          <label className="field"><span>Event name</span>
            <input required maxLength={60} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </label>

          <fieldset className="field length-field">
            <legend>Round length <span className="hint">Games and the hunt together</span></legend>
            <div className="length-row">
              <div className="seg" role="radiogroup" aria-label="Round length in minutes">
                {LENGTHS.map((m) => (
                  <label key={m} className={String(m) === form.duration ? 'on' : ''}>
                    <input type="radio" name="len" value={m} checked={String(m) === form.duration} onChange={() => setForm({ ...form, duration: String(m) })} />
                    {m} min
                  </label>
                ))}
              </div>
              <label className="custom-len">
                <span className="sr-only">Custom length in minutes</span>
                <input type="number" min={5} max={180} required value={form.duration} onChange={(e) => setForm({ ...form, duration: e.target.value })} />
                <span className="dim small" aria-hidden="true">min</span>
              </label>
            </div>
          </fieldset>

          <fieldset className="field length-field">
            <legend>Coordinators <span className="hint">The people teams call at the end</span></legend>
            <div className="seg" role="radiogroup" aria-label="Number of coordinators">
              {Array.from({ length: MAX }, (_, i) => i + 1).map((n) => (
                <label key={n} className={n === count ? 'on' : ''}>
                  <input type="radio" name="coords" value={n} checked={n === count} onChange={() => setCount(n)} />
                  {n}
                </label>
              ))}
            </div>
            <div className="coord-rows">
              {active.map((c, i) => {
                const bad = (!!c.phone && !valid(c.phone)) || dupes[i];
                return (
                  <div className="coord-row" key={i}>
                    <span className="coord-num" aria-hidden="true">{i + 1}</span>
                    <input className="input" maxLength={24} placeholder={`Name (optional)`} aria-label={`Coordinator ${i + 1} name, optional`} value={c.name} onChange={(e) => setCoord(i, { name: e.target.value })} />
                    <input className="input" type="tel" inputMode="numeric" pattern="[6-9][0-9]{9}" maxLength={10} placeholder="10-digit mobile" aria-label={`Coordinator ${i + 1} mobile`} aria-describedby="phoneHelp" aria-invalid={bad} value={c.phone} onChange={(e) => setCoord(i, { phone: e.target.value.replace(/\D/g, '').slice(0, 10) })} />
                  </div>
                );
              })}
            </div>
            {/* Say why Create event is greyed out (BO-23). */}
            <span id="phoneHelp" className={`tiny ${firstBad >= 0 ? 'field-error' : 'dim'}`}>{firstBad >= 0
              ? (dupes[firstBad] ? `Coordinator ${firstBad + 1} has the same number as another coordinator.` : `Coordinator ${firstBad + 1}: enter a 10-digit Indian mobile number starting with 6, 7, 8 or 9.`)
              : count > 1 ? 'Teams are split evenly between the coordinators. Each team rebuilds and calls only its own coordinator’s number, so no phone line gets jammed.' : 'Only you see it. Teams find it by rebuilding it from the five QR cards.'}</span>
          </fieldset>

          <div className="create-row">
            <button className="btn big" disabled={busy || !phoneOk}>Create event</button>
            {!phoneOk && <span className="tiny dim">{count > 1 ? 'Add every coordinator’s number to create a real event.' : 'Add the coordinator’s number to create a real event.'}</span>}
          </div>

          <div className="rehearse">
            <div>
              <h2 className="h-small">Not ready yet?</h2>
              <p className="tiny dim">A practice event uses a dummy number and adds scan buttons, so you can rehearse the whole round without printing anything.</p>
            </div>
            <button type="button" className="btn ghost" disabled={busy} onClick={() => create(true)}>Create a practice event</button>
          </div>
        </form>

        <aside className="host-side">
          <figure className="screen-preview" aria-label="Preview of the big screen">
            <div className="sp-top">
              <span className="sp-mark">BLACKOUT<span className="bulb" /></span>
              <span className="sp-clock num">{clock}</span>
            </div>
            <p className="sp-name">{shownName}</p>
            <div className="sp-pin" aria-hidden="true">
              {Array.from({ length: 6 }, (_, i) => <span key={i} />)}
            </div>
            <figcaption className="tiny dim">The big screen shows the PIN once you create the event. Teams join on their phones{count > 1 ? `, and each one is given one of your ${count} coordinators to call` : ''}.</figcaption>
            <div className="sp-cards" aria-hidden="true">
              {['ORBIT', 'PULSE', 'FLARE', 'DRIFT', 'EMBER', 'SPARK', 'RIFT'].map((c, i) => <span key={c} className={`f${i}`}><i />{c}</span>)}
            </div>
          </figure>

          <section className="stack">
            <h2 className="h-small">Your events on this device</h2>
            {events.length === 0 ? <p className="dim small">Events you create appear here. To open one on another device, use its desk link.</p> : (
              <ul className="event-list">
                {events.map((e) => {
                  const practice = e.name.startsWith(PRACTICE);
                  return (
                    <li key={e.id}>
                      <Link href={'/host/' + e.id}>
                        <b>{practice ? e.name.slice(PRACTICE.length) : e.name}{practice && <span className="tag">Practice</span>}</b>
                        <span className="dim small">PIN <span className="num">{e.pin}</span>, created {new Date(e.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</span>
                      </Link>
                      <button className="linkish tiny" type="button" aria-label={`Forget ${e.name}`} onClick={() => { hostedEvents.remove(e.id); setEvents(hostedEvents.all()); }}>Forget</button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </aside>
      </main>
      <footer className="wrap host-foot"><BuiltBy /></footer>
      <Toasts toasts={toasts} dismiss={dismiss} />
    </div>
  );
}
