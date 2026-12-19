// Mission storage with compare-and-set. Production uses Upstash Redis (added
// through the Vercel Marketplace); local development falls back to memory.
import { Redis } from '@upstash/redis';
import type { Mission } from '../rules/types.ts';

const TTL_SECONDS = 60 * 60 * 24 * 7; // events are kept for a week
type Stored = { mission: Mission; version: number };

export interface Store {
  get(id: string): Promise<Stored | null>;
  /** Just the version number: one cheap read that tells a screen whether anything changed. */
  version(id: string): Promise<number | null>;
  /** Saves only if nobody else saved since `version`. */
  save(id: string, version: number, mission: Mission): Promise<boolean>;
  /** Reserves a PIN for a mission. Fails if the PIN is taken. */
  claimPin(pin: string, id: string): Promise<boolean>;
  pinToId(pin: string): Promise<string | null>;
  /** Counts an action for rate limiting; returns the count in the window. */
  hit(key: string, windowSeconds: number): Promise<number>;
}

const READ = `return redis.call('HMGET', KEYS[1], 'v', 'd')`;

const CAS = `
local cur = redis.call('HGET', KEYS[1], 'v')
if (cur == false and ARGV[1] == '0') or cur == ARGV[1] then
  redis.call('HSET', KEYS[1], 'v', ARGV[3], 'd', ARGV[2])
  redis.call('EXPIRE', KEYS[1], ARGV[4])
  return 1
end
return 0`;

class RedisStore implements Store {
  private r: Redis;
  constructor(url: string, token: string) {
    this.r = new Redis({ url, token, automaticDeserialization: false });
  }
  async get(id: string) {
    // A script keeps the reply a plain [version, data] array whatever the client's parsing settings.
    const row = (await this.r.eval(READ, [`bo:m:${id}`], [])) as [string | null, string | null] | null;
    const [v, d] = Array.isArray(row) ? row : [null, null];
    if (!d) return null;
    return { mission: (typeof d === 'string' ? JSON.parse(d) : d) as Mission, version: Number(v) };
  }
  async version(id: string) {
    const v = await this.r.hget<string>(`bo:m:${id}`, 'v');
    return v === null || v === undefined ? null : Number(v);
  }
  async save(id: string, version: number, mission: Mission) {
    const res = await this.r.eval(CAS, [`bo:m:${id}`], [String(version), JSON.stringify(mission), String(version + 1), String(TTL_SECONDS)]);
    return Number(res) === 1;
  }
  async claimPin(pin: string, id: string) {
    return (await this.r.set(`bo:pin:${pin}`, id, { nx: true, ex: TTL_SECONDS })) === 'OK';
  }
  async pinToId(pin: string) {
    return (await this.r.get<string>(`bo:pin:${pin}`)) ?? null;
  }
  async hit(key: string, windowSeconds: number) {
    const k = `bo:rl:${key}`;
    const n = await this.r.incr(k);
    if (n === 1) await this.r.expire(k, windowSeconds);
    return n;
  }
}

class MemoryStore implements Store {
  private missions = new Map<string, { v: number; d: string }>();
  private pins = new Map<string, string>();
  private hits = new Map<string, { n: number; until: number }>();
  async get(id: string) {
    const row = this.missions.get(id);
    return row ? { mission: JSON.parse(row.d) as Mission, version: row.v } : null;
  }
  async version(id: string) { return this.missions.get(id)?.v ?? null; }
  async save(id: string, version: number, mission: Mission) {
    const cur = this.missions.get(id)?.v ?? 0;
    if (cur !== version) return false;
    this.missions.set(id, { v: version + 1, d: JSON.stringify(mission) });
    return true;
  }
  async claimPin(pin: string, id: string) {
    if (this.pins.has(pin)) return false;
    this.pins.set(pin, id);
    return true;
  }
  async pinToId(pin: string) { return this.pins.get(pin) ?? null; }
  async hit(key: string, windowSeconds: number) {
    const now = Date.now(); const h = this.hits.get(key);
    if (!h || h.until < now) { this.hits.set(key, { n: 1, until: now + windowSeconds * 1000 }); return 1; }
    h.n += 1; return h.n;
  }
}

const g = globalThis as unknown as { __blackoutStore?: Store };

export function getStore(): Store | null {
  if (g.__blackoutStore) return g.__blackoutStore;
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (url && token) g.__blackoutStore = new RedisStore(url, token);
  else if (process.env.VERCEL) return null; // memory would split across serverless instances
  else g.__blackoutStore = new MemoryStore();
  return g.__blackoutStore;
}
