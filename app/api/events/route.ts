// Create an event. Returns the organiser key once; only its hash is stored.
import { createMission, randomPin } from '@/lib/rules/mission.ts';
import { ApiError, body, clientIp, handle, json, randomSecret, sha256, store } from '@/lib/server/api.ts';

export const dynamic = 'force-dynamic';

export function POST(req: Request) {
  return handle(async () => {
    const b = await body(req);
    if ((await store().hit('create:' + clientIp(req), 3600)) > 30) throw new ApiError(429, 'Too many events created from this network. Try again in an hour.');
    const practice = b.practice === true;
    const name = String(b.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 60) || 'BLACKOUT';
    const phone = String(b.phone ?? '').replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '');
    if (!practice && !/^[6-9]\d{9}$/.test(phone)) throw new ApiError(400, 'Enter the coordinator’s 10-digit Indian mobile number.');
    const duration = Math.round(Number(b.duration));
    if (!Number.isFinite(duration) || duration < 5 || duration > 180) throw new ApiError(400, 'Set a round length between 5 and 180 minutes.');

    const hostKey = randomSecret();
    for (let i = 0; i < 12; i++) {
      const pin = randomPin();
      const mission = createMission({ name, phone: practice ? '9000012345' : phone, duration, practice, pin, hostKeyHash: await sha256(hostKey) });
      if (!(await store().claimPin(pin, mission.id))) continue;
      if (!(await store().save(mission.id, 0, mission))) throw new ApiError(503, 'Couldn’t save the event. Try again.');
      return json({ id: mission.id, pin, hostKey }, 201);
    }
    throw new ApiError(503, 'Couldn’t find a free PIN. Try again.');
  });
}
