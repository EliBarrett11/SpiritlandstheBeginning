/**
 * Step 249: the match's big data files are published packed (gzip): GitHub Pages takes 1,000 MB for the whole site.
 * The build packs them (vite.config.ts), `fetchKept` (keep.ts) unpacks them: the game gets the same bytes as before.
 * Everything else still calls a file by its plain name; the dev server has only the plain files. Pictures and sounds are
 * not packed: they are small already. No three.js here (the title uses this).
 */
export const PACKED = '.packed';

/** Is this file (its path on the site) published packed? */
export const isPacked = (path: string): boolean => /^(people|textures|units)\/.+\.(bc\d|json|bin|txt)$/.test(path);

/** Files of which the Lowest preset reads only the end (all but the largest pictures: terrainTextures.ts). They are packed
 *  in two pieces, cut there, so that it still downloads no more than that. */
export const inHalves = (path: string): boolean =>
  /^textures\/(terrain|kit|unit|desert|jungle|savanna|tundra|mire|ash|ember|stone|salt)-(colour|normal|surface)\.bc\d$/.test(path);

/** The pieces a file is published in, in order. */
export const piecesOf = (path: string): string[] => (inHalves(path) ? ['.0', '.1'] : ['']).map((p) => path + p + PACKED);

/** The file's plain name, of a piece of it. */
export const plainName = (piece: string): string => (piece.endsWith(PACKED) ? piece.slice(0, -PACKED.length).replace(/\.[01]$/, '') : piece);

async function unpack(r: Response): Promise<Blob> {
  return new Response(r.body!.pipeThrough(new DecompressionStream('gzip'))).blob();
}

/** fetch() for a packed file, answering as for the plain one. `Range`: only "from the cut on" is ever asked of a file in
 *  halves, and that is its second piece; of any other file the whole comes (200), as from a server without ranges. */
export async function fetchPacked(base: string, path: string, query = '', init?: RequestInit, get: typeof fetch = (u, i) => fetch(u, i)): Promise<Response> {
  const headers = new Headers(init?.headers);
  const half = headers.has('Range') && inHalves(path);
  headers.delete('Range');
  const all = piecesOf(path);
  const answers = await Promise.all((half ? all.slice(1) : all).map((p) => get(base + p + query, { ...init, headers })));
  const bad = answers.find((r) => !r.ok);
  if (bad) return bad;
  // (A piece that came incomplete throws here, so getFile asks again.)
  return new Response(new Blob(await Promise.all(answers.map(unpack))), { status: half ? 206 : 200 });
}
