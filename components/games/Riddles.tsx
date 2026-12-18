'use client';
import { useEffect, useState } from 'react';

type Riddle = { title: string; question: string; solved: boolean; solvedBy: number };

export default function Riddles({ stageId, riddles, act, disabled }: { stageId: string; riddles: Riddle[]; act: (action: string, body?: object) => Promise<string | false>; disabled: boolean }) {
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [hints, setHints] = useState<Record<number, string>>({});
  const hintKey = 'blackout:hints:' + stageId;
  useEffect(() => { try { setHints(JSON.parse(sessionStorage.getItem(hintKey) || '{}')); } catch { /* ignore */ } }, [hintKey]);
  const [busy, setBusy] = useState<number | null>(null);
  const solved = riddles.filter((r) => r.solved).length;

  const submit = async (i: number, action: 'answer' | 'hint') => {
    setBusy(i);
    const res = await act(action, { index: i, answer: answers[i] ?? '' });
    if (res !== false && action === 'answer') setAnswers((a) => ({ ...a, [i]: '' }));
    if (res !== false && action === 'hint') {
      const next = { ...hints, [i]: res.replace(/^Hint:\s*/, '').replace(/\s*\(−\d+ pt\)$/, '') };
      setHints(next);
      try { sessionStorage.setItem(hintKey, JSON.stringify(next)); } catch { /* ignore */ }
    }
    setBusy(null);
  };

  return (
    <section className="game riddles" aria-labelledby="riddleTitle">
      <header className="game-head">
        <div>
          <h2 id="riddleTitle">Riddle &amp; logic</h2>
          <p className="dim">Every team gets the same riddles. 2 points per solve, +1 if you’re first. A hint costs 1 point.</p>
        </div>
        <span className="tag sodium">{solved} of {riddles.length} solved</span>
      </header>
      <div className="riddle-list">
        {riddles.map((r, i) => (
          <article key={i} className={`riddle ${r.solved ? 'done' : ''}`}>
            <div className="spread">
              <h3>{r.title}</h3>
              <span className="tiny dim">{r.solvedBy === 0 ? 'Nobody has solved it yet' : `Solved by ${r.solvedBy} team${r.solvedBy > 1 ? 's' : ''}`}</span>
            </div>
            <p className="question">{r.question}</p>
            {hints[i] && !r.solved && <p className="callout small">Hint: {hints[i]}</p>}
            {r.solved ? (
              <p className="solved-note">Solved</p>
            ) : (
              <form className="answer-row" onSubmit={(e) => { e.preventDefault(); submit(i, 'answer'); }}>
                <label className="sr-only" htmlFor={'ans' + i}>Answer to {r.title}</label>
                <input id={'ans' + i} className="input" autoComplete="off" placeholder="Your answer" required value={answers[i] ?? ''}
                  onChange={(e) => setAnswers((a) => ({ ...a, [i]: e.target.value }))} disabled={disabled} />
                <button className="btn" disabled={disabled || busy === i}>Check</button>
                {!hints[i] && <button type="button" className="linkish small" disabled={disabled || busy === i} onClick={() => submit(i, 'hint')}>Hint (−1 pt)</button>}
              </form>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}
