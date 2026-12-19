// Read-only big-screen feed for a projector: leaderboard, clock and live games.
import { screenView } from '@/lib/rules/mission.ts';
import { ApiError, cached, clientIp, handle, json, load, localLimit, store } from '@/lib/server/api.ts';

export const dynamic = 'force-dynamic';

export function GET(req: Request, ctx: { params: Promise<{ pin: string }> }) {
  return handle(async () => {
    const { pin } = await ctx.params;
    // Guessing PINs costs a lookup each; slow down anyone trying many (BO-14).
    localLimit('pin:' + clientIp(req), 1200, 60_000);
    const id = /^\d{6}$/.test(pin) ? await cached('pin:' + pin, 60_000, () => store().pinToId(pin)) : null;
    if (!id) localLimit('pinmiss:' + clientIp(req), 60, 60_000, 'Too many unknown PINs. Wait a minute and try again.');
    if (!id) throw new ApiError(404, 'No event uses that PIN.');
    const { mission } = await load(id);
    return json(screenView(mission));
  });
}
