// Organiser desk API. Every request must carry the organiser key.
import { hostAction, hostView } from '@/lib/rules/mission.ts';
import type { Mission } from '@/lib/rules/types.ts';
import { ApiError, body, handle, json, load, mutate, sha256 } from '@/lib/server/api.ts';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

async function authorise(req: Request, m: Mission) {
  const key = req.headers.get('x-host-key') ?? '';
  if (!key || (await sha256(key)) !== m.hostKeyHash) throw new ApiError(403, 'This desk link isn’t valid for this event.');
}

export function GET(req: Request, ctx: Ctx) {
  return handle(async () => {
    const { id } = await ctx.params;
    const { mission } = await load(id);
    await authorise(req, mission);
    return json({ mission: hostView(mission) });
  });
}

export function POST(req: Request, ctx: Ctx) {
  return handle(async () => {
    const { id } = await ctx.params;
    const b = await body(req);
    const { mission: current } = await load(id);
    await authorise(req, current);
    const { mission, result } = await mutate(id, (m) => hostAction(m, String(b.action ?? ''), b));
    return json({ mission: hostView(mission), message: (result as { message?: string }).message });
  });
}
