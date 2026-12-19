// Players join with the event PIN and a team name, or with PIN + team code
// to add another device to an existing team.
import { joinTeam, playerView, rejoinTeam } from '@/lib/rules/mission.ts';
import { ApiError, body, clientIp, handle, json, load, localLimit, mutate, randomSecret, sha256, store } from '@/lib/server/api.ts';

export const dynamic = 'force-dynamic';

export function POST(req: Request) {
  return handle(async () => {
    const b = await body(req);
    const pin = String(b.pin ?? '').replace(/\D/g, '');
    const ip = clientIp(req);
    // A whole campus often shares one public IP on its Wi-Fi, so the general cap is generous;
    // only wrong PINs are counted tightly, which is what guessing looks like.
    localLimit('join:' + ip, 600, 60_000, 'Too many attempts. Wait a minute and try again.');
    if (pin.length !== 6) throw new ApiError(400, 'The event PIN has 6 digits.');
    const id = await store().pinToId(pin);
    if (!id) {
      if ((await store().hit('joinmiss:' + ip, 60)) > 60) throw new ApiError(429, 'Too many wrong PINs. Wait a minute and try again.');
      throw new ApiError(404, 'No event uses that PIN. Check it with your organiser.');
    }
    if (b.peek === true) {
      const { mission } = await load(id);
      return json({ event: { name: mission.name, phase: mission.phase, teams: mission.teams.length } });
    }
    const token = randomSecret();
    const hash = await sha256(token);
    const { mission, result } = await mutate(id, (m) => (b.code ? rejoinTeam(m, b.code, hash) : joinTeam(m, b.name, hash, Date.now())));
    const team = mission.teams.find((t) => t.id === (result as { team: { id: string } }).team.id)!;
    return json({ missionId: id, token, view: playerView(mission, team) }, 201);
  });
}
