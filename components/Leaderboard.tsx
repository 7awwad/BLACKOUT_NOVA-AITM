'use client';
// Leaderboard whose rows glide to their new position when ranks change.
import { useLayoutEffect, useRef } from 'react';

export type Row = { id: string; name: string; points: number; rank: number };

export default function Leaderboard({ rows, me, limit, extra }: { rows: Row[]; me?: string; limit?: number; extra?: (r: Row) => React.ReactNode }) {
  const list = useRef<HTMLOListElement>(null);
  const last = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const el = list.current; if (!el) return;
    const next = new Map<string, number>();
    el.querySelectorAll<HTMLLIElement>('li[data-id]').forEach((li) => {
      const id = li.dataset.id!; const top = li.offsetTop; next.set(id, top);
      const before = last.current.get(id);
      if (before !== undefined && before !== top) {
        li.style.transition = 'none';
        li.style.transform = `translateY(${before - top}px)`;
        requestAnimationFrame(() => { li.style.transition = ''; li.style.transform = ''; });
      }
    });
    last.current = next;
  });
  const shown = limit ? rows.slice(0, limit) : rows;
  if (!rows.length) return <p className="dim small">No teams yet.</p>;
  return (
    <ol className="board" ref={list}>
      {shown.map((r) => (
        <li key={r.id} data-id={r.id} className={r.id === me ? 'me' : ''}>
          <span className="rank">{r.rank}</span>
          <span className="who">{r.name}{r.id === me && <span className="dim small"> (you)</span>}</span>
          <span className="row" style={{ gap: 10 }}>{extra?.(r)}<span className="pts">{r.points}<small>pts</small></span></span>
        </li>
      ))}
    </ol>
  );
}
