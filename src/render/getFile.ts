/**
 * Step 103: fetch for the match's files. A file that does not come (the connection dropped, a server error) is asked for
 * once more; if it still fails, loading stops with a message (src/ui/loading.ts) instead of a match with holes in it.
 */
import { fetchKept } from './keep';
import { preload } from './preload';

export async function getFile(url: string, init?: RequestInit): Promise<Response> {
  // Step 104: usually it is here, or on its way, already.
  const early = init ? null : await preload.take(url);
  if (early) return new Response(early);
  for (let go = 0; ; go++) {
    let why: string;
    try {
      const r = await fetchKept(url, init);
      if (r.ok) return r;
      why = String(r.status);
    } catch {
      why = 'no connection';
    }
    if (go >= 1) throw new Error(`Could not download ${url.split('/').pop()} (${why}).`);
    await new Promise((ok) => setTimeout(ok, 1000));
  }
}
