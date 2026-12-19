// Helpers shared by the route handlers: JSON responses, secrets and the
// load → change → compare-and-set loop that keeps concurrent moves safe.
import { advance } from '../rules/mission.ts';
import type { Mission } from '../rules/types.ts';
import { getStore, type Store } from './store.ts';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

export function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
}

export async function handle(fn: () => Promise<Response>) {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof ApiError) return json({ error: e.message }, e.status);
    console.error('BLACKOUT API error', e);
    return json({ error: 'Mission control didn’t respond. Try again in a moment.' }, 500);
  }
}

export function store(): Store {
  const s = getStore();
  if (!s) throw new ApiError(503, 'The game database isn’t connected. The organiser needs to add Upstash Redis in Vercel.');
  return s;
}

export async function body(req: Request): Promise<Record<string, unknown>> {
  const origin = req.headers.get('origin');
  if (origin && origin !== new URL(req.url).origin) throw new ApiError(403, 'Requests must come from the BLACKOUT site.');
  const text = await req.text();
  if (text.length > 20000) throw new ApiError(413, 'That request is too large.');
  try { return text ? JSON.parse(text) : {}; } catch { throw new ApiError(400, 'The request body isn’t valid JSON.'); }
}

export function randomSecret(bytes = 24) {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(bytes))).toString('base64url');
}

export async function sha256(s: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Buffer.from(digest).toString('hex');
}

export function clientIp(req: Request) {
  return (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'local';
}

export async function load(id: string) {
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new ApiError(404, 'Event not found.');
  const row = await store().get(id);
  if (!row) throw new ApiError(404, 'Event not found. It may have expired.');
  // Run server-owned clocks (rocket turn timeouts) and save if anything moved.
  if (advance(row.mission)) {
    if (await store().save(id, row.version, row.mission)) row.version += 1;
  }
  return row;
}

/** Applies a change with optimistic concurrency, retrying on conflicts. `first` reuses a row the caller just loaded. */
export async function mutate<T>(id: string, change: (m: Mission) => T, first?: { mission: Mission; version: number }): Promise<{ mission: Mission; result: T }> {
  for (let attempt = 0; attempt < 10; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 15 + Math.random() * 40 * attempt));
    const { mission, version } = attempt === 0 && first ? first : await load(id);
    const result = change(mission);
    const err = result as { error?: string; status?: number };
    if (err && typeof err === 'object' && err.error) throw new ApiError(err.status ?? 400, err.error);
    if (await store().save(id, version, mission)) { remember('v:' + id, version + 1, VERSION_TTL_MS); return { mission, result }; }
  }
  throw new ApiError(409, 'Lots of moves at once. Try again.');
}

// ---------- per-instance memory (no database commands) ----------
// Vercel reuses a warm instance for many requests at once, so a short-lived memo here
// lets dozens of phones share one database read (BO-04). Each instance keeps its own copy.
export const VERSION_TTL_MS = 400;
const memo = new Map<string, { value: unknown; until: number }>();

export function remember(key: string, value: unknown, ttlMs: number) {
  if (memo.size > 2000) memo.clear();
  memo.set(key, { value, until: Date.now() + ttlMs });
}

export async function cached<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
  const hit = memo.get(key);
  if (hit && hit.until > Date.now()) return hit.value as T;
  const value = await fn();
  if (value !== null && value !== undefined) remember(key, value, ttlMs);
  return value;
}

const hits = new Map<string, { n: number; until: number }>();
/** A free, approximate rate limit per instance: enough to stop a script hammering one endpoint (BO-14). */
export function localLimit(key: string, max: number, windowMs: number, message = 'Too many requests. Wait a minute and try again.') {
  const now = Date.now();
  if (hits.size > 5000) hits.clear();
  const h = hits.get(key);
  if (!h || h.until < now) { hits.set(key, { n: 1, until: now + windowMs }); return; }
  h.n += 1;
  if (h.n > max) throw new ApiError(429, message);
}
