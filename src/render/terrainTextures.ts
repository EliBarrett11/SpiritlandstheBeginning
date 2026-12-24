import * as THREE from 'three/webgpu';
import { getFile } from './getFile';
import { decodeBC1, decodeBC5 } from './bcDecode';

/** Layout written by tools/textures.mjs (public/textures/terrain.json). */
export interface TextureManifest {
  size: number;
  layers: number;
  materials: { name: string; layer: number; tileM: number; grain?: 'u' | 'v' | 'none'; avgLinear: number[]; avgRoughness: number }[];
  files: Record<'colour' | 'normal' | 'surface', { file: string; format: 'bc1' | 'bc5'; bytes: number; levels: { size: number; offset: number; bytesPerLayer: number }[] }>;
}

export interface TerrainTextures {
  manifest: TextureManifest;
  /** sRGB colour. */
  colour: THREE.Texture;
  /** Tangent-space normal x, y (0..1 encoded). */
  normal: THREE.Texture;
  /** Roughness, height. */
  surface: THREE.Texture;
  compressed: boolean;
  /** Number of mip levels (the last one is the 1 x 1 average). */
  mipCount: number;
}

/**
 * Step 77: on the Lowest graphics preset the texture arrays skip their top (full-size) level: only the levels from
 * half size down are downloaded (an HTTP range request; about a quarter of the bytes) and sent to the GPU.
 */
let skipTopLevel = false;
export function setHalfTextures(on: boolean): void {
  skipTopLevel = on;
}

/**
 * Loads the ground texture arrays. On GPUs that sample BC textures (every desktop GPU on WebGPU) the
 * compressed data and its mipmaps go straight to the GPU. Otherwise it is decoded to RGBA8 once.
 * set: 'terrain' (the ground) or 'kit' (step 6b: the building kit, same layout).
 */
/** Step 77: each set is loaded once (the building kit was downloaded twice at start: the buildings and the Spiritcaller). */
const setCache = new Map<string, Promise<TerrainTextures>>();
/**
 * Step 79: extra sets appended to the ground's layers, only when the planet has that terrain (so a Classic planet
 * downloads nothing more): 'desert' = Sunscar's five layers (dune sand, gravel, claypan, salt, sandstone), layers
 * 14-18 after the ground's 14.
 */
export type GroundExtra = 'desert' | 'jungle' | 'savanna' | 'tundra' | 'mire' | 'ash' | 'ember' | 'stone' | 'salt';
export function loadTerrainTextures(renderer: THREE.WebGPURenderer, software = false, set: 'terrain' | 'kit' | 'unit' = 'terrain', extras: readonly GroundExtra[] = []): Promise<TerrainTextures> {
  const sets: string[] = [set, ...(set === 'terrain' ? extras : [])];
  const key = `${sets.join('+')}/${software}`;
  let p = setCache.get(key);
  if (!p) {
    p = loadSet(renderer, software, sets, set);
    setCache.set(key, p);
  }
  return p;
}

type FileKey = 'colour' | 'normal' | 'surface';

async function loadSet(renderer: THREE.WebGPURenderer, software: boolean, sets: string[], name: string): Promise<TerrainTextures> {
  const base = `${import.meta.env.BASE_URL}textures/`;
  const parts = await Promise.all(sets.map(async (s) => (await (await getFile(`${base}${s}.json`)).json()) as TextureManifest));
  // One manifest for the whole array: the extra sets' materials follow, their layer numbers shifted.
  const manifest: TextureManifest = { ...parts[0], layers: 0, materials: [] };
  for (const m of parts) {
    for (const mat of m.materials) manifest.materials.push({ ...mat, layer: mat.layer + manifest.layers });
    manifest.layers += m.layers;
  }
  const bc = (renderer.backend as unknown as { isWebGPUBackend?: boolean }).isWebGPUBackend === true && renderer.hasFeature('texture-compression-bc');
  /** One set's file: its bytes and the shift to subtract from the manifest's offsets. */
  const fetchFile = async (m: TextureManifest, key: FileKey): Promise<{ data: Uint8Array; shift: number; half: boolean }> => {
    const info = m.files[key];
    const half = skipTopLevel && bc && info.levels.length > 1;
    const from = half ? info.levels[1].offset : 0;
    if (half) {
      const r = await getFile(`${base}${info.file}`, { headers: { Range: `bytes=${from}-` } });
      // A server that ignores the range sends the whole file (status 200): then index it as a whole.
      return { data: new Uint8Array(await r.arrayBuffer()), shift: r.status === 206 ? from : 0, half };
    }
    return { data: new Uint8Array(await (await getFile(`${base}${info.file}`)).arrayBuffer()), shift: 0, half };
  };
  const load = async (key: FileKey): Promise<THREE.Texture> => {
    const files = await Promise.all(parts.map((m) => fetchFile(m, key)));
    const info = parts[0].files[key];
    const layers = manifest.layers;
    const half = files[0].half;
    /** A level's data for every layer (the sets' blocks one after another: the layout three.js expects). */
    const levelData = (lvl: number): Uint8Array => {
      const pieces = parts.map((m, q) => {
        const l = m.files[key].levels[lvl];
        return files[q].data.subarray(l.offset - files[q].shift, l.offset - files[q].shift + l.bytesPerLayer * m.layers);
      });
      if (pieces.length === 1) return pieces[0];
      const out = new Uint8Array(pieces.reduce((a, b) => a + b.length, 0));
      let at = 0;
      for (const piece of pieces) { out.set(piece, at); at += piece.length; }
      return out;
    };
    let tex: THREE.Texture;
    if (bc) {
      const from = half ? 1 : 0;
      const mipmaps = info.levels.slice(from).map((l, q) => ({ data: levelData(q + from), width: l.size, height: l.size }));
      const format = info.format === 'bc1' ? THREE.RGBA_S3TC_DXT1_Format : THREE.RED_GREEN_RGTC2_Format;
      const size = info.levels[from].size;
      tex = new THREE.CompressedArrayTexture(mipmaps as unknown as ImageData[], size, size, layers, format);
    } else {
      // Fallback: decode the top level to RGBA8 and let the GPU make the mipmaps.
      const l = info.levels[0];
      const data = levelData(0);
      const out = new Uint8Array(l.size * l.size * 4 * layers);
      for (let i = 0; i < layers; i++) {
        const src = data.subarray(i * l.bytesPerLayer, (i + 1) * l.bytesPerLayer);
        const dst = out.subarray(i * l.size * l.size * 4, (i + 1) * l.size * l.size * 4);
        if (info.format === 'bc1') decodeBC1(src, l.size, l.size, dst);
        else decodeBC5(src, l.size, l.size, dst);
      }
      tex = new THREE.DataArrayTexture(out, l.size, l.size, layers);
      tex.generateMipmaps = true;
    }
    tex.colorSpace = key === 'colour' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    // Anisotropic filtering is nearly free on a real GPU but very slow on a software rasteriser (tools only).
    // (The Kin's arrays get 16x: their tiles are seen at grazing angles on arms and legs.)
    tex.anisotropy = software ? 1 : name === 'unit' ? 16 : 8;
    tex.needsUpdate = true;
    tex.name = `${name}-${key}`;
    return tex;
  };
  const [colour, normal, surface] = await Promise.all([load('colour'), load('normal'), load('surface')]);
  return { manifest, colour, normal, surface, compressed: bc, mipCount: manifest.files.colour.levels.length };
}
