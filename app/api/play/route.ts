// Player API. The device token identifies the team; a player can only ever
// see and change their own team's state.
import { playerAction, playerView, teamForToken } from '@/lib/rules/mission.ts';
import type { Mission } from '@/lib/rules/types.ts';
import { ApiError, body, handle, json, load, mutate, sha256 } from '@/lib/server/api.ts';

export const dynamic = 'force-dynamic';

async function teamOf(req: Request, m: Mission) {
  const token = req.headers.get('x-team-token') ?? '';
  const team = token ? teamForToken(m, await sha256(token)) : null;
  if (!team) throw new ApiError(401, 'This device isn’t registered with a team in this event. Join again with the PIN.');
  return team;
}

export function GET(req: Request) {
  return handle(async () => {
    const id = new URL(req.url).searchParams.get('m') ?? '';
    const { mission } = await load(id);
    return json(playerView(mission, await teamOf(req, mission)));
  });
}

export function POST(req: Request) {
  return handle(async () => {
    const b = await body(req);
    const id = String(b.m ?? '');
    const { mission: current } = await load(id);
    const teamId = (await teamOf(req, current)).id;
    const { mission, result } = await mutate(id, (m) => {
      const t = m.teams.find((x) => x.id === teamId);
      if (!t) return { error: 'Your team was removed from this event.', status: 401 };
      return playerAction(m, t, String(b.action ?? ''), b);
    });
    const team = mission.teams.find((x) => x.id === teamId)!;
    return json({ view: playerView(mission, team), message: (result as { message?: string }).message });
  });
}
