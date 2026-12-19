// The "anything changed?" signal. Screens poll this several times a second and
// only fetch their full view when the number moves. It reveals nothing else.
import { ApiError, cached, handle, store, VERSION_TTL_MS } from '@/lib/server/api.ts';

export const dynamic = 'force-dynamic';

export function GET(req: Request) {
  return handle(async () => {
    const id = new URL(req.url).searchParams.get('m') ?? '';
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new ApiError(404, 'Event not found.');
    const v = await cached('v:' + id, VERSION_TTL_MS, () => store().version(id));
    if (v === null) throw new ApiError(404, 'Event not found.');
    // x-now lets phones keep an accurate server clock for the Reaction round.
    return new Response(String(v), { headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store', 'x-now': String(Date.now()) } });
  });
}
