// Create an event. Returns the organiser key once; only its hash is stored.
import { createMission, MAX_COORDINATORS, randomPin } from '@/lib/rules/mission.ts';
import { ApiError, body, clientIp, handle, json, randomSecret, sha256, store } from '@/lib/server/api.ts';

export const dynamic = 'force-dynamic';

export function POST(req: Request) {
  return handle(async () => {
    const b = await body(req);
    if ((await store().hit('create:' + clientIp(req), 3600)) > 30) throw new ApiError(429, 'Too many events created from this network. Try again in an hour.');
    const practice = b.practice === true;
    const name = String(b.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 60) || 'BLACKOUT';
    // 1 to 5 coordinators. Older clients send a single `phone`.
    const raw = Array.isArray(b.coordinators) ? b.coordinators.slice(0, MAX_COORDINATORS) : [{ name: '', phone: b.phone }];
    const count = Math.min(MAX_COORDINATORS, Math.max(1, raw.length));
    const coordinators = Array.from({ length: count }, (_, i) => {
      const c = (raw[i] ?? {}) as { name?: unknown; phone?: unknown };
      const name = String(c.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 24);
      // Practice events use dummy numbers that can never be dialled by mistake.
      const phone = practice ? `900001234${(i + 5) % 10}` : String(c.phone ?? '').replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '');
      return { name, phone };
    });
    if (!practice) {
      const bad = coordinators.findIndex((c) => !/^[6-9]\d{9}$/.test(c.phone));
      if (bad >= 0) throw new ApiError(400, count > 1 ? `Enter coordinator ${bad + 1}’s 10-digit Indian mobile number.` : 'Enter the coordinator’s 10-digit Indian mobile number.');
      if (new Set(coordinators.map((c) => c.phone)).size < count) throw new ApiError(400, 'Each coordinator needs a different number.');
    }
    const duration = Math.round(Number(b.duration));
    if (!Number.isFinite(duration) || duration < 5 || duration > 180) throw new ApiError(400, 'Set a round length between 5 and 180 minutes.');

    const hostKey = randomSecret();
    for (let i = 0; i < 12; i++) {
      const pin = randomPin();
      const mission = createMission({ name, coordinators, duration, practice, pin, hostKeyHash: await sha256(hostKey) });
      if (!(await store().claimPin(pin, mission.id))) continue;
      if (!(await store().save(mission.id, 0, mission))) throw new ApiError(503, 'Couldn’t save the event. Try again.');
      return json({ id: mission.id, pin, hostKey }, 201);
    }
    throw new ApiError(503, 'Couldn’t find a free PIN. Try again.');
  });
}
