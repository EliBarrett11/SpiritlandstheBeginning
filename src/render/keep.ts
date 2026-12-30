/**
 * Step 106: the match's files stay on the player's computer between visits (the browser's Cache Storage), each under its
 * content's own mark (a hash the build works out, vite.config.ts), so an update only downloads the files it changed.
 * Without this every update to the site meant downloading everything again: GitHub Pages dates all files with the update.
 * No three.js here (the title uses this).
 */
import { fetchPacked, isPacked } from './packed';

const STORE = 'spiritlands-files';
const BASE = import.meta.env.BASE_URL;

/** Off for tools (each starts with an empty browser; ?keep=1 to test it), with ?keep=0, and where there is no storage. */
export function keepOn(search: string, tool: boolean): boolean {
  const k = new URLSearchParams(search).get('keep');
  return k === '0' ? false : k === '1' || !tool;
}

/** What is kept but no longer part of the game: files that changed or are gone. `urls`: full addresses with their ?v= mark. */
export function outdated(urls: readonly string[], marks: Readonly<Record<string, string>>, base: string): string[] {
  return urls.filter((u) => {
    const { pathname, searchParams } = new URL(u);
    return !pathname.startsWith(base) || marks[decodeURI(pathname.slice(base.length))] !== searchParams.get('v');
  });
}

/** A file's mark: the start of its SHA-256 (as vite.config.ts writes it). */
export async function markOf(data: ArrayBuffer): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return Array.from(h.subarray(0, 6), (b) => b.toString(16).padStart(2, '0')).join('');
}

interface Kept { marks: Record<string, string>; store: Cache }
let opened: Promise<Kept | null> | null = null;
/** Stops keeping files for this visit (the disk is full, say); the game goes on without. */
let full = false;

function open(): Promise<Kept | null> {
  return (opened ??= (async () => {
    if (typeof caches === 'undefined' || !crypto.subtle || !keepOn(location.search, navigator.webdriver)) return null;
    const marks = (await import('virtual:file-marks')).default;
    if (!Object.keys(marks).length) return null; // the dev server: files change under it
    const store = await caches.open(STORE);
    // Files of earlier versions go first, so there is room for the new ones.
    const old = outdated((await store.keys()).map((r) => r.url), marks, BASE);
    await Promise.all(old.map((u) => store.delete(u)));
    return { marks, store };
  })().catch(() => null));
}

/** From the site: the big data files are published packed (step 249); what is kept here is the plain file, as before. */
function download(url: string, query: string, init?: RequestInit): Promise<Response> {
  const path = url.startsWith(BASE) ? url.slice(BASE.length) : '';
  return import.meta.env.PROD && isPacked(path) ? fetchPacked(BASE, path, query, init) : fetch(url + query, init);
}

/** fetch() for the game's own files: from this computer when it has this very version, else downloaded and kept. */
export async function fetchKept(url: string, init?: RequestInit): Promise<Response> {
  const kept = await open();
  const mark = kept && url.startsWith(BASE) ? kept.marks[url.slice(BASE.length)] : undefined;
  if (!kept || !mark) return download(url, '', init);
  // The mark in the address also gets past the browser's and the server's own older copies.
  const at = `${url}?v=${mark}`;
  const range = new Headers(init?.headers).get('Range');
  const key = range ? `${at}&part=${encodeURIComponent(range)}` : at;
  const hit = await kept.store.match(key).catch(() => undefined);
  // (Cache Storage takes no partial answers, so a part is kept as a whole file with a note.)
  if (hit) return hit.headers.has('x-part') ? new Response(hit.body, { status: 206, headers: hit.headers }) : hit;
  if (full) return download(url, `?v=${mark}`, init);
  const r = await download(url, `?v=${mark}`, { ...init, cache: 'no-store' }); // kept here: not in the browser's own cache as well
  if (!r.ok) return r;
  const body = await r.blob();
  const headers = { 'content-type': r.headers.get('content-type') ?? '' };
  void (async () => {
    // During an update the server may still give the old file, or already a newer one: used, but not kept under this mark.
    if (r.status !== 206 && await markOf(await body.arrayBuffer()) !== mark) return;
    await kept.store.put(key, new Response(body, { headers: r.status === 206 ? { ...headers, 'x-part': '1' } : headers }));
  })().catch(() => { full = true; });
  return new Response(body, { status: r.status, headers });
}
