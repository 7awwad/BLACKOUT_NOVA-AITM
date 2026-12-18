// Read-only big-screen feed for a projector: leaderboard, clock and live games.
import { screenView } from '@/lib/rules/mission.ts';
import { ApiError, handle, json, load, store } from '@/lib/server/api.ts';

export const dynamic = 'force-dynamic';

export function GET(_req: Request, ctx: { params: Promise<{ pin: string }> }) {
  return handle(async () => {
    const { pin } = await ctx.params;
    const id = /^\d{6}$/.test(pin) ? await store().pinToId(pin) : null;
    if (!id) throw new ApiError(404, 'No event uses that PIN.');
    const { mission } = await load(id);
    return json(screenView(mission));
  });
}
