// Organiser desk API. Every request carries a desk key: the organiser's key
// can do everything; a co-host's key can only confirm calls and keep score.
import { COHOST_ACTIONS, hostAction, hostView } from '@/lib/rules/mission.ts';
import type { Mission } from '@/lib/rules/types.ts';
import { ApiError, body, handle, json, load, mutate, randomSecret, sha256 } from '@/lib/server/api.ts';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };
type Role = 'host' | 'cohost';

async function authorise(req: Request, m: Mission): Promise<Role> {
  const key = req.headers.get('x-host-key') ?? '';
  const hash = key ? await sha256(key) : '';
  if (hash && hash === m.hostKeyHash) return 'host';
  if (hash && m.cohostKeyHash && hash === m.cohostKeyHash) return 'cohost';
  throw new ApiError(403, 'This desk link isn’t valid for this event.');
}

export function GET(req: Request, ctx: Ctx) {
  return handle(async () => {
    const { id } = await ctx.params;
    const { mission, version } = await load(id);
    const role = await authorise(req, mission);
    return json({ mission: hostView(mission), role, version });
  });
}

export function POST(req: Request, ctx: Ctx) {
  return handle(async () => {
    const { id } = await ctx.params;
    const b = await body(req);
    const { mission: current } = await load(id);
    const role = await authorise(req, current);
    const action = String(b.action ?? '');

    // Creating (or replacing) the co-host link is organiser-only; the key is shown once.
    if (action === 'cohost' || action === 'cohost-revoke') {
      if (role !== 'host') throw new ApiError(403, 'Only the organiser can manage the co-host link.');
      const key = action === 'cohost' ? randomSecret() : null;
      const hash = key ? await sha256(key) : null;
      const { mission } = await mutate(id, (m) => { m.cohostKeyHash = hash; m.log.unshift({ at: Date.now(), text: key ? 'Co-host link created' : 'Co-host link turned off' }); return {}; });
      return json({ mission: hostView(mission), role, cohostKey: key, message: key ? 'Co-host link ready. Any earlier co-host link stops working.' : 'Co-host link turned off.' });
    }

    if (role === 'cohost' && !COHOST_ACTIONS.includes(action)) throw new ApiError(403, 'Co-hosts can confirm calls, adjust points and pause the clock. Ask the organiser for the rest.');
    const { mission, result } = await mutate(id, (m) => hostAction(m, action, b));
    return json({ mission: hostView(mission), role, message: (result as { message?: string }).message });
  });
}
