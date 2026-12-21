import * as THREE from 'three/webgpu';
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
export function loadTerrainTextures(renderer: THREE.WebGPURenderer, software = false, set: 'terrain' | 'kit' | 'unit' = 'terrain'): Promise<TerrainTextures> {
  const key = `${set}/${software}`;
  let p = setCache.get(key);
  if (!p) {
    p = loadSet(renderer, software, set);
    setCache.set(key, p);
  }
  return p;
}

async function loadSet(renderer: THREE.WebGPURenderer, software: boolean, set: 'terrain' | 'kit' | 'unit'): Promise<TerrainTextures> {
  const base = `${import.meta.env.BASE_URL}textures/`;
  const manifest = (await (await fetch(`${base}${set}.json`)).json()) as TextureManifest;
  const bc = (renderer.backend as unknown as { isWebGPUBackend?: boolean }).isWebGPUBackend === true && renderer.hasFeature('texture-compression-bc');
  const load = async (key: 'colour' | 'normal' | 'surface'): Promise<THREE.Texture> => {
    const info = manifest.files[key];
    const layers = manifest.layers;
    const half = skipTopLevel && bc && info.levels.length > 1;
    const from = half ? info.levels[1].offset : 0;
    let data: Uint8Array;
    let shift = 0;
    if (half) {
      const r = await fetch(`${base}${info.file}`, { headers: { Range: `bytes=${from}-` } });
      data = new Uint8Array(await r.arrayBuffer());
      // A server that ignores the range sends the whole file (status 200): then index it as a whole.
      shift = r.status === 206 ? from : 0;
    } else data = new Uint8Array(await (await fetch(`${base}${info.file}`)).arrayBuffer());
    let tex: THREE.Texture;
    if (bc) {
      const levels = half ? info.levels.slice(1) : info.levels;
      const mipmaps = levels.map((l) => ({
        data: data.subarray(l.offset - shift, l.offset - shift + l.bytesPerLayer * layers),
        width: l.size,
        height: l.size,
      }));
      const format = info.format === 'bc1' ? THREE.RGBA_S3TC_DXT1_Format : THREE.RED_GREEN_RGTC2_Format;
      const size = levels[0].size;
      tex = new THREE.CompressedArrayTexture(mipmaps as unknown as ImageData[], size, size, layers, format);
    } else {
      // Fallback: decode the top level to RGBA8 and let the GPU make the mipmaps.
      const l = info.levels[0];
      const out = new Uint8Array(l.size * l.size * 4 * layers);
      for (let i = 0; i < layers; i++) {
        const src = data.subarray(l.offset + i * l.bytesPerLayer, l.offset + (i + 1) * l.bytesPerLayer);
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
    tex.anisotropy = software ? 1 : set === 'unit' ? 16 : 8;
    tex.needsUpdate = true;
    tex.name = `${set}-${key}`;
    return tex;
  };
  const [colour, normal, surface] = await Promise.all([load('colour'), load('normal'), load('surface')]);
  return { manifest, colour, normal, surface, compressed: bc, mipCount: manifest.files.colour.levels.length };
}
