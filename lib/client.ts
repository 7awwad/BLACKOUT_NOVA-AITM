'use client';
// Browser helpers: API calls, saved sessions and polling.
import { useCallback, useEffect, useRef, useState } from 'react';

export class ClientError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; headers?: Record<string, string> } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: opts.method ?? (opts.body ? 'POST' : 'GET'),
      headers: { ...(opts.body ? { 'Content-Type': 'application/json' } : {}), ...opts.headers },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      cache: 'no-store',
    });
  } catch {
    throw new ClientError(0, 'No connection. Check your internet and try again.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ClientError(res.status, data.error || 'Something went wrong. Try again.');
  return data as T;
}

// ---------- saved sessions ----------
export type PlayerSession = { pin: string; missionId: string; token: string; team: string };
const PLAYER_KEY = 'blackout:player';
const HOST_KEY = 'blackout:hosted';

function read<T>(key: string, fallback: T): T {
  try { const v = localStorage.getItem(key); return v ? (JSON.parse(v) as T) : fallback; } catch { return fallback; }
}
function write(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage blocked: session lasts for this tab only */ }
}

export const playerSession = {
  get: () => read<PlayerSession | null>(PLAYER_KEY, null),
  set: (s: PlayerSession) => write(PLAYER_KEY, s),
  clear: () => { try { localStorage.removeItem(PLAYER_KEY); } catch { /* ignore */ } },
};

export type HostedEvent = { id: string; pin: string; name: string; key: string; createdAt: number };
export const hostedEvents = {
  all: () => read<HostedEvent[]>(HOST_KEY, []),
  get: (id: string) => read<HostedEvent[]>(HOST_KEY, []).find((e) => e.id === id) ?? null,
  save: (e: HostedEvent) => write(HOST_KEY, [e, ...read<HostedEvent[]>(HOST_KEY, []).filter((x) => x.id !== e.id)].slice(0, 20)),
  remove: (id: string) => write(HOST_KEY, read<HostedEvent[]>(HOST_KEY, []).filter((x) => x.id !== id)),
};

// ---------- polling ----------
// Polls quickly while the tab is visible and slows down in the background.
export function usePoll(fn: () => Promise<void>, ms: number, enabled = true) {
  const saved = useRef(fn);
  saved.current = fn;
  useEffect(() => {
    if (!enabled) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      if (stop) return;
      try { await saved.current(); } catch { /* the caller shows connection state */ }
      if (!stop) timer = setTimeout(tick, document.hidden ? ms * 4 : ms);
    };
    const wake = () => { if (!document.hidden) { clearTimeout(timer); tick(); } };
    timer = setTimeout(tick, ms);
    document.addEventListener('visibilitychange', wake);
    return () => { stop = true; clearTimeout(timer); document.removeEventListener('visibilitychange', wake); };
  }, [ms, enabled]);
}

// A local clock that follows the server's countdown between polls.
export function useCountdown(left: number | undefined, serverNow: number | undefined, running: boolean) {
  const [now, setNow] = useState(Date.now());
  const [anchor, setAnchor] = useState({ left: left ?? 0, at: Date.now() });
  useEffect(() => { if (left !== undefined) setAnchor({ left, at: Date.now() }); }, [left, serverNow]);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 250); return () => clearInterval(t); }, []);
  if (!running) return anchor.left;
  return Math.max(0, anchor.left - Math.floor((now - anchor.at) / 1000));
}

export function formatClock(seconds: number) {
  const s = Math.max(0, seconds);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : String(m).padStart(2, '0')) + ':' + String(sec).padStart(2, '0');
}

// ---------- toasts ----------
export type Toast = { id: number; text: string; kind: 'ok' | 'error' | 'info' };
export function useToasts() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((text: string, kind: Toast['kind'] = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-2), { id, text, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 6000 : 3800);
  }, []);
  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  return { toasts, push, dismiss };
}

export function prefersReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
