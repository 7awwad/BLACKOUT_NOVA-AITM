'use client';
// The QR hunt: collect the fragments (five 2-digit cards, or three on older events), dodge the bluff cards,
// put the digits in order, then call.
import { useCallback, useState } from 'react';
import QrScanner from './QrScanner.tsx';

type Clue = { index: number; name: string; hint: string; digits: string; revealed: boolean };
type Rival = { id: string; name: string; jammed: boolean; ready: boolean };
type Props = {
  team: { abilities: { jam: number; shield: number; reveal: number }; shield: boolean; jammedFor: number; readyAt: number | null; clues: Clue[]; lockKind?: 'jam' | 'bluff' };
  /** Digits per fragment in number order, e.g. [2,2,2,2,2]. */
  layout?: number[];
  phone: string | null;
  caller?: string | null; // which coordinator to ask for, when the event has several
  rivals: Rival[];
  practice: boolean;
  practiceTokens: string[] | null;
  jamLeft: number;
  closed: boolean;
  act: (action: string, body?: object) => Promise<string | false>;
};

export default function Hunt({ team, phone, caller, layout: lens = [3, 3, 4], rivals, practice, practiceTokens, jamLeft, closed, act }: Props) {
  const [scanning, setScanning] = useState(false);
  const total = lens.length;
  const [parts, setParts] = useState<string[]>(() => lens.map(() => ''));
  const spread = (from: number, digits: string, el: HTMLInputElement) => {
    const next = [...parts];
    let rest = digits;
    for (let n = from; n < total && rest; n++) { next[n] = rest.slice(0, lens[n]); rest = rest.slice(lens[n]); }
    setParts(next);
    const boxes = el.parentElement?.querySelectorAll('input');
    const last = Math.min(total - 1, from + next.slice(from).filter(Boolean).length - 1);
    (boxes?.[last] as HTMLInputElement | undefined)?.focus();
  };
  const [jamTarget, setJamTarget] = useState('');
  const jammed = jamLeft > 0;
  const have = team.clues.length;
  const blocked = closed || jammed;

  const onToken = useCallback(async (token: string) => { setScanning(false); await act('scan', { token }); }, [act]);
  const number = parts.join('');

  return (
    <section className="game hunt" aria-labelledby="huntTitle">
      <header className="game-head">
        <div>
          <h2 id="huntTitle">{team.readyAt ? 'You have the number' : `Find the ${total === 5 ? 'five' : 'three'} cards`}</h2>
          <p className="dim">{team.readyAt ? 'Call it now and say your team name. The first correct call wins.' : (total === 5 ? 'Five QR cards each hold two digits of the coordinator’s number. Watch out: some cards are bluffs that lock your scanner for 30 seconds. ' : 'Each QR card holds part of the coordinator’s number. ') + `Scan all ${total === 5 ? 'five' : 'three'}, then put the digits in order.`}</p>
        </div>
        <span className="fragments-count"><b>{have}</b>/{total}</span>
      </header>

      {jammed && (
        <div className="jam" role="alert">
          <div className="static" aria-hidden="true" />
          <p className="display">{team.lockKind === 'bluff' ? 'BLUFFED' : 'JAMMED'}</p>
          <p>{team.lockKind === 'bluff' ? 'That card was a bluff. Your scanner and decoder are locked.' : 'Another team jammed your scanner and decoder.'} Back in <b className="num">{jamLeft}s</b>.</p>
        </div>
      )}

      <ol className="fragments">
        {lens.map((_, slot) => {
          // Shown in the order they were found, so the screen doesn't give the number's order away.
          const c = team.clues[slot];
          return (
            <li key={slot} className={c ? 'got' : ''}>
              <span className="frag-name">{c ? c.name : 'Not found'}</span>
              <span className="digits num" aria-label={c ? `${c.name}: ${c.digits.split('').join(' ')}` : 'Not found yet'}>
                {(c ? c.digits : '?'.repeat(lens[slot])).split('').map((d, n) => <i key={n} style={{ animationDelay: `${n * 70}ms` }}>{d}</i>)}
              </span>
              <span className="tiny dim">{c ? (c.revealed ? 'Revealed with your ability. ' : '') + c.hint : 'Scan a card to recover a fragment.'}</span>
            </li>
          );
        })}
      </ol>

      {!team.readyAt && (
        <div className="row">
          <button className="btn big" type="button" disabled={blocked || have === total} onClick={() => setScanning(true)}>Scan a QR card</button>
          {practice && practiceTokens && (
            <span className="row small">Practice:{practiceTokens.map((t, i) => <button key={t} type="button" className="btn ghost small" disabled={blocked} onClick={() => onToken(t)}>Scan card {i + 1}</button>)}</span>
          )}
        </div>
      )}

      {team.readyAt ? (
        <div className="callbox">
          {caller && <span className="small">Your team calls <b>{caller}</b></span>}
          <span className="display num big-number">{phone?.replace(/(\d{3})(\d{3})(\d{4})/, '$1 $2 $3')}</span>
          {practice ? <span className="tag sodium">Practice event: no real call. The organiser confirms the winner.</span>
            : <a className={`btn big signal ${closed ? 'disabled' : ''}`} href={closed ? undefined : `tel:+91${phone}`}>{caller ? `Call ${caller}` : 'Call the coordinator'}</a>}
          <p className="small dim">Waiting for the organiser to confirm the first correct call.</p>
        </div>
      ) : (
        <form className="decoder" onSubmit={(e) => { e.preventDefault(); act('decode', { number }); }}>
          <span className="field"><span>Put the fragments in order</span></span>
          <div className="decoder-boxes" style={{ gridTemplateColumns: lens.map((l) => `${l}fr`).join(' ') }}>
            {lens.map((len, i) => (
              <input key={i} className="input num" inputMode="numeric" maxLength={len} placeholder={'•'.repeat(len)} aria-label={`Digits ${i + 1} of ${total}, ${len} digits`}
                value={parts[i] ?? ''} disabled={blocked || have < total}
                onPaste={(e) => {
                  // A whole number pasted into any box fills the boxes from there on (BO-13).
                  const digits = e.clipboardData.getData('text').replace(/\D/g, '');
                  if (digits.length <= len) return;
                  e.preventDefault();
                  spread(i, digits, e.currentTarget);
                }}
                onChange={(e) => {
                  const v = e.target.value.replace(/\D/g, '');
                  if (v.length > len) { spread(i, v, e.target); return; }
                  setParts((p) => p.map((x, n) => (n === i ? v : x)));
                  if (v.length === len) (e.target.nextElementSibling as HTMLInputElement | null)?.focus();
                }} />
            ))}
          </div>
          <button className="btn wide" disabled={blocked || have < total || number.length !== 10}>{have < total ? `Find ${total - have} more fragment${total - have > 1 ? 's' : ''} first` : 'Verify the number'}</button>
        </form>
      )}

      {(team.abilities.jam + team.abilities.reveal + team.abilities.shield > 0 || team.shield) && (
        <div className="abilities-bar">
          <h3>Your abilities</h3>
          <div className="ability-grid">
            {team.abilities.reveal > 0 && (
              <div className="ability">
                <b>Reveal ×{team.abilities.reveal}</b>
                <p className="tiny dim">Get the digits of a fragment you haven’t found.</p>
                <button className="btn small" type="button" disabled={closed || have === total} onClick={() => act('ability', { kind: 'reveal' })}>Use Reveal</button>
              </div>
            )}
            {team.abilities.jam > 0 && (
              <div className="ability">
                <b>Jam ×{team.abilities.jam}</b>
                <p className="tiny dim">Freeze a team for 45 seconds.</p>
                <div className="row">
                  <select className="input" value={jamTarget} onChange={(e) => setJamTarget(e.target.value)} aria-label="Team to jam" disabled={closed}>
                    <option value="">Choose a team</option>
                    {rivals.map((r) => <option key={r.id} value={r.id} disabled={r.jammed || r.ready}>{r.name}{r.jammed ? ' (jammed)' : r.ready ? ' (has the number)' : ''}</option>)}
                  </select>
                  <button className="btn alarm small" type="button" disabled={closed || !jamTarget} onClick={async () => { if (await act('ability', { kind: 'jam', target: jamTarget }) !== false) setJamTarget(''); }}>Jam</button>
                </div>
              </div>
            )}
            {(team.abilities.shield > 0 || team.shield) && (
              <div className="ability">
                <b>Shield {team.shield ? '(up)' : `×${team.abilities.shield}`}</b>
                <p className="tiny dim">{team.shield ? 'Your shield will block the next Jam.' : 'Block the next Jam aimed at you.'}</p>
                {!team.shield && <button className="btn signal small" type="button" disabled={closed} onClick={() => act('ability', { kind: 'shield' })}>Raise shield</button>}
              </div>
            )}
          </div>
        </div>
      )}

      {scanning && <QrScanner onToken={onToken} onClose={() => setScanning(false)} />}
    </section>
  );
}
