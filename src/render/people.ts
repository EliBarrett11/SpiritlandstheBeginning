/**
 * Step 13a: the new people. MetaHuman KinMan and KinWoman (MetaHuman Creator, Epic Games) with their clothes and
 * the first three warriors (Shieldbearer v3, Emberthrower v1, Truthsinger v1), as on Elliott's "MetaHuman Kin test"
 * page (EliBarrett11/SpiritlandsPeople, page/main.ts), drawn for the planet:
 *
 *  - Every clip frame of both bodies is baked once at load into one float texture: per animated bone its turn
 *    (quaternion) and where its joint is, relative to the rest pose. A small compute pass blends each person's two
 *    clips (each between two frames) into that person's bones; every mesh skins from them on the GPU.
 *  - The crowd: one instanced draw per body and outfit (LOD2 body, helmet hair, the `_lo` outfit; the warriors'
 *    body shells painted into the small body texture). Near the camera (the closest 12 within 25 m) the hero detail:
 *    the LOD1 body, card hair, brows, beard, eyes, the full garments (one atlas per outfit), the skin under the clothes
 *    hidden. Near and crowd cross-fade over 2 m (dithered).
 *  - Props (stone axe, logs, maul, beam, cord, dust ring, flint sword, round shield, drum, rattle, palm flames) are
 *    instanced too: one draw per kind.
 *
 * The assets are never in this repo (licence): `npm run people` copies them from the private repo into public/people/.
 * Geometry here is in "person space": Y up, metres, facing +Z, feet at the origin (the test page's holder frame).
 */
import { sharedCorners } from './sharedCorners';
import * as shared from './sharedUniforms';
import { daggerOut } from './brawl';
import { BoneFade, DEAD_DECAY, DEAD_MAX_TURN } from './deadBlend';
import { getFile } from './getFile';
import * as THREE from 'three/webgpu';
import { AURA_LIGHT } from './spiritAura';
import { newSway, stepSway, type Sway } from './sway';
import { uWindDir, wetColour, wetRough } from './weather';
import * as tsl from 'three/tsl';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TRIBE_LOOKS, TRIBE_DYES, TRIBE_LIGHT, SHADOW_LAYER } from './buildings';
import { FIRE_SHADOW_LAYER } from './fireLight';
import { OUTFITS as ALL_TRIBES, punchStrikeFrame, logRestFrame, spiritKeepsColour, type ClipsFile, type DrawOutfit, type Outfit } from './peopleClips';
import { tumbleRig, type TumbleRig } from './tumble';
import type { Placement } from './kinProps';
import { outlineMask } from './post';
import { CALL_LOOK, FEVER_LOOK, GATHER_LOOK, HOST_LOOK, STEP_LOOK, VEIL_LOOK, SPEAR_LOOK, WAR_LOOK, lookColour, lookNum } from './spellLooks';
import { ghosts } from './mistLight';
import { STAFF_LAID, STAFF_LAY_S, staffGeometry } from './nomads';
import { STAFF_FEATHERS } from './staff';
import { crown, headband, owlHeaddress, shawl } from './tribeCloth';
import { TRIBE_SIGNS } from './tribeSigns';

/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;
const {
  attribute, float, int, select, ivec2, vec2, vec3, vec4, Fn, If, mix, max, min, clamp, dot, step, smoothstep, fract, floor, texture, textureLoad,
  storage, instanceIndex, uniform, uv, interleavedGradientNoise, screenCoordinate, normalLocal, positionGeometry, normalGeometry,
  varying, dFdx, dFdy, cross, time, sin, pow, abs, normalize, cameraPosition, positionWorld, mx_noise_float,
} = tsl as any;
const { fixedArray, uniform: passUniform, uniformArray } = shared as any;

export type Sex = 'man' | 'woman';
export const SEXES: readonly Sex[] = ['man', 'woman'];

/** Each tribe's own clothes in place of the shared ones (Bison, Lion, Serpent, Owl). */
const TRIBE_OUTFITS: readonly Record<(typeof ALL_TRIBES)[number], Outfit>[] = [
  { shield3: 'shield4', kin: 'kin4', ember: 'ember4', truth: 'truth4', shade: 'shade4' },
  { shield3: 'shield5', kin: 'kin5', ember: 'ember5', truth: 'truth5', shade: 'shade5' },
  { shield3: 'shield6', kin: 'kin6', ember: 'ember6', truth: 'truth6', shade: 'shade6' },
  { shield3: 'shield7', kin: 'kin7', ember: 'ember7', truth: 'truth7', shade: 'shade7' },
];
/**
 * Step 147: the outfits a match loads: the plain Kin (the bodies are cut from it), every tribe's Kin (they live in the
 * villages that do not play too, and a Shade can pose as any of them), the warriors of the tribes that play only, and the
 * Wanderers' (of no tribe).
 */
export function outfitsFor(tribes: readonly number[]): readonly Outfit[] {
  if (!TRIBE_LOOKS) return ALL_TRIBES;
  return ['kin', 'nomad', ...TRIBE_OUTFITS.flatMap((o, t) => (tribes.includes(t) ? Object.values(o) : [o.kin]))];
}

/** Most people drawn at once (bones blended per person per frame). */
export const PEOPLE_CAP = 512;
/** Near detail: at most this many, within this distance (m); faded to the crowd over FADE_M. */
export const NEAR_MAX = 12;
export const NEAR_M = 25;
export const FADE_M = 2;
/** Step 21: hip lanterns whose flames go to the light list, at most. */
const TORCH_CAP = 256;
const IDENT_Q = new THREE.Quaternion();
const UP_Y = new THREE.Vector3(0, 1, 0);
/** How a fishing spear slants: its point forward and down. */
const SPEAR_Q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -0.42);
/** Props drawn within this (m). */
const PROP_M = 140;

// ---------------------------------------------------------------- loading

const base = (): string => `${import.meta.env.BASE_URL}people/`;
let loader: GLTFLoader | null = null;
function fromB64(t: string): ArrayBuffer {
  const f = (Uint8Array as any).fromBase64;
  if (f) return (f(t.trim()) as Uint8Array).buffer as ArrayBuffer;
  const s = atob(t.trim());
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out.buffer;
}
async function glb(name: string): Promise<THREE.Group> {
  if (!loader) {
    await MeshoptDecoder.ready;
    loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  }
  const r = await getFile(base() + name + '.b64.txt');
  const g = await loader.parseAsync(fromB64(await r.text()), '');
  return g.scene;
}
async function json<T>(name: string): Promise<T> {
  const r = await getFile(base() + name);
  return r.json() as Promise<T>;
}
/** Step 77: each image is downloaded once, however many textures are made from it (two at once were two downloads). */
const blobCache = new Map<string, Promise<Blob>>();
async function bitmap(name: string): Promise<ImageBitmap> {
  let b = blobCache.get(name);
  if (!b) {
    b = getFile(base() + name.replace(/\.png$/, '.webp')).then((r) => r.blob()); // step 106: kept as lossless WebP (tools/people.mjs)
    blobCache.set(name, b);
  }
  return createImageBitmap(await b, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
}
const texCache = new Map<string, Promise<THREE.Texture>>();
function tex(name: string, srgb: boolean, size = 0): Promise<THREE.Texture> {
  const key = `${name}/${srgb}/${size}`;
  let p = texCache.get(key);
  if (!p) {
    p = (async () => {
      const bm = await bitmap(name);
      let src: ImageBitmap | OffscreenCanvas = bm;
      if (size && (bm.width > size || bm.height > size)) {
        const c = new OffscreenCanvas(size, size);
        c.getContext('2d')!.drawImage(bm, 0, 0, size, size);
        src = c;
      }
      const t = new THREE.Texture(src as any);
      t.flipY = false;
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.wrapS = t.wrapT = THREE.RepeatWrapping; // the body's UVs sit in u 1..2
      t.anisotropy = 8;
      t.generateMipmaps = true;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.needsUpdate = true;
      return t;
    })();
    texCache.set(key, p);
  }
  return p;
}

/** The Wanderers' grey fur, for their camps (nomads.ts). */
export async function nomadFur(): Promise<{ c: THREE.Texture; n: THREE.Texture }> {
  const [c, n] = await Promise.all([tex('u31_fur.jpg', true), tex('u31_fur_n.jpg', false)]);
  return { c, n };
}

/** The Spiritcaller's staff textures: wood and cord (crops of Elliott's staff painting); U10: each tribe's feathers. */
export async function staffTextures(): Promise<{ wood: THREE.Texture; cord: THREE.Texture; feathers: THREE.Texture[][] }> {
  const [wood, cord] = await Promise.all(['wood', 'cord'].map((k) => tex(`u7s_${k}.jpg`, true)));
  const feathers = await Promise.all(STAFF_FEATHERS.map((list) => Promise.all(list.map((f) => tex(`${f}.png`, true)))));
  for (const l of feathers) for (const t of l) t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return { wood, cord, feathers };
}

interface ClipMeta { fps: number; frames: number; speed: number; hold?: boolean; q: number[][]; pelvis: number[]; prop?: any }
interface ClipsJson extends ClipsFile { clips: Record<string, ClipMeta>; units: Record<string, { bone: string; m: number[] }> }
interface OutfitPart { name: string; mat: string; nrm?: number[]; hem?: number[]; pos: number[]; uv: number[]; j: number[]; w: number[]; idx: number[] }
interface OutfitJson { joints: string[]; sway?: boolean; parts: OutfitPart[] }

// The exported hair is bound to Unreal's template head: fitted to ours (translation + scale; the test page's numbers).
const HAIRFIT: Record<Sex, { c0: number[]; t: number[]; s: number }> = {
  man: { c0: [0.00992, 1.55043, -0.01221], t: [-0.00288, 0.15901, 0.0077], s: 0.9922 },
  woman: { c0: [-0.00046, 1.55359, -0.00061], t: [0.00069, 0.05484, -0.0003], s: 0.9759 },
};
const HAIR: Record<Sex, { cards: string[]; brows: string | null; beard: string | null; helmet: string; atlas: string }> = {
  man: { cards: ['Hair_S_LowPonytail_Group0_LOD2'], brows: 'Eyebrows_M_Natural_Group0_LOD0', beard: 'Beard_S_Full_Group0_LOD0', helmet: 'Hair_S_LowPonytail_Helmet_LOD5', atlas: 'Hair_S_LowPonytail' },
  woman: { cards: ['Hair_M_TwistedBraids_Group0_LOD2', 'Hair_M_TwistedBraids_Group1_LOD2'], brows: null, beard: null, helmet: 'Hair_M_TwistedBraids_Helmet_LOD3', atlas: 'Hair_M_TwistedBraids' },
};
const OUTFIT_FILE: Record<Outfit, string> = { nomad: 'nomad', kin: 'outfit', kin4: 'kin4', kin5: 'kin5', kin6: 'kin6', kin7: 'kin7', shield3: 'shield3', shield4: 'shield4', shield5: 'shield5', shield6: 'shield6', shield7: 'shield7', ember: 'ember', ember4: 'ember4', ember5: 'ember5', ember6: 'ember6', ember7: 'ember7', truth: 'truth', truth4: 'truth4', truth5: 'truth5', truth6: 'truth6', truth7: 'truth7', shade: 'shade', shade4: 'shade4', shade5: 'shade5', shade6: 'shade6', shade7: 'shade7' };
/** Outfits whose crowd copy keeps the body shells (no painted small body texture for them). */
const KEEPS_SHELL = new Set<Outfit>(['kin', 'kin4', 'kin5', 'kin6', 'kin7', 'shade', 'shade4', 'shade5', 'shade6', 'shade7']);
/** The skins: Kin, the Emberthrower's soot (and the Bison Emberthrower's flames), the Shade's ash stripes (textures `<who>_head_c_<x>.jpg`, `_body_c_<x>`). */
export type SkinKind = 'kin' | 'ember' | 'ember4' | 'ember5' | 'ember6' | 'ember7' | 'shade' | 'nomad';
const isEmber = (o: DrawOutfit | SkinKind): o is 'ember' | 'ember4' | 'ember5' | 'ember6' | 'ember7' => o === 'ember' || o === 'ember7' || o === 'ember4' || o === 'ember5' || o === 'ember6';
export const skinOf = (o: DrawOutfit): SkinKind => (isEmber(o) ? o : o === 'shade' || o === 'shade4' || o === 'shade5' || o === 'shade6' || o === 'shade7' ? 'shade' : o === 'nomad' ? 'nomad' : 'kin');
const SKIN_KEY: Record<SkinKind, string> = { kin: '', ember: 'E', ember4: 'E4', ember5: 'E5', ember6: 'E6', ember7: 'E7', shade: 'Sh', nomad: 'N0' };
/** The Spiritcaller stands over everyone: first with her headdress twice as tall as a Kin, then (Elliott 2026-12-28: "like a giant") about a quarter taller than a Kin, the headdress over that. */
export const SPIRIT_SCALE = 1.3;
/** The top of her headdress over the ground (m), for what floats above her. */
export const SPIRIT_TOP = 2.8;
/** The body shells of the warriors' outfits: painted into the small body texture for the crowd (Kin: already are). */
const SHELL = /^(tunicTop|leggings|boot_[lr])$/;

/** Garment looks: colour texture, normal texture, tint (linear), roughness, wrap (u, v: repeat). */
interface GarmentLook { c: string; n: string; tint: number[]; rough: number; wrapU: boolean; wrapV: boolean }
const SUEDE = { c: 't5_suede_c.jpg', n: 't5_suede_n.jpg', wrapU: true, wrapV: true };
const GARMENTS: Record<string, GarmentLook> = {
  hide: { ...SUEDE, tint: [0.92, 0.84, 0.76], rough: 0.92 },
  legging: { ...SUEDE, tint: [0.7, 0.6, 0.5], rough: 0.9 },
  boot: { ...SUEDE, tint: [0.42, 0.34, 0.27], rough: 0.85 },
  leather: { ...SUEDE, tint: [0.33, 0.24, 0.17], rough: 0.7 },
  cord: { ...SUEDE, tint: [0.5, 0.38, 0.27], rough: 0.85 },
  fur: { c: 'u_fur_c.jpg', n: 'u_fur_n.jpg', tint: [0.85, 0.78, 0.7], rough: 0.97, wrapU: true, wrapV: true },
  smoked: { c: 'u_smoked_c.jpg', n: 'u_smoked_n.jpg', tint: [0.95, 0.88, 0.8], rough: 0.88, wrapU: true, wrapV: true },
  horn: { c: 'u_horn_c.jpg', n: 'u_horn_n.jpg', tint: [1, 1, 1], rough: 0.58, wrapU: true, wrapV: false },
  tuft: { c: 'u_tuft.png', n: 'u_tuft_n.jpg', tint: [1, 1, 1], rough: 0.95, wrapU: true, wrapV: false },
  tuftPale: { c: 'u_tuft.png', n: 'u_tuft_n.jpg', tint: [1.7, 1.6, 1.5], rough: 0.95, wrapU: true, wrapV: false },
  cloth: { c: 't5_cloth_c.jpg', n: 't5_cloth_n.jpg', tint: [0.36, 0.05, 0.035], rough: 0.95, wrapU: true, wrapV: true }, // madder red (Bison)
  // Step 13b: the Shade's dark smoked tunic, grey wolf locks; the fur linings of the Shade's cape and the Spiritcaller's cloak.
  hideDark: { ...SUEDE, tint: [0.36, 0.31, 0.28], rough: 0.92 },
  tuftGrey: { c: 'u_tuft.png', n: 'u_tuft_n.jpg', tint: [1.05, 1.08, 1.1], rough: 0.95, wrapU: true, wrapV: false },
  p_scapefur: { c: 'u6_capefur.jpg', n: 'u6_capefur_n.jpg', tint: [1, 1, 1], rough: 0.95, wrapU: true, wrapV: true },
  p_ccloakfur: { c: 'u7_cloakfur.jpg', n: 'u7_cloakfur_n.jpg', tint: [1, 1, 1], rough: 0.96, wrapU: true, wrapV: true },
};
// Painted pieces (ChatGPT art, keyed): [file, card (clamped both ways)].
const PIECES: Record<string, [string, boolean]> = {
  p_skirt: ['u3_skirt', false], p_sash: ['u3_sash', false], p_legwrap: ['u3_legwrap', false], p_harness: ['u3_harness', true], p_necklace: ['u3_necklace', true], p_pouch: ['u3_pouch', true],
  p_trobe: ['u5_robe', false], p_tponcho: ['u5_poncho', false], p_tsleeve: ['u5_sleeve', false], p_tboot: ['u5_boot', false], p_tyoke: ['u5_yoke', true], p_tcuff: ['u5_cuff', true], p_tfeathers: ['u5_feathers', true],
  p_eskirt: ['u4_skirt', false], p_erags: ['u4_rags', false], p_elegwrap: ['u4_legwrap', false], p_ehead: ['u4_headwrap', false], p_eapron: ['u4_apron', true], p_efangs: ['u4_fangs', true],
  p_enecklace: ['u4_necklace', true], p_epouch: ['u4_pouch', true], p_earmband: ['u4_armband', true],
};
for (const [k, [f, card]] of Object.entries(PIECES)) GARMENTS[k] = { c: `${f}.png`, n: `${f}_n.jpg`, tint: [1, 1, 1], rough: /necklace|fangs|yoke/.test(k) ? 0.55 : 0.88, wrapU: !card, wrapV: false };
// Step 13b: the Shade (u6) and the Spiritcaller (u7; u7b her four tribes' headdresses), as on the test page.
const U6: Record<string, [string, boolean]> = { swolf: ['wolfhead', true], scape: ['cape', false], shem: ['hem', false], sloin: ['loin', true], slegwrap: ['legwrap', false], sdagger: ['dagger', true], ssheath: ['sheath', true], snecklace: ['necklace', true], spouch: ['pouch', true], shairtie: ['hairtie', true] };
for (const [k, [f, card]] of Object.entries(U6)) GARMENTS['p_' + k] = { c: `u6_${f}.png`, n: `u6_${f}_n.jpg`, tint: [1, 1, 1], rough: k === 'snecklace' || k === 'sdagger' ? 0.5 : 0.9, wrapU: !card, wrapV: false };
const U7: Record<string, [string, boolean]> = { cmask_bison: ['mask_bison', true], cmask_heron: ['mask_heron', true], cmask_serpent: ['mask_serpent', true], cmask_owl: ['mask_owl', true], ccloak: ['cloak', false], cshawl: ['shawl', false], cskirt: ['skirt', false], cboot: ['boot', false], csash: ['sash', true], cdisc: ['disc', true], cpendants: ['pendants', true], cnecklace: ['necklace', true], ccuff1: ['cuff1', false], ccuff2: ['cuff2', false], cbundle: ['bundle', true], cbraid: ['braid', true] };
for (const [k, [f, card]] of Object.entries(U7)) GARMENTS['p_' + k] = { c: `u7_${f}.png`, n: `u7_${f}_n.jpg`, tint: [1, 1, 1], rough: /mask|disc|pendants|necklace|ccuff/.test(k) ? 0.55 : 0.9, wrapU: !card, wrapV: false };
// Step 11a: the Emberthrower v2 (U9, approved on the test page): flame-hem kilt, wrist and ankle wraps, the woman's
// chest band, horn flask, ember pot; the spiked helmet's leather, spikes and cord; obsidian shards at its front.
const U9: Record<string, [string, boolean, boolean]> = { ekilt: ['kilt', false, false], ewrist: ['wrist', false, false], eband: ['band', false, false], ehorn: ['horn', true, false], epot: ['pot', true, false], ehelm: ['helm', false, true], espike: ['spike', false, true], ecord: ['cord', false, true] };
for (const [k, [f, card, rep]] of Object.entries(U9)) GARMENTS['p_' + k] = { c: `u9_${f}.png`, n: `u9_${f}_n.jpg`, tint: [1, 1, 1], rough: k === 'epot' || k === 'ehorn' ? 0.6 : 0.85, wrapU: !card, wrapV: rep };
GARMENTS.obsidian = { c: 'u_horn_c.jpg', n: 'u_horn_n.jpg', tint: [0.05, 0.05, 0.06], rough: 0.2, wrapU: true, wrapV: false };
for (const t of ['bison', 'heron', 'serpent', 'owl']) for (const p of ['f1', 'f2', 'f3', 'flap', 'band', 's1', 's2', 's3'])
  GARMENTS[`p_chd_${t}_${p}`] = { c: `u7b_${t}_${p}.png`, n: `u7b_${t}_${p}_n.jpg`, tint: [1, 1, 1], rough: p[0] === 's' ? 0.55 : 0.85, wrapU: false, wrapV: false };
// U10 (Elliott 2026-12-16): the new Bison (u10_*) and Lion (u10L_*) Spiritcallers: breast band, belt, carved disc, woven
// panels, hide flaps, collar, cuffs, anklets, the 3D masks (Lion's of stone), cheek strands, crown feathers; dark and tawny manes.
const U10B = ['breast', 'belt', 'disc', 'panel', 'flap', 'collar', 'armcuff', 'wristcuff', 'anklet', 'strand'];
const U10_CARD = new Set(['disc', 'panel', 'flap', 'collar', 'strand', 'mask_bison', 'mask_lion', 'mask_serpent', 'mask_owl', 'fRed', 'fRed2', 'fCream', 'f0', 'f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f8', 'f9', 'scale']);
const u10Look = (f: string, k: string): GarmentLook => ({ c: `${f}.png`, n: `${f}_n.jpg`, tint: [1, 1, 1], rough: /mask_lion/.test(k) ? 0.82 : /mask|disc|collar|cuff|anklet|strand/.test(k) ? 0.55 : 0.88, wrapU: !U10_CARD.has(k), wrapV: false });
for (const k of [...U10B, 'fRed', 'fRed2', 'fCream']) GARMENTS['p_q' + k] = u10Look(`u10_${k}`, k);
for (const k of [...U10B, 'f0', 'f3', 'f5']) GARMENTS['p_l' + k] = u10Look(`u10L_${k}`, k);
GARMENTS.p_qmask_bison = u10Look('u10_mask_bison', 'mask_bison');
GARMENTS.p_qmask_lion = u10Look('u10_mask_lion', 'mask_lion');
// Step 41: the Serpent (u10S_*): the same cut in malachite, a carved snake mask, a cobra hood of feathers and carved scale
// plates, a carved snake coiled on the brow (its skin repeats along its body).
for (const k of [...U10B, 'f0', 'f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'scale']) GARMENTS['p_s' + k] = u10Look(`u10S_${k}`, k);
GARMENTS.p_qmask_serpent = u10Look('u10_mask_serpent', 'mask_serpent');
GARMENTS.p_ssnake = { c: 'u10S_snakeskin.jpg', n: 'u10S_snakeskin_n.jpg', tint: [1, 1, 1], rough: 0.6, wrapU: true, wrapV: true };
// Step 42: the Owl (u10O_*): the same cut in saffron, a carved barn-owl mask, a great round halo of barred feathers.
for (const k of [...U10B, 'f0', 'f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f8', 'f9']) GARMENTS['p_o' + k] = u10Look(`u10O_${k}`, k);
GARMENTS.p_qmask_owl = u10Look('u10_mask_owl', 'mask_owl');
GARMENTS.tuftDark = { c: 'u_tuft.png', n: 'u_tuft_n.jpg', tint: [0.42, 0.36, 0.32], rough: 0.95, wrapU: true, wrapV: false };
GARMENTS.tuftLion = { c: 'u_tuft.png', n: 'u_tuft_n.jpg', tint: [1.35, 1.0, 0.62], rough: 0.95, wrapU: true, wrapV: false };

/**
 * Step 108: tribe colour on the shoulders, where the camera looks: the fur round the Shieldbearer's and Truthsinger's
 * necks and the Shade's cape collar are dyed (painted madder here, so recolour() gives each tribe its own).
 */
GARMENTS.tuftDyed = { c: 'u_tuft.png', n: 'u_tuft_n.jpg', tint: [1.9, 0.24, 0.24], rough: 0.95, wrapU: true, wrapV: false };
GARMENTS.p_scapeDyed = { c: 'u6_cape.png', n: 'u6_cape_n.jpg', tint: [1.0, 0.12, 0.09], rough: 0.9, wrapU: true, wrapV: false };
const DYED_PARTS: Record<string, string> = { furRuff: 'tuftDyed', furRuff2: 'tuftDyed', tCollar: 'tuftDyed', sRuff: 'p_scapeDyed' };
// The Bison Shieldbearer's own pieces (U11): the long fur cloak, the sheet of fur locks, the shoulder cloth, sash, necklace,
// bone toggles, pouch, belt of hide strips; paler horns.
for (const [k, wrapU, rough] of [['cloak', false, 0.96], ['locks', false, 0.96], ['shoulder', true, 0.92], ['sash', false, 0.92], ['neck', false, 0.55], ['toggle', false, 0.5], ['pouch', false, 0.75], ['belt', false, 0.85]] as const)
  GARMENTS['p_v' + k] = { c: `u11_${k}.png`, n: `u11_${k}_n.jpg`, tint: k === 'cloak' || k === 'locks' ? [1.35, 1.32, 1.28] : [1, 1, 1], rough, wrapU, wrapV: false };
GARMENTS.hornPale = { c: 'u_horn_c.jpg', n: 'u_horn_n.jpg', tint: [1.35, 1.3, 1.2], rough: 0.5, wrapU: true, wrapV: false };
// The Bison Kin's own pieces (U12) and the Lion Kin's (U17): two hide tunics (front and back halves), three headbands, the dyed waist wrap, necklace,
// pouch, wrist cord.
for (const [k, wrapU, rough] of [['front1', false, 0.92], ['back1', false, 0.92], ['front2', false, 0.92], ['back2', false, 0.92], ['band1', true, 0.92], ['band2', true, 0.92], ['band3', true, 0.92], ['wrap', false, 0.92], ['neck', false, 0.55], ['pouch', false, 0.75], ['wrist', false, 0.85]] as const)
  for (const [mat, art] of [['p_w', 'u12'], ['p_lkin', 'u17']]) GARMENTS[mat + k] = { c: `${art}_${k}.png`, n: `${art}_${k}_n.jpg`, tint: [1, 1, 1], rough, wrapU, wrapV: false };
// The Bison Emberthrower's own pieces (U13): the burnt kilt (front and back halves), rope belt, bundle, bone toggles, ankle
// wrap, and the horn crown's band and spikes.
for (const [k, rough] of [['kiltF', 0.95], ['kiltB', 0.95], ['belt', 0.9], ['pouch', 0.85], ['toggle', 0.5], ['ankle', 0.9], ['crown', 0.85], ['spike', 0.4]] as const)
  GARMENTS['p_x' + k] = { c: `u13_${k}.png`, n: `u13_${k}_n.jpg`, tint: [1, 1, 1], rough, wrapU: false, wrapV: false };
// The Lion Emberthrower's (U18): the same, with a claw necklace; the claws at the belt are the Shieldbearer's.
for (const [k, rough] of [['kiltF', 0.95], ['kiltB', 0.95], ['belt', 0.9], ['pouch', 0.85], ['neck', 0.5], ['ankle', 0.9], ['crown', 0.85], ['spike', 0.4]] as const)
  GARMENTS['p_lember' + k] = { c: `u18_${k}.png`, n: `u18_${k}_n.jpg`, tint: [1, 1, 1], rough, wrapU: false, wrapV: false };
// The Bison Truthsinger's own pieces (U14): the long robe's halves, the front panel, the shoulder cape, the great necklace (upper
// and lower half), bead strand, fringed sleeve, and the two feathers in the hair.
for (const [k, wrapU, rough] of [['robeF', false, 0.92], ['robeB', false, 0.92], ['panel', false, 0.92], ['cape', true, 0.92], ['neck1', false, 0.5], ['neck2', false, 0.5], ['strand', false, 0.5], ['sleeve', false, 0.92], ['feather', false, 0.8]] as const)
  GARMENTS['p_y' + k] = { c: `u14_${k}.png`, n: `u14_${k}_n.jpg`, tint: k === 'robeF' || k === 'robeB' || k === 'sleeve' ? [0.86, 0.76, 0.63] : [1, 1, 1], rough, wrapU, wrapV: false };
// The Bison Shade's own pieces (U15): the torn dark tunic's halves, belt of cords, leg wrap, wrist cord, bone dagger, fang
// necklace, pouch and the red cords hanging from the belt.
for (const [k, rough] of [['tunicF', 0.95], ['tunicB', 0.95], ['belt', 0.9], ['legwrap', 0.95], ['wrist', 0.9], ['dagger', 0.5], ['neck', 0.5], ['pouch', 0.85], ['cords', 0.9]] as const)
  GARMENTS['p_z' + k] = { c: `u15_${k}.png`, n: `u15_${k}_n.jpg`, tint: [1, 1, 1], rough, wrapU: false, wrapV: false };
for (const k of ['cloak', 'locks']) GARMENTS['p_z' + k] = { ...GARMENTS['p_v' + k], tint: [0.92, 0.84, 0.77] }; // darker fur, for the night
// The Lion Shieldbearer's own pieces (U16): the mane cloak and its locks, shoulder cloth, sash, the lion's face over the brow,
// its great fangs, necklace, claws at the belt, bead strands, pouch, belt.
for (const [k, wrapU, rough] of [['cloak', false, 0.96], ['locks', false, 0.96], ['shoulder', true, 0.92], ['sash', false, 0.92], ['face', false, 0.92], ['fang', false, 0.42], ['neck', false, 0.5], ['claws', false, 0.5], ['strand', false, 0.5], ['pouch', false, 0.8], ['belt', false, 0.85]] as const)
  GARMENTS['p_lion' + k] = { c: `u16_${k}.png`, n: `u16_${k}_n.jpg`, tint: k === 'locks' ? [0.9, 0.95, 0.82] : [1, 1, 1], rough, wrapU, wrapV: false };
// The Lion Truthsinger's (U19): as the Bison's, with claws at the belt; and the Lion Shade's (U20), with the lioness's face.
for (const [k, wrapU, rough] of [['robeF', false, 0.92], ['robeB', false, 0.92], ['panel', false, 0.92], ['cape', true, 0.92], ['neck1', false, 0.5], ['neck2', false, 0.5], ['strand', false, 0.5], ['sleeve', false, 0.92], ['claws', false, 0.45]] as const)
  GARMENTS['p_ltruth' + k] = { c: `u19_${k}.png`, n: `u19_${k}_n.jpg`, tint: [1, 1, 1], rough, wrapU, wrapV: false };
for (const [k, rough] of [['face', 0.92], ['tunicF', 0.95], ['tunicB', 0.95], ['belt', 0.9], ['legwrap', 0.95], ['wrist', 0.9], ['dagger', 0.5], ['neck', 0.5], ['pouch', 0.85], ['cords', 0.9]] as const)
  GARMENTS['p_lshade' + k] = { c: `u20_${k}.png`, n: `u20_${k}_n.jpg`, tint: [1, 1, 1], rough, wrapU: false, wrapV: false };
// The Serpent Shieldbearer's own pieces (U21): the cloak of leaf scales and its locks, the flared collar, sash, the snake's
// face over the brow, its fangs, necklace, fangs at the belt, bead strands, pouch, belt; the shoulder cloth is the Kin's (U22).
for (const [k, wrapU, rough] of [['cloak', false, 0.8], ['locks', false, 0.8], ['collar', false, 0.8], ['shoulder', true, 0.92], ['sash', false, 0.92], ['face', false, 0.6], ['fang', false, 0.42], ['neck', false, 0.5], ['claws', false, 0.5], ['strand', false, 0.5], ['pouch', false, 0.8], ['belt', false, 0.85]] as const) {
  const f = `${k === 'shoulder' ? 'u22' : 'u21'}_${k}`;
  GARMENTS['p_snake' + k] = { c: `${f}.png`, n: `${f}_n.jpg`, tint: k === 'cloak' || k === 'locks' || k === 'face' ? [0.68, 1.0, 0.66] : [1, 1, 1], rough, wrapU, wrapV: false };
}
// The Serpent Kin's (U22: as the Bison Kin's, one tunic of hide scales, one woven) and Emberthrower's (U23).
for (const [k, wrapU, rough] of [['front1', false, 0.92], ['back1', false, 0.92], ['front2', false, 0.92], ['back2', false, 0.92], ['band1', true, 0.92], ['band2', true, 0.92], ['band3', true, 0.92], ['wrap', false, 0.92], ['neck', false, 0.55], ['pouch', false, 0.75], ['wrist', false, 0.6]] as const)
  GARMENTS['p_skin' + k] = { c: `u22_${k}.png`, n: `u22_${k}_n.jpg`, tint: [1, 1, 1], rough, wrapU, wrapV: false };
for (const [k, rough] of [['kiltF', 0.95], ['kiltB', 0.95], ['belt', 0.9], ['pouch', 0.6], ['toggle', 0.5], ['ankle', 0.9], ['crown', 0.85], ['spike', 0.4]] as const)
  GARMENTS['p_sember' + k] = { c: `u23_${k}.png`, n: `u23_${k}_n.jpg`, tint: [1, 1, 1], rough, wrapU: false, wrapV: false };
// The Serpent Truthsinger's (U24): as the Lion's, with fangs on cords, loose leaves on the cape and the hair's feathers.
for (const [k, wrapU, rough] of [['robeF', false, 0.92], ['robeB', false, 0.92], ['panel', false, 0.92], ['cape', true, 0.8], ['leaves', false, 0.8], ['neck1', false, 0.5], ['neck2', false, 0.5], ['strand', false, 0.5], ['sleeve', false, 0.92], ['claws', false, 0.45], ['feather', false, 0.8]] as const)
  GARMENTS['p_struth' + k] = { c: `u24_${k}.png`, n: `u24_${k}_n.jpg`, tint: [1, 1, 1], rough, wrapU, wrapV: false };
// The Serpent Shade's (U25): as the Lion's, with a cloak of dark scales and loose scales to match.
for (const [k, rough] of [['face', 0.65], ['cloak', 0.8], ['locks', 0.8], ['tunicF', 0.95], ['tunicB', 0.95], ['belt', 0.9], ['legwrap', 0.95], ['wrist', 0.9], ['dagger', 0.5], ['neck', 0.5], ['pouch', 0.85], ['cords', 0.9]] as const)
  GARMENTS['p_sshade' + k] = { c: `u25_${k}.png`, n: `u25_${k}_n.jpg`, tint: [1, 1, 1], rough, wrapU: false, wrapV: false };
// The Owl Shieldbearer's own pieces (U26): the cloak of barred feathers and its bunches, shoulder cape, sash, the headband with
// its eye and the ear tufts, necklace, talons at the belt and beside the face, pouch, belt; and the Owl Kin's (U27).
for (const [k, rough] of [['cloak', 0.9], ['locks', 0.9], ['shoulder', 0.92], ['sash', 0.92], ['band', 0.9], ['tuft', 0.9], ['neck', 0.5], ['claws', 0.5], ['strand', 0.5], ['pouch', 0.8], ['belt', 0.85]] as const)
  GARMENTS['p_owl' + k] = { c: `u26_${k}.png`, n: `u26_${k}_n.jpg`, tint: [1, 1, 1], rough, wrapU: false, wrapV: false };
for (const [k, wrapU, rough] of [['front1', false, 0.92], ['back1', false, 0.92], ['front2', false, 0.92], ['back2', false, 0.92], ['band1', true, 0.92], ['band2', true, 0.92], ['band3', true, 0.92], ['shoulder', true, 0.92], ['wrap', false, 0.92], ['neck', false, 0.55], ['pouch', false, 0.75], ['wrist', false, 0.6]] as const)
  GARMENTS['p_okin' + k] = { c: `u27_${k}.png`, n: `u27_${k}_n.jpg`, tint: [1, 1, 1], rough, wrapU, wrapV: false };
// The Owl Emberthrower's (U28): as the Bison's, with a sash of its own.
for (const [k, rough] of [['kiltF', 0.95], ['kiltB', 0.95], ['sash', 0.92], ['belt', 0.9], ['pouch', 0.85], ['ankle', 0.6], ['crown', 0.85], ['spike', 0.4]] as const)
  GARMENTS['p_oember' + k] = { c: `u28_${k}.png`, n: `u28_${k}_n.jpg`, tint: [1, 1, 1], rough, wrapU: false, wrapV: false };
// The Owl Truthsinger's (U29): as the Serpent's, without loose leaves or claws.
for (const [k, wrapU, rough] of [['robeF', false, 0.92], ['robeB', false, 0.92], ['panel', false, 0.92], ['cape', true, 0.92], ['neck1', false, 0.5], ['neck2', false, 0.5], ['strand', false, 0.5], ['sleeve', false, 0.92], ['feather', false, 0.85]] as const)
  GARMENTS['p_otruth' + k] = { c: `u29_${k}.png`, n: `u29_${k}_n.jpg`, tint: [1, 1, 1], rough, wrapU, wrapV: false };
// The Owl Shade's (U30): as the Serpent's, in feathers.
for (const [k, rough] of [['face', 0.85], ['cloak', 0.9], ['locks', 0.9], ['tunicF', 0.95], ['tunicB', 0.95], ['belt', 0.9], ['legwrap', 0.95], ['wrist', 0.9], ['dagger', 0.5], ['neck', 0.5], ['pouch', 0.85], ['cords', 0.9]] as const)
  GARMENTS['p_oshade' + k] = { c: `u30_${k}.png`, n: `u30_${k}_n.jpg`, tint: [1, 1, 1], rough, wrapU: false, wrapV: false };
// The Wanderers' (U31, of no tribe): pelts in ash and smoke greys; one dark grey hide for straps, cords and linings.
for (const [k, rough] of [['tunicF', 0.95], ['tunicB', 0.95], ['skirtF', 0.96], ['skirtB', 0.96], ['cloak1', 0.97], ['cloak2', 0.97], ['locks1', 0.97], ['locks2', 0.97], ['cords', 0.9], ['belt', 0.8], ['pouch', 0.88], ['wrist1', 0.9], ['wrist2', 0.9]] as const)
  GARMENTS['p_n' + k] = { c: `u31_${k}.png`, n: `u31_${k}_n.jpg`, tint: [1, 1, 1], rough, wrapU: false, wrapV: false };
GARMENTS.p_nneck = { c: 'u31_necklace.png', n: 'u31_necklace_n.jpg', tint: [1, 1, 1], rough: 0.5, wrapU: false, wrapV: false };
GARMENTS.p_nfur = { c: 'u31_fur.jpg', n: 'u31_fur_n.jpg', tint: [0.95, 0.95, 0.95], rough: 0.97, wrapU: true, wrapV: true };
GARMENTS.p_nhide = { c: 'u31_hide.jpg', n: 't5_suede_n.jpg', tint: [1, 1, 1], rough: 0.88, wrapU: true, wrapV: true };
/** Pieces whose bright orange edges glow (they smoulder). */
const GLOWS = new Set(['p_xkiltF', 'p_xkiltB', 'p_lemberkiltF', 'p_lemberkiltB', 'p_semberkiltF', 'p_semberkiltB', 'p_oemberkiltF', 'p_oemberkiltB']);
/** What each of an outfit's looks wears in place of a piece (a person's own numbers pick the look): two tunics, three headbands. */
export const LOOKS = 6;
const SWAPS: Partial<Record<DrawOutfit, Record<string, (look: number) => string>>> = {
  kin4: { p_wfront1: (l) => `p_wfront${1 + (l % 2)}`, p_wback1: (l) => `p_wback${1 + (l % 2)}`, p_wband1: (l) => `p_wband${1 + (l % 3)}` },
  kin5: { p_lkinfront1: (l) => `p_lkinfront${1 + (l % 2)}`, p_lkinback1: (l) => `p_lkinback${1 + (l % 2)}`, p_lkinband1: (l) => `p_lkinband${1 + (l % 3)}` },
  kin6: { p_skinfront1: (l) => `p_skinfront${1 + (l % 2)}`, p_skinback1: (l) => `p_skinback${1 + (l % 2)}`, p_skinband1: (l) => `p_skinband${1 + (l % 3)}` },
  nomad: { p_ncloak1: (l) => `p_ncloak${1 + (l % 2)}`, p_nlocks1: (l) => `p_nlocks${1 + ((l >> 1) % 2)}` },
  kin7: { p_okinfront1: (l) => `p_okinfront${1 + (l % 2)}`, p_okinback1: (l) => `p_okinback${1 + (l % 2)}`, p_okinband1: (l) => `p_okinband${1 + (l % 3)}` },
};
/** Pieces left as painted: bison fur, bone and rawhide are warm enough to be taken for the red dye. */
const UNDYED = new Set(['p_vcloak', 'p_vlocks', 'p_vneck', 'p_vtoggle', 'p_vpouch', 'p_vbelt', 'hornPale', 'p_wfront1', 'p_wback1', 'p_wfront2', 'p_wback2', 'p_wneck', 'p_wpouch', 'p_wwrist', 'p_xkiltF', 'p_xkiltB', 'p_xpouch', 'p_xtoggle', 'p_xankle', 'p_xspike', 'p_yneck1', 'p_yneck2', 'p_ystrand', 'p_ysleeve', 'p_ztunicF', 'p_ztunicB', 'p_zlegwrap', 'p_zdagger', 'p_zneck', 'p_zpouch', 'p_zcloak', 'p_zlocks', 'p_ltruthneck1', 'p_ltruthneck2', 'p_ltruthstrand', 'p_ltruthsleeve', 'p_ltruthclaws', 'p_lshadeface', 'p_lshadetunicF', 'p_lshadetunicB', 'p_lshadelegwrap', 'p_lshadewrist', 'p_lshadedagger', 'p_lshadeneck', 'p_lshadepouch', 'p_lemberkiltF', 'p_lemberkiltB', 'p_lemberpouch', 'p_lemberneck', 'p_lemberankle', 'p_lemberspike', 'p_lioncloak', 'p_lionlocks', 'p_lionface', 'p_lionfang', 'p_lionneck', 'p_lionclaws', 'p_lionstrand', 'p_lionpouch', 'p_lionbelt', 'p_lkinfront1', 'p_lkinback1', 'p_lkinfront2', 'p_lkinback2', 'p_lkinneck', 'p_lkinpouch', 'p_lkinwrist',
  'p_snakecloak', 'p_snakelocks', 'p_snakecollar', 'p_snakeface', 'p_snakefang', 'p_snakeneck', 'p_snakeclaws', 'p_snakestrand', 'p_snakepouch', 'p_skinfront1', 'p_skinback1', 'p_skinfront2', 'p_skinback2', 'p_skinneck', 'p_skinpouch', 'p_skinwrist', 'p_semberkiltF', 'p_semberkiltB', 'p_semberpouch', 'p_sembertoggle', 'p_semberankle', 'p_semberspike', 'p_struthneck1', 'p_struthneck2', 'p_struthstrand', 'p_struthclaws', 'p_struthsleeve', 'p_sshadeface', 'p_sshadecloak', 'p_sshadelocks', 'p_sshadetunicF', 'p_sshadetunicB', 'p_sshadelegwrap', 'p_sshadewrist', 'p_sshadedagger', 'p_sshadeneck', 'p_sshadepouch',
  'p_owlcloak', 'p_owllocks', 'p_owlband', 'p_owltuft', 'p_owlneck', 'p_owlclaws', 'p_owlstrand', 'p_owlpouch', 'p_okinfront1', 'p_okinback1', 'p_okinfront2', 'p_okinback2', 'p_okinneck', 'p_okinpouch', 'p_okinwrist', 'p_oemberkiltF', 'p_oemberkiltB', 'p_oemberpouch', 'p_oemberankle', 'p_otruthneck1', 'p_otruthneck2', 'p_otruthstrand', 'p_otruthsleeve', 'p_otruthfeather',
  'p_oshadeface', 'p_oshadecloak', 'p_oshadelocks', 'p_oshadetunicF', 'p_oshadetunicB', 'p_oshadelegwrap', 'p_oshadedagger', 'p_oshadeneck', 'p_oshadepouch']);
/** Outfits whose cloth swings (their files say how far below its fixing each point hangs). */
const SWAYS = new Set<DrawOutfit>(['spirit', 'shield4', 'kin4', 'ember4', 'truth4', 'shade4', 'shield5', 'kin5', 'ember5', 'truth5', 'shade5', 'shield6', 'kin6', 'ember6', 'truth6', 'shade6', 'shield7', 'kin7', 'ember7', 'truth7', 'shade7', 'nomad']);
/** Outfits with a dyed shoulder cloth, and with a dyed headband (the others wear a helmet or hood). */
const SHAWL = new Set<Outfit>(['kin']);
const HEADBAND = new Set<Outfit>(['kin', 'truth']);

/** A person's hair value this much higher: grey hair (the Wanderers'). */
export const GREY_HAIR = 2;
/** The hair's colour: its own brown by the person's shade of it (0.75 to 1.25), or weathered grey. */
const hairShade = (brown: N, hair: N): N => { const grey = step(GREY_HAIR, hair), k = hair.sub(grey.mul(GREY_HAIR)); return mix(brown, vec3(dot(brown, vec3(0.3, 0.6, 0.1))).mul(vec3(3.7, 3.6, 3.4)), grey).mul(k); };

/** Logical bone rows per texel row of the bone texture (the clips outgrew WebGPU's 8192 rows). */
const BONE_FOLD = 4;

/** Bones whose world matrices the props need (per clip frame, CPU). */
const PROP_BONES = ['hand_l', 'hand_r', 'lowerarm_l', 'spine_05', 'root', 'middle_01_r', 'pelvis', 'thigh_l', 'foot_l', 'foot_r', 'head'] as const;

/** One body, baked. */
export interface SexData {
  who: Sex;
  file: ClipsJson;
  /** First texture row of each clip. */
  start: Record<string, number>;
  /** Animated bones (texture columns). */
  cols: number;
  /** CPU: prop bones' world matrices (person space) per row (relative to this body's first row). */
  propBones: Record<string, Float32Array>;
  /** The head bone at rest (person space). */
  headRest: THREE.Matrix4;
  /** Per clip row: the head's turn to the left and down (rad): what a look has to add to. */
  headLook: Float32Array;
  /** Unit props held: matrices relative to their bones. */
  units: Record<string, { bone: string; m: THREE.Matrix4 }>;
  /** Chop: where to stand to meet the trunk. Punch: strike frame. Logs: rest frames. */
  chop: Placement;
  punchStrike: number;
  putDownRest: number;
  pickUpLeave: number;
  /** Crowd geometry per outfit, near parts per outfit (geometry and the material it uses); the woman also 'spirit'. */
  crowd: Record<Outfit, THREE.BufferGeometry>;
  /** The crowd's shadow caster: the coarsest body level and the helmet hair (no clothes; cheap in the 3 cascades). */
  shadow: THREE.BufferGeometry;
  near: Partial<Record<DrawOutfit, { geo: THREE.BufferGeometry; mat: string }[]>>;
  /** Textures: skin (Kin and the Emberthrower's soot), small crowd textures, eye, hide masks, hair. */
  tex: Record<string, THREE.Texture>;
  eyes: { y: number };
  /** Columns of the joints cloth hangs from or rests on: left thigh, calf, foot, the right's, pelvis, chest. */
  legs: number[];
  /** Column of each prop bone. */
  boneCols: Record<string, number>;
  /** Step 150: how the bones hang together (ragdolls). */
  rig: TumbleRig;
}

export interface PeopleAssets {
  /** The outfits loaded (outfitsFor). */
  outfits: readonly Outfit[];
  sexes: Record<Sex, SexData>;
  /** Bone texture: both bodies' rows, then one rest row per body. 2 texels per bone: turn, joint position. Folded:
   *  logical row r is at texel row r / BONE_FOLD, shifted right by (r % BONE_FOLD) rows' width. */
  boneTex: THREE.DataTexture;
  rowBase: Record<Sex, number>;
  restRow: Record<Sex, number>;
  cols: number;
  /** Garment atlases per outfit (near: colour + normal; crowd: small colour) and each material's cell. */
  atlas: Record<DrawOutfit, { near: THREE.Texture; nearN: THREE.Texture; crowd: THREE.Texture; cells: Record<string, number>; grid: number; rough: number[]; wrap: number[]; dye: number[]; looks: number[] | null; glow: number[] | null }>;
  props: Record<string, THREE.BufferGeometry>;
  propTex: Record<string, THREE.Texture>;
}

/** Garment geometry to person space; skin indices are columns (each joint's nearest animated bone). */
function garmentGeometry(part: OutfitPart, joints: string[], colOfName: (n: string) => number, toPerson: THREE.Matrix4, sway = false): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const p = new THREE.Float32BufferAttribute(part.pos, 3);
  p.applyMatrix4(toPerson);
  g.setAttribute('position', p);
  g.setAttribute('uv', new THREE.Float32BufferAttribute(part.uv, 2));
  const cmap = joints.map((n) => colOfName(n));
  g.setAttribute('pI', new THREE.Float32BufferAttribute(part.j.map((j) => cmap[j]), 4));
  g.setAttribute('pW', new THREE.Float32BufferAttribute(part.w, 4));
  if (sway) g.setAttribute('sw', new THREE.Float32BufferAttribute(part.hem ?? new Array(part.pos.length / 3).fill(0), 1));
  g.setIndex(part.idx);
  if (part.nrm) {
    const n = new THREE.Float32BufferAttribute(part.nrm, 3);
    n.transformDirection(toPerson);
    g.setAttribute('normal', n);
  } else g.computeVertexNormals();
  return g.toNonIndexed();
}

/** Plain float attributes (meshopt leaves quantised ones), only the ones named. */
function plain(g: THREE.BufferGeometry, keep: string[]): THREE.BufferGeometry {
  const src = g.index ? g.toNonIndexed() : g;
  const out = new THREE.BufferGeometry();
  for (const k of keep) {
    const a = src.attributes[k] as THREE.BufferAttribute | undefined;
    if (!a) continue;
    const arr = new Float32Array(a.count * a.itemSize);
    const get = [a.getX, a.getY, a.getZ, a.getW];
    // Step 107: plain numbers are copied in one go; the rest (packed or interleaved) one by one.
    if (a.isBufferAttribute && !a.normalized && a.array.length === arr.length) arr.set(a.array);
    else for (let i = 0; i < a.count; i++) for (let c = 0; c < a.itemSize; c++) arr[i * a.itemSize + c] = get[c].call(a, i);
    out.setAttribute(k, new THREE.BufferAttribute(arr, a.itemSize));
  }
  return out;
}

function withPart(g: THREE.BufferGeometry, part: number): THREE.BufferGeometry {
  const n = g.attributes.position.count;
  g.setAttribute('part', new THREE.Float32BufferAttribute(new Float32Array(n).fill(part), 1));
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2));
  return g;
}

/** The body under swinging clothes: none of it hangs free. */
function still(g: THREE.BufferGeometry): THREE.BufferGeometry {
  if (!g.attributes.sw) g.setAttribute('sw', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count), 1));
  return g;
}

/** A rigid piece (hair) on one column. */
function rigid(g: THREE.BufferGeometry, col: number): THREE.BufferGeometry {
  const n = g.attributes.position.count;
  g.setAttribute('pI', new THREE.Float32BufferAttribute(new Float32Array(n * 4).fill(col), 4));
  const w = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) w[i * 4] = 1;
  g.setAttribute('pW', new THREE.Float32BufferAttribute(w, 4));
  return g;
}

const ATTRS = ['position', 'normal', 'uv', 'pI', 'pW', 'part'];
const merge = (list: THREE.BufferGeometry[], extra: string[] = []): THREE.BufferGeometry => {
  const g = mergeGeometries(list.map((x) => plain(x, [...ATTRS, ...extra])))!;
  g.computeBoundingSphere();
  return g;
};

async function loadSex(who: Sex, wear: readonly Outfit[]): Promise<{ data: SexData; rows: Float32Array; rest: Float32Array; frames: number }> {
  const [body, file] = await Promise.all([glb(`${who}_body`), json<ClipsJson>(`${who}_clips.json`)]);
  const holder = new THREE.Group();
  holder.rotation.x = -Math.PI / 2;
  holder.scale.setScalar(0.01);
  holder.add(body);
  holder.updateMatrixWorld(true);
  const nodes = new Map<string, THREE.Object3D>();
  body.traverse((o: any) => { if ((o.isBone || o.type === 'Object3D') && !nodes.has(o.name)) nodes.set(o.name, o); });
  // Columns: the clips' animated bones. Any other bone moves rigidly with its nearest animated ancestor.
  const animated = file.bones.filter((n) => nodes.has(n));
  const colOf = new Map(animated.map((n, i) => [nodes.get(n)!, i]));
  const colOfObj = (o: THREE.Object3D | null): number => {
    while (o && !colOf.has(o)) o = o.parent;
    return o ? colOf.get(o)! : 0;
  };
  const colOfName = (n: string): number => colOfObj(nodes.get(n) ?? null);
  const restW = new Map<THREE.Object3D, THREE.Matrix4>();
  for (const o of nodes.values()) restW.set(o, o.matrixWorld.clone());

  // ---- bake: every frame of every clip, animated bones' world matrices (person space), from the rest chain
  const order = [...animated].map((n) => nodes.get(n)!).sort((a, b) => depth(a) - depth(b));
  function depth(o: THREE.Object3D): number { let d = 0; while (o.parent) { o = o.parent; d++; } return d; }
  const anc = order.map((o) => { let a = o.parent; while (a && !colOf.has(a)) a = a.parent; return a; });
  const C = order.map((o, i) => {
    const a = anc[i];
    const pw = o.parent ? o.parent.matrixWorld : new THREE.Matrix4();
    return a ? restW.get(a)!.clone().invert().multiply(pw) : pw.clone();
  });
  const qIdx = new Map(file.bones.map((n, i) => [n, i]));
  const names = Object.keys(file.clips);
  const start: Record<string, number> = {};
  let frames = 0;
  for (const n of names) { start[n] = frames; frames += file.clips[n].frames; }
  const cols = animated.length;
  const rows = new Float32Array(frames * cols * 8);
  const propNames = PROP_BONES.filter((n) => nodes.has(n));
  const propBones: Record<string, Float32Array> = {};
  for (const n of propNames) propBones[n] = new Float32Array(frames * 16);
  const headLook = new Float32Array(frames * 2), ahead = new THREE.Vector3();
  const W = new Map<THREE.Object3D, THREE.Matrix4>();
  for (const o of order) W.set(o, new THREE.Matrix4());
  const local = new THREE.Matrix4(), q = new THREE.Quaternion(), pos = new THREE.Vector3(), S = new THREE.Matrix4(), tmp = new THREE.Matrix4();
  const restInv = new Map<THREE.Object3D, THREE.Matrix4>();
  for (const o of order) restInv.set(o, restW.get(o)!.clone().invert());
  const pelvis = nodes.get('pelvis')!;
  const pelvisRest = pelvis.position.clone();
  const sq = new THREE.Quaternion(), sp = new THREE.Vector3(), ss = new THREE.Vector3();
  // A prop bone that is not animated hangs off its nearest animated ancestor by a constant.
  const propC = new Map<string, { a: THREE.Object3D | null; c: THREE.Matrix4 }>();
  for (const n of propNames) {
    const o = nodes.get(n)!;
    if (colOf.has(o)) continue;
    let a = o.parent;
    while (a && !colOf.has(a)) a = a.parent;
    propC.set(n, { a, c: a ? restW.get(a)!.clone().invert().multiply(restW.get(o)!) : restW.get(o)!.clone() });
  }
  let row = 0;
  for (const n of names) {
    const c = file.clips[n];
    for (let f = 0; f < c.frames; f++, row++) {
      for (let i = 0; i < order.length; i++) {
        const o = order[i];
        const k = qIdx.get(o.name)!;
        q.fromArray(c.q[k], 4 * f);
        pos.copy(o.position);
        if (o === pelvis) pos.set(pelvisRest.x + c.pelvis[3 * f], pelvisRest.y + c.pelvis[3 * f + 1], pelvisRest.z + c.pelvis[3 * f + 2]);
        local.compose(pos, q, o.scale);
        const a = anc[i];
        const w = W.get(o)!;
        if (a) w.multiplyMatrices(W.get(a)!, C[i]).multiply(local);
        else w.multiplyMatrices(C[i], local);
        // Relative to rest: a rigid turn about the rest joint, then the joint moved.
        S.multiplyMatrices(w, restInv.get(o)!);
        S.decompose(sp, sq, ss);
        sq.normalize();
        const col = colOf.get(o)!;
        const at = (row * cols + col) * 8;
        rows[at] = sq.x; rows[at + 1] = sq.y; rows[at + 2] = sq.z; rows[at + 3] = sq.w;
        if (o.name === 'head') {
          ahead.set(0, 0, 1).applyQuaternion(sq);
          headLook[row * 2] = Math.atan2(ahead.x, ahead.z);
          headLook[row * 2 + 1] = -Math.asin(Math.max(-1, Math.min(1, ahead.y)));
        }
        rows[at + 4] = w.elements[12]; rows[at + 5] = w.elements[13]; rows[at + 6] = w.elements[14]; rows[at + 7] = 0;
      }
      for (const pn of propNames) {
        const o = nodes.get(pn)!;
        const pc = propC.get(pn);
        const m = pc ? (pc.a ? tmp.multiplyMatrices(W.get(pc.a)!, pc.c) : pc.c) : W.get(o)!;
        propBones[pn].set(m.elements, row * 16);
      }
    }
  }
  const parentOf = new Map(order.map((o, i) => [o.name, anc[i]?.name ?? null]));
  const rig = tumbleRig(animated, (n) => parentOf.get(n) ?? null);
  const rest = new Float32Array(cols * 8);
  for (const o of order) {
    const at = colOf.get(o)! * 8;
    const e = restW.get(o)!.elements;
    rest[at + 3] = 1;
    rest[at + 4] = e[12]; rest[at + 5] = e[13]; rest[at + 6] = e[14];
  }

  // ---- body meshes in person space (skinned at rest), columns for skin indices
  const lods: THREE.Object3D[] = [];
  body.traverse((o: any) => {
    const m = /LOD(\d)$/.exec(o.name);
    if (m && !o.isBone && (o.isGroup || o.isMesh) && !lods[+m[1]]) lods[+m[1]] = o;
  });
  const parts = (lod: number): Record<string, THREE.BufferGeometry> => {
    const out: Record<string, THREE.BufferGeometry> = {};
    const root = lods[lod];
    const list: any[] = [];
    if (root) root.traverse((o: any) => { if (o.isSkinnedMesh) list.push(o); });
    else body.traverse((o: any) => { if (o.isSkinnedMesh && o.name.includes(`LOD${lod}_`)) list.push(o); });
    for (const o of list) {
      const nm = o.material.name as string;
      if (!['Head', 'Body', 'Eye'].includes(nm)) continue;
      const g = plain(o.geometry, ['position', 'normal', 'uv', 'skinIndex', 'skinWeight']);
      const sk = o.skeleton as THREE.Skeleton;
      const skin = sk.bones.map((b, i) => b.matrixWorld.clone().multiply(sk.boneInverses[i]).multiply(o.bindMatrix));
      const cmap = sk.bones.map((b) => colOfObj(b));
      const P = g.attributes.position, Nn = g.attributes.normal, I = g.attributes.skinIndex, Wt = g.attributes.skinWeight;
      const pI = new Float32Array(P.count * 4);
      const v = new THREE.Vector3(), acc = new THREE.Vector3(), nn = new THREE.Vector3(), nacc = new THREE.Vector3(), m3 = new THREE.Matrix3();
      for (let i = 0; i < P.count; i++) {
        acc.set(0, 0, 0); nacc.set(0, 0, 0);
        for (let k = 0; k < 4; k++) {
          const wt = Wt.getComponent(i, k);
          const bi = I.getComponent(i, k);
          pI[i * 4 + k] = cmap[bi] ?? 0;
          if (wt <= 0) continue;
          acc.addScaledVector(v.fromBufferAttribute(P, i).applyMatrix4(skin[bi]), wt);
          nacc.addScaledVector(nn.fromBufferAttribute(Nn, i).applyMatrix3(m3.getNormalMatrix(skin[bi])), wt);
        }
        P.setXYZ(i, acc.x, acc.y, acc.z);
        nacc.normalize();
        Nn.setXYZ(i, nacc.x, nacc.y, nacc.z);
      }
      g.setAttribute('pI', new THREE.BufferAttribute(pI, 4));
      g.setAttribute('pW', g.attributes.skinWeight);
      g.deleteAttribute('skinIndex');
      g.deleteAttribute('skinWeight');
      out[nm] = out[nm] ? merge([out[nm], g]) : g;
    }
    return out;
  };
  const lod1 = parts(1), lod2 = parts(2);
  let lodLo = lod2, lodLoN = 2;
  for (let k = lods.length - 1; k > 2; k--) { const q = parts(k); if (q.Body) { lodLo = q; lodLoN = k; break; } }
  // ---- hair (cards, brows, beard, the crowd's helmet), rigid on the head
  const headCol = colOfName('head');
  const hairGeo = async (name: string, fit: boolean | { c0: number[]; t: number[]; s: number }, inflate = 1): Promise<THREE.BufferGeometry> => {
    const g = await glb(name);
    const F = fit === true ? HAIRFIT[who] : fit === false ? { c0: [0, 0, 0], t: [0, 0, 0], s: 1 } : fit;
    g.scale.setScalar(F.s);
    g.position.set(F.c0[0] * (1 - F.s) + F.t[0], F.c0[1] * (1 - F.s) + F.t[1], F.c0[2] * (1 - F.s) + F.t[2]);
    g.updateMatrixWorld(true);
    const list: THREE.BufferGeometry[] = [];
    g.traverse((o: any) => {
      if (!o.isMesh) return;
      const q2 = plain(o.geometry, ['position', 'normal', 'uv']);
      if (inflate !== 1) {
        q2.computeBoundingBox();
        const c = q2.boundingBox!.getCenter(new THREE.Vector3());
        q2.translate(-c.x, -c.y, -c.z); q2.scale(inflate, inflate, inflate); q2.translate(c.x, c.y, c.z);
      }
      q2.applyMatrix4(o.matrixWorld);
      if (!q2.attributes.normal) q2.computeVertexNormals();
      list.push(rigid(q2, headCol));
    });
    return merge(list.map((x) => withPart(x, 0)));
  };
  const H = HAIR[who];
  // Near: the cards over a dark helmet just under them (part 3: solid), so the scalp never shows between sparse cards.
  const under = withPart(await hairGeo(H.helmet, true, 1.02), 3);
  const cards = merge([...(await Promise.all(H.cards.map((c) => hairGeo(c, true)))), under]);
  const brows = H.brows ? await hairGeo(H.brows, { c0: [0, 0, 0], t: [-0.00036, 0.1518, 0.0108], s: 1 }) : null;
  const beard = H.beard ? await hairGeo(H.beard, false) : null;
  const helmet = await hairGeo(H.helmet, true, 1.05);

  // ---- outfits
  const toPerson = holder.matrixWorld.clone();
  const outfits: Record<string, OutfitJson> = {};
  await Promise.all(wear.flatMap((o) => [
    json<OutfitJson>(`${who}_${OUTFIT_FILE[o]}.json`).then((j) => { outfits[o] = j; }),
    json<OutfitJson>(`${who}_${OUTFIT_FILE[o]}_lo.json`).then((j) => { outfits[o + '_lo'] = j; }),
  ]));
  // Step 108: a dyed shoulder cloth cut from the body's own surface (it moves with it) and a dyed headband.
  const band = headband([lod2.Head, helmet, cards], headCol), bandPainted = TRIBE_LOOKS ? headband([lod2.Head, helmet, cards], headCol, true) : null;
  const tribeCloths = (o: Outfit, bodyGeo: THREE.BufferGeometry, fine: boolean): THREE.BufferGeometry[] => {
    const out: THREE.BufferGeometry[] = [];
    if (SHAWL.has(o)) out.push(shawl(bodyGeo));
    if (HEADBAND.has(o)) out.push(band.clone());
    for (const g of out) g.userData.mat = 'cloth';
    if ((o === 'kin4' || o === 'kin5' || o === 'kin6' || o === 'kin7') && bandPainted) out.push(Object.assign(still(bandPainted.clone()), { userData: { mat: o === 'kin7' ? 'p_okinband1' : o === 'kin6' ? 'p_skinband1' : o === 'kin5' ? 'p_lkinband1' : 'p_wband1' } }));
    if (o === 'shield7') {
      const c = owlHeaddress([lod2.Head, helmet, cards], headCol, fine);
      out.push(Object.assign(still(c.band), { userData: { mat: 'p_owlband' } }), Object.assign(still(c.tufts), { userData: { mat: 'p_owltuft' } }));
    }
    if (o === 'ember4' || o === 'ember5' || o === 'ember6' || o === 'ember7') {
      const c = crown([lod2.Head, helmet, cards], headCol, fine, o === 'ember5'), mat = o === 'ember7' ? 'p_oember' : o === 'ember6' ? 'p_sember' : o === 'ember5' ? 'p_lember' : 'p_x';
      out.push(Object.assign(still(c.band), { userData: { mat: mat + 'crown' } }), Object.assign(still(c.spikes), { userData: { mat: mat + 'spike' } }));
    }
    return out;
  };
  const crowd = {} as Record<Outfit, THREE.BufferGeometry>;
  const near = {} as SexData['near'];
  for (const o of wear) {
    // Crowd: head 0, body 1, eye 2, hair 3, garments 4 + their material (cells set per outfit in the atlas).
    const lo = outfits[o + '_lo'];
    const garments = lo.parts.filter((p) => KEEPS_SHELL.has(o) || !SHELL.test(p.name)).map((p) => {
      const g = garmentGeometry(p, lo.joints, colOfName, toPerson, lo.sway);
      g.userData.mat = DYED_PARTS[p.name] ?? p.mat;
      return g;
    });
    garments.push(...tribeCloths(o, lod2.Body, false));
    const tagged = garments.map((g) => withPart(g, -1));
    tagged.forEach((g, i) => { g.userData.mat = garments[i].userData.mat; });
    crowd[o] = Object.assign(
      [withPart(lod2.Head.clone(), 0), withPart(lod2.Body.clone(), 1), ...(lod2.Eye ? [withPart(lod2.Eye.clone(), 2)] : []), withPart(helmet.clone(), 3)],
      { garments: tagged },
    ) as any;
    const hi = outfits[o];
    const g2 = hi.parts.map((p) => {
      const g = garmentGeometry(p, hi.joints, colOfName, toPerson, hi.sway);
      g.userData.mat = DYED_PARTS[p.name] ?? p.mat;
      return withPart(g, -1);
    });
    g2.push(...tribeCloths(o, lod1.Body, true).map((g) => { const x = withPart(g, -1); x.userData.mat = g.userData.mat; return x; }));
    near[o] = [
      { geo: withPart(lod1.Head.clone(), 0), mat: 'head' },
      { geo: withPart(lod1.Body.clone(), 1), mat: 'body' },
      ...(lod1.Eye ? [{ geo: withPart(lod1.Eye.clone(), 2), mat: 'eye' }] : []),
      { geo: cards, mat: 'hair' },
      ...(brows ? [{ geo: brows, mat: 'brows' }] : []),
      ...(beard ? [{ geo: beard, mat: 'beard' }] : []),
      { geo: g2 as any, mat: 'garments' },
    ];
  }

  // ---- step 13b: the Spiritcaller (a woman; near only). Each part carries its tribe gate (-1: every tribe).
  if (who === 'woman') {
    // Each tribe's own outfit (garments.mjs UNIT=spirit4..7), each its own draw; all four share one atlas.
    const own = await Promise.all([4, 5, 6, 7].map((n) => json<OutfitJson>(`woman_spirit${n}.json`)));
    near.spirit = own.map((f) => ({
      geo: f.parts.map((p) => Object.assign(garmentGeometry(p, f.joints, colOfName, toPerson, f.sway), { userData: { mat: p.mat } })) as any, mat: 'garments',
    }));
  }

  // ---- where things happen in the clips
  const shadow = merge([withPart((lodLo.Head ?? lod2.Head).clone(), 0), withPart(lodLo.Body.clone(), 1), withPart(helmet.clone(), 3)]);
  console.info(`[people] ${who}: crowd shadow from body LOD${lodLoN}, ${(shadow.index ? shadow.index.count : shadow.attributes.position.count) / 3} triangles`);
  const units: SexData['units'] = {};
  for (const [k, u] of Object.entries(file.units ?? {})) units[k] = { bone: u.bone, m: new THREE.Matrix4().fromArray(u.m) };
  const chop = chopPlacementOf(file, start, propBones);
  const eyeY = restW.get(nodes.get('head')!)!.elements[13] + 0.08;
  return {
    data: {
      who, file, start, cols, propBones, headRest: restW.get(nodes.get('head')!)!.clone(), headLook, units, chop, punchStrike: punchStrikeFrame(file),
      putDownRest: logRestFrame(file.clips['put-down'] as any, true), pickUpLeave: logRestFrame(file.clips['pick-up'] as any, false),
      crowd, near, shadow, rig, tex: {}, eyes: { y: eyeY },
      legs: ['thigh_l', 'calf_l', 'foot_l', 'thigh_r', 'calf_r', 'foot_r', 'pelvis', 'spine_05'].map(colOfName),
      boneCols: Object.fromEntries([...PROP_BONES, 'neck_01', 'neck_02', 'head', 'calf_l', 'ball_l', 'thigh_r', 'calf_r', 'ball_r'].map((b) => [b, colOfName(b)])),
    },
    rows, rest, frames,
  };
}

/** The chop's impact: where the axe's edge is at the hit frame, and the trunk (radius 0.17 m) beyond it (person space). */
function chopPlacementOf(file: ClipsJson, start: Record<string, number>, bones: Record<string, Float32Array>): Placement {
  const c = file.clips.chop;
  const pr = c.prop;
  const f = pr?.hit ?? 0;
  const B = new THREE.Matrix4().fromArray(bones[pr?.bone ?? 'hand_l'], (start.chop + f) * 16);
  const axe = B.multiply(new THREE.Matrix4().fromArray(pr.m));
  const tip = new THREE.Vector3(0.145, 0.5, 0).applyMatrix4(axe);
  const ex = new THREE.Vector3().setFromMatrixColumn(axe, 0);
  ex.y = 0;
  ex.normalize();
  const R = 0.17;
  const c0 = tip.clone().addScaledVector(ex, R - 0.03);
  return { frame: f, yaw: Math.atan2(c0.x, c0.z), dist: Math.hypot(c0.x, c0.z), height: tip.y };
}

/** Paints a garment atlas: each material's colour (tinted, linear) in a cell; normals in a second one. */
async function garmentAtlas(mats: string[], cell: number, withNormals: boolean): Promise<{ c: THREE.Texture; n: THREE.Texture | null; grid: number }> {
  const grid = Math.max(1, Math.ceil(Math.sqrt(mats.length)));
  const size = grid * cell;
  const cc = new OffscreenCanvas(size, size), cx = cc.getContext('2d', { willReadFrequently: true })!;
  const nc = withNormals ? new OffscreenCanvas(size, size) : null, nx = nc?.getContext('2d') ?? null;
  if (nx) { nx.fillStyle = 'rgb(128,128,255)'; nx.fillRect(0, 0, size, size); }
  const toLin = (v: number): number => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
  const toS = (v: number): number => (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
  const lut = new Float32Array(256);
  for (let i = 0; i < 256; i++) lut[i] = toLin(i / 255);
  await Promise.all(mats.map(async (m, i) => {
    const L = GARMENTS[m] ?? GARMENTS.hide;
    const x = (i % grid) * cell, y = Math.floor(i / grid) * cell;
    const [bc, bn] = await Promise.all([bitmap(L.c), withNormals ? bitmap(L.n) : Promise.resolve(null)]);
    cx.clearRect(x, y, cell, cell);
    cx.drawImage(bc, x, y, cell, cell);
    const img = cx.getImageData(x, y, cell, cell);
    const d = img.data;
    // Step 107: the 256 possible answers per colour once, instead of every pixel (2-4 million a cell) on its own.
    const [r, g, b] = L.tint.map((t) => Uint8ClampedArray.from(lut, (v) => Math.round(255 * toS(Math.min(1, v * t)))));
    for (let k = 0; k < d.length; k += 4) {
      d[k] = r[d[k]];
      d[k + 1] = g[d[k + 1]];
      d[k + 2] = b[d[k + 2]];
    }
    cx.putImageData(img, x, y);
    if (nx && bn) nx.drawImage(bn, x, y, cell, cell);
  }));
  const mk = (cv: OffscreenCanvas, srgb: boolean): THREE.Texture => {
    const t = new THREE.Texture(cv as any);
    t.flipY = false;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    t.anisotropy = 8;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.needsUpdate = true;
    return t;
  };
  return { c: mk(cc, true), n: nc ? mk(nc, false) : null, grid };
}

/** A body ORM texture (occlusion, roughness, metal) with the hide mask written into its blue channel. */
async function ormWithHide(orm: string, hide: string): Promise<THREE.Texture> {
  const [o, h] = await Promise.all([bitmap(orm), bitmap(hide)]);
  const W = o.width, H = o.height;
  const get = (b: ImageBitmap): Uint8ClampedArray => {
    const c = new OffscreenCanvas(W, H), x = c.getContext('2d', { willReadFrequently: true })!;
    x.drawImage(b, 0, 0, W, H);
    return x.getImageData(0, 0, W, H).data;
  };
  const O = get(o), M = get(h);
  for (let k = 0; k < O.length; k += 4) { O[k + 2] = M[k]; O[k + 3] = 255; }
  const c = new OffscreenCanvas(W, H);
  c.getContext('2d')!.putImageData(new ImageData(O as any, W, H), 0, 0);
  const t = new THREE.Texture(c as any);
  t.flipY = false;
  t.colorSpace = THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.needsUpdate = true;
  return t;
}

/** Her skin with her tattoos marked in its alpha (where the painted skin is darker than the bare one): they glow (nearSkinMaterial). */
async function tattooed(skin: string, bare: string): Promise<THREE.Texture> {
  const [a, b] = await Promise.all([bitmap(skin), bitmap(bare)]), W = a.width, H = a.height;
  const get = (x: ImageBitmap): Uint8ClampedArray => { const c = new OffscreenCanvas(W, H).getContext('2d', { willReadFrequently: true })!; c.drawImage(x, 0, 0, W, H); return c.getImageData(0, 0, W, H).data; };
  const A = get(a), B = get(b);
  for (let k = 0; k < A.length; k += 4) {
    const la = A[k] * 77 + A[k + 1] * 151 + A[k + 2] * 28, lb = B[k] * 77 + B[k + 1] * 151 + B[k + 2] * 28;
    A[k + 3] = lb < 256 ? 0 : ((1 - la / lb) - 0.25) * 850;
  }
  const t = new THREE.DataTexture(new Uint8Array(A.buffer), W, H, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  t.generateMipmaps = true;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.needsUpdate = true;
  return t;
}

/**
 * The Emberthrower's small body texture: its sooty skin, with the boots painted on as on the Kin's
 * (the boot pixels of the Kin's painted texture: changed by the painting, and as dark as the boot colour).
 */
const EMBER_BAREFOOT = true;
async function emberSmallBody(who: Sex): Promise<THREE.Texture> {
  const S = 512;
  const [painted, orig, ember] = await Promise.all([bitmap(`${who}_body_c_s.jpg`), bitmap(`${who}_body_c.jpg`), bitmap(`${who}_body_c_ember.jpg`)]);
  const get = (b: ImageBitmap): Uint8ClampedArray => {
    const c = new OffscreenCanvas(S, S), x = c.getContext('2d', { willReadFrequently: true })!;
    x.drawImage(b, 0, 0, S, S);
    return x.getImageData(0, 0, S, S).data;
  };
  const P = get(painted), O = get(orig), E = get(ember);
  // Step 11a: the Emberthrower v2 goes barefoot (ankle wraps): no boots painted on.
  if (EMBER_BAREFOOT) {
    const c = new OffscreenCanvas(S, S);
    c.getContext('2d')!.putImageData(new ImageData(E as any, S, S), 0, 0);
    const t = new THREE.Texture(c as any);
    t.flipY = false;
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.needsUpdate = true;
    return t;
  }
  for (let k = 0; k < P.length; k += 4) {
    const diff = Math.abs(P[k] - O[k]) + Math.abs(P[k + 1] - O[k + 1]) + Math.abs(P[k + 2] - O[k + 2]);
    const lum = 0.3 * P[k] + 0.59 * P[k + 1] + 0.11 * P[k + 2];
    if (diff > 40 && lum < 58) { E[k] = P[k]; E[k + 1] = P[k + 1]; E[k + 2] = P[k + 2]; }
  }
  const c = new OffscreenCanvas(S, S);
  c.getContext('2d')!.putImageData(new ImageData(E as any, S, S), 0, 0);
  const t = new THREE.Texture(c as any);
  t.flipY = false;
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.needsUpdate = true;
  return t;
}

export async function loadPeople(tribes: readonly number[] = [0, 1, 2, 3]): Promise<PeopleAssets> {
  const outfits = outfitsFor(tribes);
  const loaded = await Promise.all(SEXES.map((w) => loadSex(w, outfits)));
  const cols = loaded[0].data.cols;
  if (loaded[1].data.cols !== cols) throw new Error('people: the two bodies have different bone counts');
  const total = loaded[0].frames + loaded[1].frames + 2;
  const W = cols * 2;
  // BONE_FOLD rows side by side per texel row (the same bytes), so the clips stay under the 8192-texel limit.
  const data = new Float32Array(W * Math.ceil(total / BONE_FOLD) * BONE_FOLD * 4);
  let r = 0;
  const rowBase = {} as Record<Sex, number>, restRow = {} as Record<Sex, number>;
  loaded.forEach((l, i) => { rowBase[SEXES[i]] = r; data.set(l.rows, r * W * 4); r += l.frames; });
  loaded.forEach((l, i) => { restRow[SEXES[i]] = r; data.set(l.rest, r * W * 4); r++; });
  const boneTex = new THREE.DataTexture(data, W * BONE_FOLD, Math.ceil(total / BONE_FOLD), THREE.RGBAFormat, THREE.FloatType);
  if (boneTex.image.height > 8192) throw new Error(`people: ${total} clip frames are too many for the bone texture`);
  boneTex.magFilter = boneTex.minFilter = THREE.NearestFilter;
  boneTex.generateMipmaps = false;
  boneTex.needsUpdate = true;
  boneTex.name = 'people-bones';
  const sexes = { man: loaded[0].data, woman: loaded[1].data };
  // Textures per body.
  await Promise.all(SEXES.map(async (w) => {
    const T = sexes[w].tex;
    const L = async (k: string, f: string, srgb: boolean, size = 0): Promise<void> => { T[k] = await tex(f, srgb, size); };
    await Promise.all([
      L('head', `${w}_head_c.jpg`, true), L('headN', `${w}_head_n.jpg`, false), L('headOrm', `${w}_head_orm.jpg`, false),
      L('body', `${w}_body_c.jpg`, true), L('bodyN', `${w}_body_n.jpg`, false), L('bodyOrm', `${w}_body_orm.jpg`, false),
      L('headS', `${w}_head_c_s.jpg`, true), L('bodyS', `${w}_body_c_s.jpg`, true),
      // Step 13b: the Shade's ash-striped skin (near), and small for the crowd.
      L('headSh', `${w}_head_c_shade.jpg`, true), L('bodySh', `${w}_body_c_shade.jpg`, true),
      L('headSSh', `${w}_head_c_shade.jpg`, true, 512), L('bodySSh', `${w}_body_c_shade.jpg`, true, 512),
      // The Wanderers', under road dust and ash.
      ...(outfits.includes('nomad') ? [L('headN0', `${w}_head_c_nomad.jpg`, true), L('bodyN0', `${w}_body_c_nomad.jpg`, true), L('headSN0', `${w}_head_c_nomad.jpg`, true, 512), L('bodySN0', `${w}_body_c_nomad.jpg`, true, 512)] : []),
      L('eye', `${w}_eye.jpg`, true), L('hairAtlas', `${HAIR[w].atlas}_hair.png`, false),
      ...(outfits.includes('ember') ? [L('headE', `${w}_head_c_ember.jpg`, true), L('bodyE', `${w}_body_c_ember.jpg`, true), L('headSE', `${w}_head_c_ember.jpg`, true, 512)] : []),
      // Each tribe's own painted Emberthrowers (one pair of bump maps for all).
      ...(TRIBE_LOOKS ? [L('headNE4', `${w}_head_n_ember4.jpg`, false), L('bodyNE4', `${w}_body_n_ember4.jpg`, false)] : []),
      ...outfits.filter((o) => /^ember\d/.test(o)).flatMap((o) => {
        const n = o.slice(5), head = `${w}_head_c_${o}.jpg`, body = `${w}_body_c_${o}.jpg`;
        return [L(`headE${n}`, head, true), L(`bodyE${n}`, body, true), L(`headSE${n}`, head, true, 512), L(`bodySE${n}`, body, true, 512)];
      }),
      ...(HAIR[w].brows ? [L('brows', 'Eyebrows_M_Natural_hair.png', false)] : []),
      ...(HAIR[w].beard ? [L('beard', 'Beard_S_Full_hair.png', false)] : []),
    ]);
    if (outfits.includes('ember')) T.bodySE = await emberSmallBody(w);
    // The body's ORM with the hide mask in its unused blue channel (one texture fewer in the near skin's shader).
    [T.bodyOrmH, T.bodyOrmHE] = await Promise.all([ormWithHide(`${w}_body_orm.jpg`, `${w}_body_hide.png`), ormWithHide(`${w}_body_orm.jpg`, `${w}_body_hide_ember.png`)]);
    if (outfits.includes('nomad')) T.bodyOrmHN = await ormWithHide(`${w}_body_orm.jpg`, `${w}_body_hide_nomad.png`);
    for (const k of ['hairAtlas', 'brows', 'beard']) if (T[k]) T[k].wrapS = T[k].wrapT = THREE.ClampToEdgeWrapping;
    // U10: the Bison and Lion Spiritcallers' tattooed skins, and the hide mask of their much smaller outfit.
    if (w === 'woman') await Promise.all([...['', 'L', 'S', 'O'].map(async (x, t) => { T['bodySp' + t] = await tattooed(`woman_body_c_spirit2${x}.jpg`, 'woman_body_c.jpg'); }),
      (async () => { T.bodyOrmHSp = await ormWithHide('woman_body_orm.jpg', 'woman_body_hide_spirit2.png'); })()]);
  }));
  // Garment atlases per outfit (both bodies wear the same materials).
  const atlas = {} as PeopleAssets['atlas'];
  for (const o of [...outfits, 'spirit'] as DrawOutfit[]) {
    const mats = new Set<string>();
    const spirit = o === 'spirit';
    for (const w of spirit ? (['woman'] as Sex[]) : SEXES) {
      for (const x of sexes[w].near[o]!) if (x.mat === 'garments') for (const g of x.geo as unknown as THREE.BufferGeometry[]) mats.add(g.userData.mat);
      if (!spirit) for (const g of (sexes[w].crowd[o as Outfit] as any).garments as THREE.BufferGeometry[]) mats.add(g.userData.mat);
    }
    const swaps = SWAPS[o] ?? null;
    if (swaps) for (const m of [...mats]) for (let l = 0; swaps[m] && l < LOOKS; l++) mats.add(swaps[m](l));
    const list = [...mats];
    const [nearA, crowdA] = await Promise.all([garmentAtlas(list, 512, true), spirit ? null : garmentAtlas(list, 128, false)]);
    const cells = Object.fromEntries(list.map((m, i) => [m, i]));
    atlas[o] = {
      near: nearA.c, nearN: nearA.n!, crowd: crowdA?.c ?? nearA.c, cells, grid: nearA.grid,
      rough: list.map((m) => (GARMENTS[m] ?? GARMENTS.hide).rough),
      wrap: list.map((m) => { const L = GARMENTS[m] ?? GARMENTS.hide; return (L.wrapU ? 1 : 0) + (L.wrapV ? 2 : 0); }),
      dye: list.map((m) => (o === 'nomad' || spiritKeepsColour(m) || UNDYED.has(m) ? 0 : 1)),
      glow: list.some((m) => GLOWS.has(m)) ? list.map((m) => (GLOWS.has(m) ? 1 : 0)) : null,
      looks: swaps && list.flatMap((m) => Array.from({ length: LOOKS }, (_, l) => cells[swaps[m]?.(l) ?? m])),
    };
    if (spirit) {
      for (const [t, ng] of sexes.woman.near.spirit!.entries()) {
        ng.geo = merge((ng.geo as unknown as THREE.BufferGeometry[]).map((g) => withPart(g, 4 + cells[g.userData.mat])), ['sw']);
        console.info(`[people] spirit ${t}: near ${ng.geo.attributes.position.count / 3} triangles, ${list.length} materials (atlas ${nearA.grid * 512} px)`);
      }
      continue;
    }
    // Now the cells are known: tag the garments and merge.
    for (const w of SEXES) {
      const S = sexes[w];
      const oc = o as Outfit;
      const cg = S.crowd[oc] as any;
      const garm = (cg.garments as THREE.BufferGeometry[]).map((g) => withPart(g, 4 + cells[g.userData.mat]));
      S.crowd[oc] = SWAYS.has(oc) ? merge([...(cg as THREE.BufferGeometry[]).map(still), ...garm], ['sw']) : merge([...(cg as THREE.BufferGeometry[]), ...garm]);
      const tri = (g: THREE.BufferGeometry): number => (g.index ? g.index.count : g.attributes.position.count) / 3;
      console.info(`[people] ${w} ${o}: crowd ${tri(S.crowd[oc])} triangles (${(cg as THREE.BufferGeometry[]).map(tri).join("+")} body, ${garm.map(tri).reduce((x, y) => x + y, 0)} clothes)`);
      const ng = S.near[o]!.find((x) => x.mat === 'garments')!;
      ng.geo = merge((ng.geo as unknown as THREE.BufferGeometry[]).map((g) => withPart(g, 4 + cells[g.userData.mat])), SWAYS.has(oc) ? ['sw'] : []);
    }
  }
  const { props, propTex } = await buildProps(outfits);
  return { outfits, sexes, boneTex, rowBase, restRow, cols, atlas, props, propTex };
}

// ---------------------------------------------------------------- props (the test page's, modelled in code), merged

function colourOf(g: THREE.BufferGeometry, c: THREE.Color): THREE.BufferGeometry {
  const x = (g.index ? g.toNonIndexed() : g.clone());
  const n = x.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  x.setAttribute('color', new THREE.BufferAttribute(a, 3));
  if (!x.attributes.uv) x.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n * 2).fill(0.5), 2));
  for (const k of Object.keys(x.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) x.deleteAttribute(k);
  return x;
}
/** Merges an object's meshes (their own colours as vertex colours) into one geometry in the group's frame. */
function bake(g: THREE.Object3D): THREE.BufferGeometry {
  g.updateMatrixWorld(true);
  const list: THREE.BufferGeometry[] = [];
  g.traverse((o: any) => {
    if (!o.isMesh) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const geo = o.geometry as THREE.BufferGeometry;
    if (Array.isArray(o.material) && geo.groups.length) {
      for (const gr of geo.groups) {
        const part = geo.clone();
        const idx = geo.index!.array.slice(gr.start, gr.start + gr.count);
        part.setIndex(new THREE.BufferAttribute(idx, 1));
        list.push(colourOf(part, mats[gr.materialIndex ?? 0].color).applyMatrix4(o.matrixWorld));
      }
    } else list.push(colourOf(geo, mats[0].color ?? new THREE.Color(1, 1, 1)).applyMatrix4(o.matrixWorld));
  });
  const m = mergeGeometries(list)!;
  m.computeVertexNormals();
  return m;
}
const C = (r: number, g: number, b: number): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color: new THREE.Color(r, g, b) });

function makeAxe(): THREE.Group {
  const g = new THREE.Group();
  const wood = C(0.32, 0.2, 0.1), stone = C(0.13, 0.115, 0.095), hide = C(0.18, 0.11, 0.06);
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.019, 0.62, 10), wood); handle.position.y = 0.23; g.add(handle);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.022, 10, 8), wood); knob.position.y = -0.08; knob.scale.y = 0.7; g.add(knob);
  const hg = new THREE.BoxGeometry(0.18, 0.07, 0.055, 4, 2, 2);
  const pa = hg.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pa.count; i++) {
    const x = pa.getX(i), t = (x + 0.1) / 0.2;
    pa.setZ(i, pa.getZ(i) * (1 - 0.85 * Math.max(0, t - 0.35) / 0.65));
    const y = pa.getY(i) * (0.55 + 0.95 * t);
    pa.setY(i, y); pa.setX(i, x - 0.9 * y * y * t);
  }
  const head = new THREE.Mesh(hg, stone); head.position.set(0.045, 0.5, 0); g.add(head);
  const lash = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.1, 10), hide); lash.position.y = 0.5; g.add(lash);
  return g;
}
/** The Shade's dagger: the sword's knapped flint, short and slim. */
function makeDagger(): THREE.Group {
  const g = makeSword();
  g.children[0].scale.set(0.72, 0.5, 0.9);
  g.children[0].position.y = 0.035;
  return g;
}
function makeSword(): THREE.Group {
  const g = new THREE.Group();
  const flint = C(0.34, 0.31, 0.28), wrapM = C(0.17, 0.1, 0.06);
  const sh = new THREE.Shape(); const Nn = 18, L0 = 0.07, L = 0.46;
  const spine = (t: number): number => -0.02 + 0.034 * t * t, wid = (t: number): number => 0.044 * Math.pow(Math.max(0, 1 - Math.pow(t, 2.2)), 0.55);
  sh.moveTo(spine(0), L0);
  for (let i = 1; i <= Nn; i++) { const t = i / Nn; sh.lineTo(spine(t), L0 + t * L); }
  for (let i = Nn - 1; i >= 0; i--) { const t = i / Nn; const serr = i % 2 ? 0.0025 : 0; sh.lineTo(spine(t) + wid(t) - serr, L0 + t * L); }
  const bg = new THREE.ExtrudeGeometry(sh, { depth: 0.004, bevelEnabled: true, bevelThickness: 0.0065, bevelSize: 0.012, bevelSegments: 2, curveSegments: 2, steps: 1 });
  bg.translate(0, 0, -0.002);
  g.add(new THREE.Mesh(bg, flint));
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.017, 0.15, 10), wrapM); grip.position.y = 0.005; g.add(grip);
  const lash = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.03, 10), wrapM); lash.scale.z = 0.5; lash.position.y = L0 + 0.005; g.add(lash);
  const pommel = new THREE.Mesh(new THREE.SphereGeometry(0.022, 10, 8), wrapM); pommel.position.y = -0.08; pommel.scale.y = 0.8; g.add(pommel);
  return g;
}
function makeShieldFrame(): THREE.Group {
  const g = new THREE.Group(), R = 0.33;
  const wood = C(0.28, 0.17, 0.08), cordM = C(0.32, 0.22, 0.13), fm = C(0.5, 0.43, 0.33);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(R, 0.022, 8, 40), wood); rim.position.z = 0.015; g.add(rim);
  for (const y of [-0.07, 0.07]) { const st = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.035, 0.012), cordM); st.position.set(0, y, -0.035); g.add(st); }
  for (const [x, l] of [[-0.1, 0.16], [0.03, 0.19], [0.14, 0.14]]) { const f = new THREE.Mesh(new THREE.BoxGeometry(0.024, l, 0.004), fm); f.position.set(x, -R - l / 2 + 0.02, 0.02); g.add(f); }
  return g;
}
/** The Bison's great round shield: a thick rim of bent, weathered wood lashed to the hide with rawhide. */
const BISON_SHIELD_R = 0.4;
/** Held a little further out than the small shield, clear of the cloak. */
const BISON_SHIELD_OUT = new THREE.Matrix4().makeTranslation(0, 0, 0.05);
function makeBisonShield(): THREE.Group {
  const g = new THREE.Group(), R = BISON_SHIELD_R;
  const wood = C(0.2, 0.135, 0.085), cordM = C(0.62, 0.47, 0.3), back = C(0.22, 0.15, 0.1);
  const rg = new THREE.TorusGeometry(R, 0.026, 9, 48), a = rg.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < a.count; i++) { const t = Math.atan2(a.getY(i), a.getX(i)), k = 1 + 0.012 * Math.sin(t * 5 + 1) + 0.008 * Math.sin(t * 13); a.setXY(i, a.getX(i) * k, a.getY(i) * k); }
  const rim = new THREE.Mesh(rg, wood); rim.position.z = 0.015; g.add(rim);
  for (let k = 0; k < 12; k++) { const t = (k + 0.5) * Math.PI / 6; for (const d of [-0.014, 0.014]) { const c = new THREE.Mesh(new THREE.TorusGeometry(0.031, 0.0055, 5, 10), cordM); c.position.set(Math.cos(t + d / R) * R, Math.sin(t + d / R) * R, 0.015); c.rotation.set(Math.PI / 2, t, 0, 'ZXY'); c.rotation.set(0, 0, 0); c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(-Math.sin(t), Math.cos(t), 0)); g.add(c); } }
  const bk = new THREE.Mesh(new THREE.CircleGeometry(R, 32), back); bk.position.z = 0.004; bk.rotation.y = Math.PI; g.add(bk);
  for (const y of [-0.07, 0.07]) { const st = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.035, 0.012), cordM); st.position.set(0, y, -0.035); g.add(st); }
  return g;
}
function shieldFace(R = 0.33): THREE.BufferGeometry {
  const dg = new THREE.CircleGeometry(R, 40);
  const pa = dg.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pa.count; i++) { const r = Math.hypot(pa.getX(i), pa.getY(i)) / R; pa.setZ(i, 0.05 * (1 - r * r) + 0.015); }
  dg.computeVertexNormals();
  return colourOf(dg, new THREE.Color(1, 1, 1));
}
function makeHammer(): THREE.Group {
  const g = new THREE.Group();
  const wood = C(0.3, 0.19, 0.1), stone = C(0.22, 0.21, 0.19), hide = C(0.18, 0.11, 0.06);
  const haft = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.02, 0.46, 10), wood); haft.position.y = 0.17; g.add(haft);
  const hg = new THREE.IcosahedronGeometry(1, 2); const a = hg.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < a.count; i++) { const k = 1 + 0.06 * Math.sin(i * 3.7); a.setXYZ(i, a.getX(i) * 0.065 * k, a.getY(i) * 0.045 * k, a.getZ(i) * 0.05 * k); }
  const head = new THREE.Mesh(hg, stone); head.position.y = 0.36; g.add(head);
  const lash = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.007, 6, 12), hide); lash.position.y = 0.36; lash.rotation.x = Math.PI / 2; lash.scale.set(1.3, 1, 1); g.add(lash);
  return g;
}
/** Step 238: a canoe paddle, from the blade's tip (y 0) up to a knob; the blade's face along z (the clips hold it so). */
function makePaddle(): THREE.Group {
  const g = new THREE.Group();
  const wood = C(0.4, 0.27, 0.15), pale = C(0.5, 0.36, 0.21), hide = C(0.16, 0.1, 0.055);
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.0155, 0.018, 0.98, 9), wood); shaft.position.y = 0.87; g.add(shaft);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.026, 9, 6), wood); knob.position.y = 1.36; knob.scale.set(1.25, 0.8, 0.9); g.add(knob);
  // The blade: a long leaf, thickest along its spine.
  const blade = new THREE.CylinderGeometry(1, 1, 0.52, 14, 12);
  const a = blade.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < a.count; i++) {
    const y = a.getY(i) / 0.52 + 0.5, w = 0.016 + 0.072 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.06 + y * 0.94)), 0.75) * (1 - 0.3 * y);
    a.setXYZ(i, a.getX(i) * w, y * 0.52, a.getZ(i) * (0.008 + 0.009 * y));
  }
  blade.computeVertexNormals();
  g.add(new THREE.Mesh(blade, pale));
  const lash = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.021, 0.07, 9), hide); lash.position.y = 0.53; g.add(lash);
  return g;
}
function makeLog(r: number, len: number): THREE.Group {
  const g = new THREE.Group();
  const bark = C(0.17, 0.115, 0.075), end = C(0.6, 0.45, 0.28);
  const geo = new THREE.CylinderGeometry(r * 0.92, r, len, 12, 6);
  const a = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < a.count; i++) {
    const y = a.getY(i), ang = Math.atan2(a.getZ(i), a.getX(i));
    if (Math.abs(Math.abs(y) - len / 2) < 1e-4 && Math.hypot(a.getX(i), a.getZ(i)) < r * 0.5) continue;
    const k = 1 + 0.06 * Math.sin(ang * 5 + y * 9) + 0.04 * Math.sin(ang * 11 - y * 23);
    a.setX(i, a.getX(i) * k); a.setZ(i, a.getZ(i) * k);
  }
  g.add(new THREE.Mesh(geo, [bark, end, end]));
  return g;
}
/** Step 144: a round basket heaped with fruit, on its foot (y 0), about 0.4 m across and 0.35 m high. */
function makeBasket(): THREE.Group {
  const g = new THREE.Group();
  const cane = C(0.42, 0.29, 0.15), rim = C(0.3, 0.19, 0.1);
  const side = new THREE.LatheGeometry([[0.001, 0], [0.13, 0], [0.18, 0.09], [0.2, 0.2], [0.185, 0.21], [0.15, 0.17], [0.001, 0.17]].map(([x, y]) => new THREE.Vector2(x, y)), 14);
  g.add(new THREE.Mesh(side, cane));
  for (const [y, r] of [[0.07, 0.172], [0.135, 0.194], [0.205, 0.198]]) {
    const band = new THREE.Mesh(new THREE.TorusGeometry(r, 0.009, 5, 16), rim);
    band.rotation.x = Math.PI / 2;
    band.position.y = y;
    g.add(band);
  }
  const fruit = [C(0.42, 0.06, 0.05), C(0.5, 0.13, 0.05), C(0.3, 0.05, 0.1)];
  const ball = new THREE.IcosahedronGeometry(0.042, 1);
  for (let k = 0; k < 19; k++) {
    // Sunflower spacing, heaped in the middle.
    const r = 0.155 * Math.sqrt((k + 0.4) / 19), a = k * 2.39996;
    const m = new THREE.Mesh(ball, fruit[k % 3]);
    m.position.set(Math.cos(a) * r, 0.285 - 3.6 * r * r, Math.sin(a) * r);
    g.add(m);
  }
  return g;
}
function makeDrum(): { frame: THREE.Group; face: THREE.BufferGeometry } {
  // Step 207: its back lies on the forearm (at 0.06 it hung 8 cm clear of the arm).
  const g = new THREE.Group(), R = 0.2, Dp = 0.075, off = 0.018;
  const wood = C(0.32, 0.2, 0.11), back = C(0.55, 0.45, 0.33);
  const hoop = new THREE.Mesh(new THREE.CylinderGeometry(R, R, Dp, 40, 1, true), wood); hoop.rotation.x = Math.PI / 2; hoop.position.z = off; g.add(hoop);
  const bk = new THREE.Mesh(new THREE.CircleGeometry(R * 0.98, 32), back); bk.position.z = off - Dp / 2 + 0.003; bk.rotation.y = Math.PI; g.add(bk);
  const face = new THREE.CircleGeometry(R * 1.02, 40);
  face.translate(0, 0, off + Dp / 2 + 0.001);
  const uvA = face.attributes.uv;
  for (let i = 0; i < uvA.count; i++) uvA.setY(i, 1 - uvA.getY(i));
  return { frame: g, face: colourOf(face, new THREE.Color(1, 1, 1)) };
}
function makeRattle(): THREE.BufferGeometry {
  const H = 0.27, Wd = H * (262 / 635);
  const list: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 3; k++) {
    const geo = new THREE.PlaneGeometry(Wd, H);
    const uvA = geo.attributes.uv;
    for (let i = 0; i < uvA.count; i++) uvA.setY(i, 1 - uvA.getY(i));
    geo.translate(0, H * 0.5 - H * 0.42, 0);
    geo.rotateY((k * Math.PI) / 3);
    list.push(colourOf(geo, new THREE.Color(1, 1, 1)));
  }
  return mergeGeometries(list)!;
}
/**
 * Step 21b: a hip lantern (Elliott: strapped to the hip, not a hand torch): a clay base, four bone posts, a hide cap and
 * a cord loop to the belt, about 0.2 m tall. Hung from the origin (the loop), Y up.
 */
function makeLantern(): THREE.BufferGeometry {
  const clay = new THREE.Color(0.3, 0.18, 0.1), bone = new THREE.Color(0.62, 0.56, 0.44), hide = new THREE.Color(0.24, 0.15, 0.08), cord = new THREE.Color(0.3, 0.22, 0.13);
  const parts: THREE.BufferGeometry[] = [];
  const base = new THREE.CylinderGeometry(0.055, 0.045, 0.03, 8); base.translate(0, -0.2, 0); parts.push(colourOf(base, clay));
  for (let k = 0; k < 4; k++) {
    const post = new THREE.CylinderGeometry(0.006, 0.006, 0.13, 4);
    const a = (k * Math.PI) / 2 + Math.PI / 4;
    post.translate(Math.cos(a) * 0.045, -0.12, Math.sin(a) * 0.045);
    parts.push(colourOf(post, bone));
  }
  const cap = new THREE.ConeGeometry(0.06, 0.05, 8); cap.translate(0, -0.035, 0); parts.push(colourOf(cap, hide));
  const loop = new THREE.TorusGeometry(0.018, 0.004, 4, 10); loop.translate(0, 0.0, 0); parts.push(colourOf(loop, cord));
  return mergeGeometries(parts)!;
}
/** Step 21b: the lantern's horn panes, lit from inside (drawn additive): a small four-sided shell. */
function makeLanternGlow(): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(0.043, 0.043, 0.12, 4, 1, true);
  g.rotateY(Math.PI / 4);
  g.translate(0, -0.125, 0);
  return colourOf(g, new THREE.Color(1, 1, 1));
}
function makeFlameCards(): THREE.BufferGeometry {
  const list: THREE.BufferGeometry[] = [];
  for (const [h, w, ph] of [[0.3, 0.17, 0], [0.2, 0.11, 1.7]]) for (let k = 0; k < 3; k++) {
    const geo = new THREE.PlaneGeometry(w, h);
    geo.translate(0, h / 2 - 0.02, 0);
    geo.rotateY((k * Math.PI) / 3 + ph);
    list.push(colourOf(geo, new THREE.Color(ph, 0, 0))); // colour.r: which card set (its flicker phase)
  }
  return mergeGeometries(list)!;
}

/** Each tribe's own painted shield and drum, loaded with the warrior who carries it. */
const TRIBE_FACES: readonly { name: string; outfit: Outfit; file: string; shield: boolean }[] = [
  { name: 'shieldFaceBison', outfit: 'shield4', file: 'u11_shieldface.jpg', shield: true },
  { name: 'shieldFaceLion', outfit: 'shield5', file: 'u16_shieldface.jpg', shield: true },
  { name: 'shieldFaceSerpent', outfit: 'shield6', file: 'u21_shieldface.jpg', shield: true },
  { name: 'shieldFaceOwl', outfit: 'shield7', file: 'u26_shieldface.jpg', shield: true },
  { name: 'drumFaceBison', outfit: 'truth4', file: 'u14_drum.jpg', shield: false },
  { name: 'drumFaceLion', outfit: 'truth5', file: 'u19_drum.jpg', shield: false },
  { name: 'drumFaceSerpent', outfit: 'truth6', file: 'u24_drum.jpg', shield: false },
  { name: 'drumFaceOwl', outfit: 'truth7', file: 'u29_drum.jpg', shield: false },
];

async function buildProps(outfits: readonly Outfit[]): Promise<{ props: Record<string, THREE.BufferGeometry>; propTex: Record<string, THREE.Texture> }> {
  const sf = makeShieldFrame(), drum = makeDrum();
  const cord = new THREE.CylinderGeometry(0.004, 0.004, 1, 5);
  cord.translate(0, 0.5, 0);
  const dust = new THREE.PlaneGeometry(1, 1);
  dust.rotateX(-Math.PI / 2);
  const props: Record<string, THREE.BufferGeometry> = {
    axe: bake(makeAxe()), maul: bake(makeHammer()), paddle: bake(makePaddle()), log: bake(makeLog(0.085, 1.5)), basket: bake(makeBasket()), pole: bake(makeLog(0.045, 2.2)), sword: bake(makeSword()), dagger: bake(makeDagger()),
    shield: bake(sf), shieldFace: shieldFace(), drum: bake(drum.frame), drumFace: drum.face, rattle: makeRattle(), flame: makeFlameCards(), lantern: makeLantern(), lanternGlow: makeLanternGlow(),
    cord: colourOf(cord, new THREE.Color(0.32, 0.22, 0.13)), dust: colourOf(dust, new THREE.Color(1, 1, 1)),
  };
  const stick = outfits.includes('nomad') ? await tex('u31_stick.png', true) : null;
  if (stick) props.nomadStaff = staffGeometry();
  const [shieldT, drumT, rattleT] = await Promise.all([tex('t5_suede_c.jpg', true, 512), tex('u5_drum.png', true), tex('u5_rattle.png', true)]);
  for (const t of [drumT, rattleT]) t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  const faceTex: Record<string, THREE.Texture> = {};
  if (TRIBE_LOOKS) props.shieldBison = bake(makeBisonShield());
  // (Each its own copy: a prop's shape carries the tribes of the people holding it.)
  await Promise.all(TRIBE_FACES.filter((f) => outfits.includes(f.outfit)).map(async (f) => {
    props[f.name] = f.shield ? shieldFace(BISON_SHIELD_R) : drum.face.clone();
    faceTex[f.name] = await tex(f.file, true);
  }));
  return { props, propTex: { ...faceTex, ...(stick ? { nomadStaff: stick } : {}), shieldFace: shieldT, drumFace: drumT, rattle: rattleT, signs: signTexture() } };
}

/** Step 108: the four tribes' signs side by side (white, the shape in red), drawn once. */
export function signTexture(): THREE.Texture {
  const S = 256, c = new OffscreenCanvas(S * 4, S), g = c.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, S * 4, S);
  g.fillStyle = g.strokeStyle = '#fff';
  g.lineCap = g.lineJoin = 'round';
  TRIBE_SIGNS.forEach((shapes, t) => {
    g.setTransform(S / 124, 0, 0, S / 124, t * S + (12 * S) / 124, (12 * S) / 124);
    for (const s of shapes) {
      if (s.w) { g.lineWidth = s.w; g.stroke(new Path2D(s.d)); } else g.fill(new Path2D(s.d), 'evenodd');
    }
  });
  const t = new THREE.Texture(c as any);
  t.colorSpace = THREE.NoColorSpace;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

// ---------------------------------------------------------------- shader pieces

const rotQ = (q: N, v: N): N => {
  const t = cross(q.xyz, v).mul(2);
  return v.add(t.mul(q.w)).add(cross(q.xyz, t));
};
/** a after b (quaternions). */
const qMul = (a: N, b: N): N => vec4(a.w.mul(b.xyz).add(b.w.mul(a.xyz)).add(cross(a.xyz, b.xyz)), a.w.mul(b.w).sub(dot(a.xyz, b.xyz)));
const nlerp = (a: N, b: N, t: N): N => {
  const s = step(float(0), dot(a, b)).mul(2).sub(1); // the shorter way round
  const q = mix(a, b.mul(s), t);
  return q.div(max(float(1e-6), dot(q, q).sqrt()));
};

/** Instance layout (16 floats): feet xyz + scale | frame quaternion | slot, tribe, skin tint, fade | hair darkness, hover flag + 2 x the Mist Veil (over 1: War Fever, over 2: a shadow, over 3: light, over 5: Wasting Fever) in 50ths, sway x, z. */
const INST_STRIDE = 16;
const INST = ['iP', 'iQ', 'iS', 'iL'] as const;

/** Step 58: people with a pose history (for dead blending), and what a job holds (floats). */
export const HIST_CAP = 1024;
const JOB_FLOATS = 20;
/** Step 150: people drawn from a ragdoll's pose at once (falling, lying or getting up). */
export const TUMBLE_CAP = 256;
/**
 * The bone pass: per person (slot), each column's turn and shift, blended from two clips (each between two frames).
 * Jobs: (rowA0, rowA1, fracA, restRow), (rowB0, rowB1, fracB, weight B), (history, seconds since a switch, the
 * switch's length, 1 on the frame of a switch), (the head's turn to the left, down, and to its left side; -), (the ground's rise per metre to the left, ahead; the hips' drop, m; -).
 * Step 150: after the jobs in the same buffer come the ragdolls' poses (tumble.ts, 2 vec4 a bone: the turn; the joint and 1 + its
 * person's slot), written over the clips' by a second pass.
 *
 * Step 58 (Elliott: switching between animations super smooth): dead blending. Each person keeps their last two
 * output poses (by a history index that stays theirs). When their clips switch in a way a cross-fade can't hide (a
 * clip that was showing is gone or jumps, the weight leaps), the pass takes the pose they had a moment ago and its
 * motion, carries that motion on while it dies away, and fades from it to the new clips over the switch's length. Any
 * move can cut into any other without a pop.
 */
function boneCompute(a: PeopleAssets, neck: number, head: number, above: ReadonlySet<number>, legs: readonly (readonly number[])[]): { jobs: THREE.StorageBufferAttribute; count: N; node: N; fallen: N; read: N; dt: N } {
  const COLS = a.cols;
  const jobs = new THREE.StorageBufferAttribute(new Float32Array(PEOPLE_CAP * JOB_FLOATS + TUMBLE_CAP * COLS * 8), 4);
  const hist = (): THREE.StorageBufferAttribute => new THREE.StorageBufferAttribute(new Float32Array(HIST_CAP * COLS * 2 * 4), 4);
  const Hlast = storage(hist(), 'vec4', HIST_CAP * COLS * 2), Hprev = storage(hist(), 'vec4', HIST_CAP * COLS * 2);
  const Hfrom = storage(hist(), 'vec4', HIST_CAP * COLS * 2), Hvel = storage(hist(), 'vec4', HIST_CAP * COLS * 2);
  const dtU = uniform(1 / 60);
  const out = new THREE.StorageBufferAttribute(new Float32Array(PEOPLE_CAP * COLS * 2 * 4), 4);
  const J = storage(jobs, 'vec4', PEOPLE_CAP * 5 + TUMBLE_CAP * COLS * 2).toReadOnly();
  const O = storage(out, 'vec4', PEOPLE_CAP * COLS * 2);
  const read = storage(out, 'vec4', PEOPLE_CAP * COLS * 2).toReadOnly();
  const count = uniform(0);
  const T = a.boneTex;
  const node = Fn(() => {
    const i = int(instanceIndex);
    If(float(i).lessThan(count), () => {
      const ja = J.element(i.mul(5)), jb = J.element(i.mul(5).add(1)), jh = J.element(i.mul(5).add(2)), jl = J.element(i.mul(5).add(3)), js = J.element(i.mul(5).add(4));
      const a0 = int(ja.x), a1 = int(ja.y), fa = ja.z, rr = int(ja.w), b0 = int(jb.x), b1 = int(jb.y), fb = jb.z, w = jb.w;
      const h = int(jh.x), since = jh.y, dur = jh.z, trig = jh.w;
      const hasH = h.greaterThanEqual(0);
      const hb = max(h, int(0)).mul(COLS * 2);
      // The fade from the old motion: 0 at the switch, 1 when done (smootherstep); none without a history.
      const k = clamp(since.div(max(dur, float(1e-3))), 0, 1);
      const fadeW = select(hasH.and(since.lessThan(dur)), k.mul(k).mul(k).mul(k.mul(k.mul(6).sub(15)).add(10)), float(1));
      // How far the old motion carries on by now: v (1 - e^(-decay t)) / decay.
      const carry = float(1).sub(tsl.exp(since.mul(-DEAD_DECAY))).div(DEAD_DECAY);
      // Step 116: the look: about the up axis, then nodding, then to the side; a third from the neck, the rest from the head.
      const looking = jl.xyz.abs().dot(vec3(1)).greaterThan(0.001);
      const turn = (s: number): N => {
        const h = jl.xyz.mul(s / 2), y = vec4(0, sin(h.x), 0, tsl.cos(h.x)), n = vec4(sin(h.y), 0, 0, tsl.cos(h.y)), l = vec4(0, 0, sin(h.z), tsl.cos(h.z));
        return qMul(qMul(y, n), l).toVar();
      };
      const rNeck = turn(0.35), rHead = turn(0.65);
      const pNeck = vec3(0).toVar();
      // Step 117: the feet on a slope: every other column comes down with the hips; the legs are bent after the loop.
      const slope = js.xyz.abs().dot(vec3(1)).greaterThan(0.001);
      const legQ = new Map<number, N>(), legP = new Map<number, N>(), legCols = new Set(legs.flat());
      const write = (c: number, q: N, p: N): void => {
        const rest = textureLoad(T, ivec2(rr.mod(BONE_FOLD).mul(COLS * 2).add(c * 2 + 1), rr.div(BONE_FOLD))).xyz;
        const o = i.mul(COLS * 2).add(c * 2);
        O.element(o).assign(q);
        O.element(o.add(1)).assign(vec4(p.sub(rotQ(q, rest)), 0));
      };
      for (let c = 0; c < COLS; c++) {
        const ld = (r: N, k: number): N => textureLoad(T, ivec2(r.mod(BONE_FOLD).mul(COLS * 2).add(c * 2 + k), r.div(BONE_FOLD)));
        const qa = nlerp(ld(a0, 0), ld(a1, 0), fa), qb = nlerp(ld(b0, 0), ld(b1, 0), fb);
        const q = nlerp(qa, qb, w).toVar();
        const pa = mix(ld(a0, 1).xyz, ld(a1, 1).xyz, fa), pb = mix(ld(b0, 1).xyz, ld(b1, 1).xyz, fb);
        const p = mix(pa, pb, w).toVar();
        If(hasH, () => {
          const iq = hb.add(c * 2), ip = iq.add(1);
          const lastQ = Hlast.element(iq), lastP = Hlast.element(ip);
          // A switch: the pose they had and how it was moving (the last two frames) become the fade's start.
          If(trig.greaterThan(0.5), () => {
            const prevQ = Hprev.element(iq), prevP = Hprev.element(ip);
            const sgn = step(float(0), dot(lastQ, prevQ)).mul(2).sub(1);
            const pq = prevQ.mul(sgn);
            // last * conj(prev): the turn over one frame, as a rotation vector (2 x its axis part, the short way).
            const dq = vec4(
              lastQ.w.mul(pq.xyz.negate()).add(pq.w.mul(lastQ.xyz)).add(cross(lastQ.xyz, pq.xyz.negate())),
              lastQ.w.mul(pq.w).add(dot(lastQ.xyz, pq.xyz)),
            );
            const dsg = step(float(0), dq.w).mul(2).sub(1);
            const av = dq.xyz.mul(dsg).mul(2).div(max(dtU, float(1e-3)));
            Hfrom.element(iq).assign(lastQ);
            Hfrom.element(ip).assign(lastP);
            Hvel.element(iq).assign(vec4(av, 0));
            Hvel.element(ip).assign(vec4(lastP.xyz.sub(prevP.xyz).div(max(dtU, float(1e-3))), 0));
          });
          If(fadeW.lessThan(1), () => {
            const fq = Hfrom.element(iq), fp = Hfrom.element(ip);
            // The old pose carried on by its own motion (a small, clamped turn), then faded into the new clips.
            let r = Hvel.element(iq).xyz.mul(carry);
            const rl = dot(r, r).sqrt();
            r = r.mul(min(float(1), float(DEAD_MAX_TURN).div(max(rl, float(1e-6)))));
            const ra = min(rl, float(DEAD_MAX_TURN)).mul(0.5);
            const rq = vec4(r.div(max(rl, float(1e-6))).mul(sin(ra)), tsl.cos(ra));
            const eq = vec4(
              rq.w.mul(fq.xyz).add(fq.w.mul(rq.xyz)).add(cross(rq.xyz, fq.xyz)),
              rq.w.mul(fq.w).sub(dot(rq.xyz, fq.xyz)),
            );
            const ep = fp.xyz.add(Hvel.element(ip).xyz.mul(carry));
            q.assign(nlerp(eq, q, fadeW));
            p.assign(mix(ep, p, fadeW));
          });
          Hprev.element(iq).assign(lastQ);
          Hprev.element(ip).assign(lastP);
          Hlast.element(iq).assign(q);
          Hlast.element(ip).assign(vec4(p, 0));
        });
        if (above.has(c)) {
          // (After the history: what a switch fades from is the clips' own pose.)
          if (c === neck) pNeck.assign(p);
          If(looking, () => {
            q.assign(qMul(rNeck, q));
            p.assign(pNeck.add(rotQ(rNeck, p.sub(pNeck))));
            if (c === head) q.assign(qMul(rHead, q));
          });
        }
        p.y.addAssign(js.z);
        if (legCols.has(c)) {
          legQ.set(c, q);
          legP.set(c, p);
        } else write(c, q, p);
      }
      If(slope, () => {
        // The turn that takes direction a to b.
        const fromTo = (a: N, b: N): N => {
          const q = vec4(cross(a, b), dot(a, b).add(1));
          return q.div(max(dot(q, q).sqrt(), float(1e-5)));
        };
        const tilt = fromTo(vec3(0, 1, 0), vec3(js.x.negate(), 1, js.y.negate()).normalize()).toVar();
        for (const [ct, cc, cf, cb] of legs) {
          const H = legP.get(ct), K = legP.get(cc), F = legP.get(cf), B = legP.get(cb);
          // The foot goes to the ground's height under it (its lift above the ground kept).
          const to = vec3(F.x, F.y.sub(js.z).add(F.x.mul(js.x)).add(F.z.mul(js.y)), F.z).toVar();
          const thigh = K.sub(H).toVar(), shin = F.sub(K).toVar();
          const l1 = thigh.length().toVar(), l2 = shin.length().toVar();
          const line = to.sub(H).toVar(), far = line.length().toVar();
          const d = min(far, l1.add(l2).mul(0.998)).toVar();
          const dir = line.div(max(far, float(1e-4))).toVar();
          // The knee stays on the side it was, a little forward if the leg was straight.
          const bend = thigh.sub(dir.mul(dot(thigh, dir))).add(vec3(0, 0, 0.01)).toVar();
          const pole = bend.sub(dir.mul(dot(bend, dir))).normalize();
          const a = l1.mul(l1).sub(l2.mul(l2)).add(d.mul(d)).div(d.mul(2)).toVar();
          const knee = H.add(dir.mul(a)).add(pole.mul(max(l1.mul(l1).sub(a.mul(a)), float(0)).sqrt())).toVar();
          const ankle = H.add(dir.mul(d)).toVar();
          legQ.get(ct).assign(qMul(fromTo(thigh.div(l1), knee.sub(H).normalize()), legQ.get(ct)));
          legQ.get(cc).assign(qMul(fromTo(shin.div(l2), ankle.sub(knee).normalize()), legQ.get(cc)));
          legQ.get(cf).assign(qMul(tilt, legQ.get(cf)));
          legQ.get(cb).assign(qMul(tilt, legQ.get(cb)));
          const toe = rotQ(tilt, B.sub(F)).toVar();
          K.assign(knee);
          F.assign(ankle);
          B.assign(ankle.add(toe));
        }
      });
      for (const c of legCols) write(c, legQ.get(c), legP.get(c));
    });
  })().compute(PEOPLE_CAP);
  // Step 150: then the ragdolls' bones over the clips', one a thread (its own small pass: the one above is near the size
  // that software GPUs can build). They go into the history too, so getting up fades into the clips like any switch.
  const fallen = Fn(() => {
    const k = int(instanceIndex), o = k.mul(2).add(PEOPLE_CAP * 5);
    const q = J.element(o).toVar(), p = J.element(o.add(1)).toVar();
    If(p.w.greaterThan(0.5), () => {
      const i = int(p.w).sub(1), c = k.mod(COLS);
      const rr = int(J.element(i.mul(5)).w), h = int(J.element(i.mul(5).add(2)).x);
      const rest = textureLoad(T, ivec2(rr.mod(BONE_FOLD).mul(COLS * 2).add(c.mul(2)).add(1), rr.div(BONE_FOLD))).xyz;
      const to = i.mul(COLS).add(c).mul(2);
      O.element(to).assign(q);
      O.element(to.add(1)).assign(vec4(p.xyz.sub(rotQ(q, rest)), 0));
      If(h.greaterThanEqual(0), () => {
        const at = h.mul(COLS).add(c).mul(2);
        Hlast.element(at).assign(q);
        Hlast.element(at.add(1)).assign(vec4(p.xyz, 0));
      });
    });
  })().compute(TUMBLE_CAP * COLS);
  return { jobs, count, node, fallen, read, dt: dtU };
}

const LUM = vec3(0.2126, 0.7152, 0.0722);
/** The madder red the clothes are painted in (the Bison's dye before step 108 made the dyes brighter). */
const MADDER = new THREE.Color('#9e2f24');
const MADDER_LUM = 0.2126 * MADDER.r + 0.7152 * MADDER.g + 0.0722 * MADDER.b;
const tribeLights = fixedArray(TRIBE_LIGHT.map((c) => new THREE.Color(...c)), 'color');
const dyes = fixedArray(TRIBE_DYES.map((h) => new THREE.Color(h)), 'color');
/**
 * Tribe colours: the clothes are painted in madder red. Only pixels in the red hue band (red the largest by far, green
 * close to blue) take the tribe's dye at the same brightness (step 108: the Bison's too, its dye is brighter than the
 * paint). Brown hide, turquoise, bone: untouched. on = 0: left as painted (the Spiritcallers' own art).
 */
function recolour(c: N, tribe: N, on: N = float(1)): N {
  const mx = max(c.x, max(c.y, c.z)), mn = min(c.x, min(c.y, c.z));
  const sat = mx.sub(mn).div(max(mx, float(1e-4)));
  const hue = c.y.sub(c.z).abs().div(max(c.x.sub(mn), float(1e-4)));
  const red = step(c.y.max(c.z), c.x);
  const w = smoothstep(0.42, 0.6, sat).mul(smoothstep(0.3, 0.14, hue)).mul(red).mul(on);
  return mix(c, dyed(c, tribe), w);
}
/** The tribe's dye at this paint's brightness. */
const dyed = (c: N, tribe: N): N => dyes.element(int(tribe.add(0.5))).mul(dot(c, LUM).div(MADDER_LUM)).min(vec3(4));
/** Step 108: the red war paint on the Emberthrower's skin takes the tribe's dye (skin is reddish too: only pixels far
 *  redder than any skin). */
const warPaint = (c: N, tribe: N): N => mix(c, dyed(c, tribe).mul(1.25), smoothstep(4.5, 8, c.x.div(max(c.y.max(c.z), float(0.004)))));

/** The smaller of two, rounded where they meet (over k metres): nothing leaning on it ever jumps. */
function softMin(a: N, b: N, k: number): N {
  const q = max(float(k).sub(a.sub(b).abs()), 0).div(k);
  return min(a, b).sub(q.mul(q).mul(k * 0.25));
}
/**
 * Hanging cloth in the person's frame (Y up, facing +Z). It hangs from where it is fixed instead of turning with the
 * hips and spine at every step, leans by `lean` (sway.ts) for the h metres it hangs free, breathes a little, and rests
 * softly against the legs. Every term is smooth in time: no hard limits, and the ripple's clock runs evenly.
 */
function swung(p0: N, rest: N, sw: N, lean: N, phase: N, t: N, C: { legs: N[]; chest: N; hips: N; up: N }, shield: { c: N; n: N; r: number } | null): N {
  const p = p0.toVar(), h = sw.abs().toVar();
  If(h.greaterThan(0.002), () => {
    // The cloak (marked below zero) hangs from the shoulders at their back; the sash and kilt from the hips.
    const cloak = step(sw, -0.0005).toVar();
    const away = select(cloak.greaterThan(0.5), float(-1), float(1)).toVar();
    // Where it would hang with its fixing only carried along, not turned (as long as they are upright).
    const hang = rest.add(mix(C.hips, mix(C.chest, C.hips, smoothstep(0.1, 0.9, h).mul(0.4)), cloak));
    const loose = smoothstep(0.02, 0.5, h).mul(smoothstep(0.55, 0.9, C.up)).toVar();
    p.assign(mix(p, hang, loose.mul(mix(float(0.5), float(0.9), cloak))));
    const reach = h.mul(h.add(0.1)).div(h.add(0.35)).mul(1.2);
    // Two slow waves running down the cloth.
    const wave = sin(t.mul(1.5).add(phase).sub(h.mul(2.6)).add(rest.x.mul(3))).mul(0.018).add(sin(t.mul(0.9).add(phase.mul(1.7)).sub(h.mul(1.8))).mul(0.014));
    const dx = lean.x.mul(reach).mul(0.6).add(wave.mul(reach).mul(0.6)), dz = lean.y.mul(mix(float(0.7), float(1), cloak)).mul(reach).add(wave.mul(reach));
    p.assign(p.add(vec3(dx, dx.mul(dx).add(dz.mul(dz)).div(h.mul(2).add(0.2)).min(h.mul(0.4)), dz)));
    // Rounded rests against the hips, knees, shins and feet: the cloth lies over them, wide and soft.
    let z: N = p.z.mul(away);
    const ease = smoothstep(0.02, 0.35, h);
    // A leg only pushes the cloth about as far as it already trails: a first stride lifts it, it does not kick it out.
    const most = lean.y.mul(away).max(0).mul(0.8).add(0.36);
    for (const [k, c] of C.legs.entries()) {
      const r = k % 4 < 2 ? 0.1 : 0.075;
      const x = p.x.sub(c.x), y = p.y.sub(c.y);
      const limit = softMin(c.z.mul(away), most, 0.14).add(r).sub(x.mul(x).mul(1.8)).sub(y.mul(y).mul(mix(float(0.5), float(1.3), smoothstep(-0.15, 0.15, y))));
      z = softMin(z.negate(), limit.negate(), 0.14).negate();
    }
    p.z.assign(mix(p.z, z.mul(away), ease));
  });
  // Loose cloth stays behind the shield: whatever comes through its hide is laid back against it.
  if (shield) If(h.greaterThan(0.0005), () => {
    const v = p.sub(shield.c), d = dot(v, shield.n), off = v.sub(shield.n.mul(d)).length();
    const through = max(d.add(0.03), 0).mul(step(d, 0.4)).mul(smoothstep(shield.r * 1.25, shield.r * 0.98, off));
    p.assign(p.sub(shield.n.mul(through)));
  });
  return p;
}

/** What swinging cloth hangs from and keeps clear of: the leg joints, pelvis and chest (column, rest place), and the shield (its arm's column; its middle,
 *  the way it faces and its radius, at rest). */
interface Cloth { legs: { col: number; rest: THREE.Vector3 }[]; clock: N; shield: { col: number; at: THREE.Vector3; out: THREE.Vector3; r: number } | null }

interface Skinned { pos: N; nrm: N; fade: N; tribe: N; tint: N; hair: N; hl: N; veil: N; drain: N }
/** The shared vertex part: skin from the bone pass, scale, turn onto the planet, stand on the feet. */
function skinned(read: N, cols: number, cloth: Cloth | null = null): Skinned {
  const iP = attribute('iP', 'vec4'), iQ = attribute('iQ', 'vec4'), iS = attribute('iS', 'vec4'), iL = attribute('iL', 'vec4');
  const pI = attribute('pI', 'vec4'), pW = attribute('pW', 'vec4');
  const vN = varying(vec3(0, 1, 0), 'vPeopleN');
  // Hair darkness and (step 22) the hover flag share one varying.
  // (Step 159: with how far a Mist Veil has closed round them.)
  const mist = floor(iL.y.add(0.01).div(2));
  const hv = varying(vec3(iL.x, iL.y.sub(mist.mul(2)), mist.div(50)), 'vPeopleHair');
  const pos = Fn(() => {
    const base = int(iS.x).mul(cols * 2);
    let p: N = vec3(0), n: N = vec3(0);
    for (const k of ['x', 'y', 'z', 'w'] as const) {
      const o = base.add(int(pI[k].add(0.5)).mul(2));
      const q = read.element(o), t = read.element(o.add(1)).xyz;
      p = p.add(rotQ(q, positionGeometry).add(t).mul(pW[k]));
      n = n.add(rotQ(q, normalGeometry).mul(pW[k]));
    }
    if (cloth) {
      const at = (col: number, r: THREE.Vector3): N => { const o = base.add(col * 2); return rotQ(read.element(o), vec3(r.x, r.y, r.z)).add(read.element(o.add(1)).xyz); };
      const S = cloth.shield;
      const c = S && at(S.col, S.at);
      const J = cloth.legs.map((l) => at(l.col, l.rest).toVar());
      const moved = (k: number): N => J[k].sub(vec3(cloth.legs[k].rest.x, cloth.legs[k].rest.y, cloth.legs[k].rest.z));
      const legs = [0, 3].flatMap((l) => [mix(J[l], J[l + 1], 0.5), J[l + 1], mix(J[l + 1], J[l + 2], 0.55), J[l + 2]]);
      const up = rotQ(read.element(base.add(cloth.legs[7].col * 2)), vec3(0, 1, 0)).y;
      p = swung(p, positionGeometry, attribute('sw', 'float'), iL.zw, iL.x.mul(37), cloth.clock, { legs, chest: moved(7), hips: moved(6), up }, S && { c, n: at(S.col, S.at.clone().add(S.out)).sub(c), r: S.r });
    }
    const wn = rotQ(iQ, n).normalize();
    vN.assign(wn);
    normalLocal.assign(wn);
    return iP.xyz.add(rotQ(iQ, p.mul(iP.w)));
  })();
  const tint: N = varying(iS.z, 'vPeopleTint');
  return { pos, nrm: vN, fade: varying(iS.w, 'vPeopleFade'), tribe: varying(iS.y, 'vPeopleTribe'), tint: tint.mod(2), drain: floor(tint.div(2)).div(DRAIN_STEPS), hair: hv.x, hl: hv.y, veil: hv.z };
}
/** Step 178: how sick they look (0..1): the part of the number over 5. */
/** Spirit Step: the stars that cling to someone who has been in the water, sliding down off them. */
function starlit(k: N): N {
  const p = positionGeometry.mul(26).add(vec3(0, time.mul(9), 0)), id = p.floor(), h = sin(dot(id, vec3(127.1, 311.7, 74.7))).mul(43758.5).fract(), d = p.fract().sub(0.5).length(), c = lookColour(STEP_LOOK.starColour);
  return vec3(c.r, c.g, c.b).mul(smoothstep(0.42, 0.05, d)).mul(smoothstep(0.93, 0.97, h)).mul(lookNum(STEP_LOOK, 'bodyStars')).mul(k);
}
function sickly(mist: N): N {
  return max(float(0), mist.sub(5.005)).min(float(1)).mul(step(mist, 6.005));
}
/**
 * Wasting Fever's veins: dark, branching, on their skin only; they creep out from the heart as it takes hold and draw
 * back as it leaves them. (Worked out only for the sick.)
 */
function feverVeins(mist: N): N {
  return Fn(() => {
    const k = sickly(mist).toVar(), out = float(0).toVar();
    If(k.greaterThan(0.01), () => {
      const P = positionGeometry, d = vec3(P.x.mul(0.85), P.y.sub(1.3), P.z).length(), bend = mx_noise_float(P.mul(14)).mul(0.35).toVar(), Q = P.mul(vec3(1.15, 0.75, 1.15));
      const a = abs(mx_noise_float(Q.mul(17).add(bend))).toVar(), b = abs(mx_noise_float(Q.mul(39).add(bend.mul(2)).add(5)));
      const line = max(smoothstep(0.075, 0.012, a), smoothstep(0.075, 0.01, b).mul(smoothstep(0.42, 0.06, a)).mul(0.7));
      out.assign(line.mul(smoothstep(k.mul(1.5), k.mul(1.5).sub(0.35), d.add(bend.mul(0.2)))));
    });
    return out;
  })();
}
/** The tribes' colours as light. */
const CALL_SIGN_COLOURS = ['#ff4a2c', '#3f8cff', '#2fe08a', '#ffb81c'];
/**
 * Call of Kin: over 6, one of those called: signs in her tribe's colour (a whole number for each) spread over the body from
 * the heart, then fade (callFx.ts calledGlow). Bands of peaks, dots and lines round limbs and body, on the body at rest.
 */
function calledSigns(mist: N, rim: N): N {
  const c = max(float(0), mist.sub(6.005)).toVar(), who = c.floor(), a = c.sub(who).sub(0.015).div(0.96).toVar(), P = positionGeometry;
  const reach = a.div(0.7).min(1).mul(1.75), d = vec3(P.x.mul(0.9), P.y.sub(1.28), P.z).length();
  const lit = smoothstep(reach, reach.sub(0.3), d), edge = smoothstep(0.24, 0, abs(d.sub(reach))).mul(smoothstep(0.72, 0.6, a));
  const row = P.y.mul(6.5), at = row.fract(), kind = row.floor().mod(3), w = P.x.add(P.z.mul(0.8)).mul(9);
  const peak = abs(w.fract().sub(0.5)).mul(2), zig = smoothstep(0.17, 0.07, abs(at.sub(0.3).sub(peak.mul(0.4))));
  const dots = smoothstep(0.24, 0.14, vec3(w.fract().sub(0.5), at.sub(0.5), 0).length()), line = smoothstep(0.1, 0.04, abs(at.sub(0.5)));
  const sign = max(select(kind.lessThan(0.5), zig, select(kind.lessThan(1.5), dots, line)), smoothstep(0.06, 0.02, at));
  const [q, r, s, t] = CALL_SIGN_COLOURS.map((h) => { const k = lookColour(h); return vec3(k.r, k.g, k.b); });
  const col = select(who.lessThan(0.5), q, select(who.lessThan(1.5), r, select(who.lessThan(2.5), s, t))), g = lookColour(CALL_LOOK.goldColour);
  const beat = sin(time.mul(5.5)).mul(0.15).add(0.9), left = smoothstep(1, 0.72, a);
  return col.mul(sign.mul(0.55).add(rim.mul(0.12))).mul(lit).mul(beat).add(vec3(g.r, g.g, g.b).mul(edge.mul(0.55).add(smoothstep(0.32, 0, d).mul(0.3)))).mul(left).mul(step(float(6.005), mist));
}
/** War Fever's heartbeat (0..1) and how bright its own light is (warFx.ts: less by night). */
export const warBeat = uniform(0), warLight = uniform(1);
/** War Fever: 1.005 to 2.005 (warRun.ts paintAt): how far the paint has drawn itself on, how far it has cooled. */
function warOf(mist: N): { on: N; drawn: N; cool: N } {
  const k = max(float(0), mist.sub(1.005)).min(float(1)).mul(step(mist, 2.006));
  return { on: step(float(0.004), k), drawn: k.mul(2).min(1), cool: k.sub(0.5).mul(2).clamp(0, 1) };
}
/**
 * War paint, each tribe's own (x: where it is, y: the burning line where it is being drawn): Bison broad bars, Lion claw
 * marks, Serpent winding bands with scales between, Owl feathers. On the body at rest, daubed by hand, from the heart out.
 */
function warPaintOn(mist: N, tribe: N, cloth: N): N {
  return Fn(() => {
    const W = warOf(mist), P = positionGeometry, ax = abs(P.x), wob = sin(P.x.mul(31).add(P.y.mul(23))).mul(sin(P.z.mul(37).sub(P.y.mul(17)))).toVar();
    const reach = W.drawn.mul(1.85), d = vec3(P.x, P.y.sub(1.25), P.z).length().add(wob.mul(0.03)).toVar(), has = smoothstep(reach, reach.sub(0.14), d), lip = smoothstep(0.16, 0, abs(d.sub(reach))).mul(step(W.drawn, 0.995));
    const along = P.y.add(ax.mul(0.55)).toVar(), who = floor(tribe.add(0.5)), sign = float(0).toVar();
    const stroke = (x: N, w: number): N => smoothstep(w, w * 0.55, abs(x).add(wob.mul(w * 0.35)));
    If(who.lessThan(0.5), () => {
      const row = P.y.sub(ax.mul(0.75)).mul(8.5), g = row.fract().sub(0.5);
      sign.assign(max(stroke(g, 0.15).mul(smoothstep(0.018, 0.03, ax)), stroke(ax, 0.011).mul(step(1.5, P.y))));
    }).ElseIf(who.lessThan(1.5), () => {
      const u = along.mul(3.1).add(P.z.mul(1.2)), v = P.y.sub(ax.mul(1.4)).mul(2.6), g = u.fract(), n = g.mul(5).fract().sub(0.5);
      const taper = abs(v.fract().sub(0.5)).mul(2);
      sign.assign(stroke(n, 0.24).mul(step(g, 0.6)).mul(smoothstep(0.92, 0.6, taper.add(g.mul(0.3)))));
    }).ElseIf(who.lessThan(2.5), () => {
      const y = P.y.mul(6.2).add(sin(ax.mul(26).add(P.z.mul(12))).mul(0.3)), g = y.fract().sub(0.5), c = vec2(ax.mul(26).fract().sub(0.5), g.add(0.5).fract().sub(0.5));
      sign.assign(max(stroke(g, 0.11), smoothstep(0.21, 0.13, c.length())));
    }).Else(() => {
      const row = P.y.mul(7.5), r = row.floor(), x = ax.add(P.z.mul(0.5)).mul(11).add(r.mod(2).mul(0.5)), q = vec2(x.fract().sub(0.5), row.fract().sub(0.15)), l = q.length();
      sign.assign(max(stroke(l.sub(0.42), 0.075), stroke(q.x, 0.05).mul(step(l, 0.42))).mul(step(0, q.y.add(0.15))));
    });
    // (On cloth and hide only over the chest and back; the rest is on their skin. Thin and broken, as a hand leaves it.)
    const chest = smoothstep(0.98, 1.08, P.y).mul(smoothstep(1.56, 1.48, P.y)).mul(smoothstep(0.26, 0.2, ax)), dry = smoothstep(-0.55, 0.35, sin(P.x.mul(97).add(P.y.mul(61))).mul(sin(P.z.mul(83).sub(P.y.mul(113)))));
    return vec2(sign.mul(has).mul(mix(float(1), chest, cloth)).mul(dry.mul(0.45).add(0.55)), lip.mul(has.add(0.35)).mul(mix(float(1), 0.35, cloth)));
  })().mul(warOf(mist).on);
}
/** How far a Mist Veil covers them (0..1). */
const veilOf = (mist: N): N => max(float(0), mist).mul(step(mist, 1.005));
/** Below 0, she who casts it: her own face goes into the mist behind her hand (0..-1). */
const faceGone = (mist: N): N => max(float(0), mist.negate()).mul(step(-1.01, mist)).mul(smoothstep(1.4, 1.56, positionGeometry.y));
/** Sky Spear: below -1.01, how strongly the lightning is in them (0..1). */
const zapOf = (mist: N): N => max(float(0), mist.negate().sub(1.015)).min(float(1));
/** What they wear is all but burnt out of sight by that light, so that one sees the bones of the body in it. */
const worn = (mist: N): N => interleavedGradientNoise(screenCoordinate.xy).greaterThanEqual(zapOf(mist).mul(0.88));
/** Their bones (0..1), seen through them: along the middle of each limb, thicker at the joints; ribs, spine, hips and skull. */
function bonesOf(n: N): N {
  const P = positionGeometry, ax = abs(P.x), y = P.y, mid = abs(dot(n.normalize(), normalize(cameraPosition.sub(positionWorld)))), at = (v: number, w: number): N => smoothstep(w, 0, abs(y.sub(v)));
  const joint = at(0.5, 0.075).add(at(0.09, 0.06)).add(at(0.88, 0.06)).min(1), arm = smoothstep(0.17, 0.22, ax).mul(smoothstep(0.7, 0.8, y)), knuckle = smoothstep(0.35, 0.9, sin(ax.add(y).mul(42)));
  const limb = smoothstep(joint.mul(-0.16).add(0.86), 0.96, mid).mul(max(smoothstep(0.92, 0.86, y), arm.mul(knuckle.mul(0.35).add(0.75))));
  const body = smoothstep(0.92, 1.0, y).mul(smoothstep(1.52, 1.46, y)).mul(arm.oneMinus());
  const rib = smoothstep(0.1, 0.55, sin(y.sub(ax.mul(0.55)).mul(105))).mul(smoothstep(1.06, 1.12, y)).mul(smoothstep(1.44, 1.4, y)).mul(smoothstep(0.014, 0.03, ax)).mul(smoothstep(0.35, 0.7, mid));
  const spine = smoothstep(0.022, 0.012, ax).mul(smoothstep(-0.2, 0.4, sin(y.mul(150)))), hips = smoothstep(0.075, 0.03, abs(y.sub(0.97).sub(ax.mul(0.35)))).mul(smoothstep(0.17, 0.1, ax)), girdle = smoothstep(0.022, 0.01, abs(y.sub(1.45).add(ax.mul(0.12))));
  const skull = smoothstep(1.5, 1.53, y).mul(smoothstep(0.45, 0.75, mid)), eye = smoothstep(0.024, 0.017, vec2(ax.sub(0.034), y.sub(1.645)).length()), nose = smoothstep(0.014, 0.008, vec2(ax, y.sub(1.6).mul(0.7)).length()), teeth = smoothstep(0.02, 0.014, abs(y.sub(1.552))).mul(smoothstep(0.1, -0.3, sin(P.x.mul(420))));
  return max(limb, max(max(rib, max(spine, max(hips, girdle))).mul(body), skull.mul(max(eye, max(nose, teeth)).mul(step(0, P.z)).oneMinus()))).min(1);
}
/** Shadow Host (hostRun.ts shadeNow): 2.005 to 2.505 the dark still on one of them, from the feet up; from there on its
 *  own side's shadow (own), its eyes lighting. */
function hostOf(mist: N, body: boolean): { over: N; lip: N; own: N; eyes: N } {
  const s = max(float(0), mist.sub(2.005)).min(float(1)).mul(step(mist, 3.005)), d = s.mul(2).min(1), on = step(float(0.0005), s), own = step(float(0.505), s);
  if (!body) return { over: d, lip: float(0), own, eyes: s.sub(0.51).mul(2.1).clamp(0, 1) };
  const P = positionGeometry, y = P.y.add(mx_noise_float(P.mul(vec3(9, 3.5, 9))).mul(0.16)).sub(d.mul(2.35).sub(0.2));
  return { over: smoothstep(0.03, -0.03, y).max(own).mul(on), lip: smoothstep(0.05, 0, abs(y)).mul(on).mul(own.oneMinus()), own, eyes: s.sub(0.51).mul(2.1).clamp(0, 1) };
}
/** Their cloaks are torn to smoke at the hem: ragged holes that drift up and heal. */
function torn(mist: N): N {
  const P = positionGeometry, low = smoothstep(1.25, 0.25, P.y), n = mx_noise_float(P.mul(vec3(11, 5, 11)).add(vec3(0, time.mul(-1.6), time.mul(0.3)))).add(mx_noise_float(P.mul(vec3(30, 13, 30)).add(vec3(0, time.mul(-3.1), 7))).mul(0.45));
  return hostOf(mist, false).own.lessThan(0.5).or(n.lessThan(low.mul(-0.95).add(0.62)));
}
/** Step 159: someone under a Mist Veil: their colours wash out into the mist, most at the edges of the body. */
/** war: War Fever's paint (warPaintOn), dark under its own light; it stays as ash when it has cooled, and flakes off. */
/** flesh: where it is bare skin (0..1), which shows a fever's veins. */
/** Step 258: the spirit gone out of the dead: how far their colour has drained away (0..1), sent along with the skin's tint. */
const DRAIN_STEPS = 30;
export const packDrain = (tint: number, drain: number): number => tint + 2 * Math.round(Math.min(1, Math.max(0, drain)) * DRAIN_STEPS);
function drained(m: N, drain: N): void {
  const c: N = m.colorNode, grey = dot(c, vec3(0.3, 0.59, 0.11)).mul(vec3(0.72, 0.76, 0.84)).add(vec3(0.012, 0.013, 0.016));
  m.colorNode = mix(c, grey, drain.mul(0.88));
  if (m.emissiveNode) m.emissiveNode = (m.emissiveNode as N).mul(drain.oneMinus());
}
function veiled(col: N, mist: N, n: N | null, war: N | null = null, flesh: N | null = null): N {
  const veil = veilOf(mist);
  if (war) { const a = lookColour(WAR_LOOK.ashColour); col = mix(col, vec3(a.r, a.g, a.b), war.x.mul(0.85).mul(smoothstep(1, 0.86, warOf(mist).cool))); }
  // (Step 165: over 2, one of a Shadow Host as its own side sees it: sunk into the dark.)
  const sh = lookColour(HOST_LOOK.shadeColour);
  col = mix(col, vec3(sh.r, sh.g, sh.b), hostOf(mist, !!n).over.mul(lookNum(HOST_LOOK, 'shade')));
  // (Step 178: over 5, someone with the Wasting Fever: their colour drains to a sallow green.)
  const pale = lookColour(FEVER_LOOK.bodyColour);
  col = mix(col, vec3(pale.r, pale.g, pale.b).mul(dot(col, vec3(0.3, 0.59, 0.11)).mul(flesh ? mix(float(lookNum(FEVER_LOOK, 'bodyGain')), float(lookNum(FEVER_LOOK, 'fleshGain')), flesh) : float(lookNum(FEVER_LOOK, 'bodyGain'))).add(flesh ? flesh.mul(lookNum(FEVER_LOOK, 'fleshLift')).add(lookNum(FEVER_LOOK, 'bodyLift')) : float(lookNum(FEVER_LOOK, 'bodyLift')))), sickly(mist).mul(flesh ? mix(float(lookNum(FEVER_LOOK, 'body')), float(lookNum(FEVER_LOOK, 'flesh')), flesh) : float(lookNum(FEVER_LOOK, 'body'))));
  if (flesh) { const v = lookColour(FEVER_LOOK.veinColour); col = mix(col, vec3(v.r, v.g, v.b), feverVeins(mist).mul(flesh).mul(lookNum(FEVER_LOOK, 'veins'))); }
  // (Sky Spear's lightning in them: the flesh goes dark, so that the bones stand out.)
  col = mix(col, vec3(0.02, 0.012, 0.055), zapOf(mist).mul(0.93));
  const c = lookColour(VEIL_LOOK.ghostColour);
  const rim = n ? pow(float(1).sub(abs(dot(n.normalize(), normalize(cameraPosition.sub(positionWorld))))), float(1.4)) : float(0.4);
  // The mist climbs them from the feet up; under it their colours drain to silver, and mist drifts slowly inside them.
  const over = n ? mistOver(veil).max(faceGone(mist)) : veil, swirl = n ? mistSwirl() : float(0.5), grey = dot(col, vec3(0.3, 0.59, 0.11)).mul(0.8).add(0.12).add(n ? faceGone(mist).mul(0.22) : float(0));
  return mix(col, vec3(c.r, c.g, c.b).mul(grey.mul(1.1).add(swirl.mul(0.22)).add(rim.mul(0.2))), over.mul(rim.mul(lookNum(VEIL_LOOK, 'ghostRim')).add(lookNum(VEIL_LOOK, 'ghost'))).min(1));
}
/** How bright the mist's own light is (main: less by night, or it blazes). */
export const veilLight = uniform(1);
/** How far the mist of a Mist Veil covers this part of the body (at rest, so it does not swim as they move). */
function mistOver(veil: N): N {
  const y = positionGeometry.y.add(sin(positionGeometry.x.mul(13).add(time.mul(1.6))).mul(0.06)), top = veil.mul(2.3);
  return smoothstep(top, top.sub(0.45), y).mul(step(float(0.004), veil));
}
/** Under a Mist Veil one sees through them, most in the middle and least at the edges and where the mist inside is thick. */
function through(mist: N, n: N | null): N {
  const veil = veilOf(mist), look = normalize(cameraPosition.sub(positionWorld));
  const rim = n ? smoothstep(0.75, 0.25, abs(dot(n.normalize(), look))) : float(0), thick = n ? mistOver(veil).max(faceGone(mist).mul(1.3)) : veil;
  return thick.mul(rim.oneMinus()).mul(n ? mistSwirl().mul(-0.45).add(1.2) : float(1)).mul(lookNum(VEIL_LOOK, 'clear'));
}
/** As a cut-out in fine dots, where edges are not smoothed. */
const seenThrough = (mist: N, n: N | null): N => (ghosts.smooth ? float(1).greaterThan(0) : interleavedGradientNoise(screenCoordinate.xy).greaterThanEqual(through(mist, n)));
/** Where they are smoothed, by the smoothing itself (a part of each point's samples; the dots only blur its four steps). */
function ghostly(m: THREE.MeshStandardNodeMaterial, mist: N, n: N | null): void {
  // (Black as a hole: a shadow gives back nothing of the sky. As metal it shines in its own colour, which is none.)
  const dark = hostOf(mist, !!n).over;
  m.metalnessNode = m.metalnessNode ? max(m.metalnessNode as N, dark) : dark;
  if (!ghosts.smooth) return;
  const gone = through(mist, n), left = gone.oneMinus().add(interleavedGradientNoise(screenCoordinate.xy).sub(0.5).mul(0.25).mul(smoothstep(0, 0.1, gone))).clamp(0, 1);
  m.alphaToCoverage = true;
  m.opacityNode = m.opacityNode ? (m.opacityNode as N).mul(left) : left;
}
/** Mist turning slowly inside them (0..1). */
function mistSwirl(): N {
  const P = positionGeometry, a = sin(P.y.mul(5.2).sub(time.mul(0.9)).add(sin(P.x.mul(7).add(P.z.mul(5)).add(time.mul(0.6))).mul(1.7)));
  return a.mul(sin(P.x.mul(9).sub(P.y.mul(4)).add(time.mul(0.7)).add(a.mul(1.3)))).mul(0.5).add(0.5);
}
/** The silver light along the edges of someone under a Mist Veil, and in the line where it climbs them. */
function mistEdge(mist: N, rim: N): N {
  const veil = mist.mul(step(mist, 1.005)), c = lookColour(VEIL_LOOK.threadColour), top = veil.mul(2.3), line = smoothstep(0.16, 0, abs(top.sub(0.25).sub(positionGeometry.y))).mul(smoothstep(1, 0.9, veil));
  const inside = pow(mistSwirl(), float(3)).mul(0.22).add(0.03);
  return vec3(c.r, c.g, c.b).mul(pow(rim, float(2.2)).mul(mistSwirl().mul(0.5).add(0.75)).add(inside).mul(mistOver(veil)).add(line.mul(0.5))).mul(veilLight).mul(lookNum(VEIL_LOOK, 'ghostGlow')).mul(step(float(0.004), veil));
}
/** Step 164: the same number over 1 is War Fever (1 + how strong): their edges glow like coals, beating with the blood. */
/** What moves inside a shadow, and its eyes, and the thin cold line where the dark runs off one. */
function smoke(own: N): N {
  const P = positionGeometry, n = mx_noise_float(P.mul(vec3(6, 3, 6)).add(vec3(0, time.mul(-0.9), time.mul(0.2))));
  return mix(float(1), n.mul(1.5).add(0.95).clamp(0.12, 2.2), own);
}
function hostLights(H: { lip: N; own: N; eyes: N }): N {
  const P = positionGeometry, l = lookColour(HOST_LOOK.lightColour), w = lookColour(HOST_LOOK.coreColour), e = vec2(abs(P.x).sub(0.034), P.y.sub(1.645).sub(abs(P.x).sub(0.034).mul(0.35)).mul(1.9)).length(), front = step(0.02, P.z);
  const eye = smoothstep(0.024, 0.012, e).mul(front), round = smoothstep(0.08, 0, e).pow(2).mul(front).mul(0.09);
  return vec3(w.r, w.g, w.b).mul(eye).add(vec3(l.r, l.g, l.b).mul(round)).mul(H.eyes).mul(lookNum(HOST_LOOK, 'eyes')).mul(warLight.mul(0.5).add(0.5)).add(vec3(l.r, l.g, l.b).mul(H.lip.mul(0.5)));
}
function fevered(mist: N, n: N | null, war: N | null = null): N {
  const c = lookColour(WAR_LOOK.bodyColour), W = warOf(mist), k = W.drawn.mul(W.cool.oneMinus()), H = hostOf(mist, !!n), ember = step(float(4.004), mist), g = max(float(0), mist.sub(3.005).sub(ember)).min(float(1)).mul(step(mist, 5.005)), sk = lookColour(FEVER_LOOK.rimColour), l = lookColour(STEP_LOOK.lightColour), w = lookColour(STEP_LOOK.coreColour), l2 = lookColour(GATHER_LOOK.bodyColour), w2 = lookColour(GATHER_LOOK.coreColour), h = lookColour(HOST_LOOK.rimColour);
  const rim = n ? pow(float(1).sub(abs(dot(n.normalize(), normalize(cameraPosition.sub(positionWorld))))), float(1.7)) : float(0.35);
  const zg = lookColour(SPEAR_LOOK.glowColour), zc = lookColour(SPEAR_LOOK.coreColour);
  const beat = warBeat.mul(0.75).add(0.45), hot = lookColour(WAR_LOOK.paintColour), low = lookColour(WAR_LOOK.deepColour);
  return vec3(c.r, c.g, c.b).mul(k).mul(beat).mul(pow(rim, float(1.9)).mul(lookNum(WAR_LOOK, 'bodyRim')).add(lookNum(WAR_LOOK, 'body'))).mul(warLight)
    .add(war ? mix(vec3(hot.r, hot.g, hot.b), vec3(low.r, low.g, low.b), W.cool.mul(1.4).min(1)).mul(war.x.mul(beat).mul(W.cool.oneMinus()).mul(lookNum(WAR_LOOK, 'paint')).add(war.y.mul(lookNum(WAR_LOOK, 'paint') * 1.6))).mul(warLight.mul(0.6).add(0.4)) : vec3(0))
    .add(vec3(h.r, h.g, h.b).mul(H.over).mul(pow(rim, float(2.4)).mul(n ? smoke(H.own) : float(0.3))).mul(lookNum(HOST_LOOK, 'shadeRim'))).add(vec3(h.r, h.g, h.b).mul(H.over).mul(n ? smoke(H.own).pow(2) : pow(mx_noise_float(positionWorld.mul(3.2).add(vec3(0, time.mul(0.35), time.mul(0.5)))).mul(1.6).add(0.75).max(0.05), float(2)).mul(5)).mul(lookNum(HOST_LOOK, 'within')).mul(warLight)).add(n ? hostLights(H) : vec3(0))
    // (A Shadow Host's cold edges; step 166: and the light of those on a Spirit Step; over 4 in the ember of a Last Gathering.)
    .add(mix(vec3(l.r, l.g, l.b), vec3(l2.r, l2.g, l2.b), ember).mul(lookNum(STEP_LOOK, 'body')).add(mix(vec3(w.r, w.g, w.b), vec3(w2.r, w2.g, w2.b), ember).mul(rim).mul(lookNum(STEP_LOOK, 'bodyRim'))).add(starlit(ember.oneMinus())).mul(g).mul(mix(warLight.mul(0.8).add(0.2), float(1), ember)))
    // (step 178: the sick: a slow, unwell green at their edges, swelling and sinking like a shallow breath.)
    .add(vec3(sk.r, sk.g, sk.b).mul(sickly(mist)).mul(sin(time.mul(2.6)).mul(0.3).add(0.7)).mul(pow(rim, float(1.4)).mul(lookNum(FEVER_LOOK, 'bodyRim')).add(lookNum(FEVER_LOOK, 'bodyGlow'))))
    .add(n ? mix(vec3(zg.r, zg.g, zg.b).mul(pow(rim, float(2.2)).mul(0.5).add(0.05)), vec3(zc.r, zc.g, zc.b).mul(lookNum(SPEAR_LOOK, 'bones')), bonesOf(n)).mul(zapOf(mist)) : vec3(zg.r, zg.g, zg.b).mul(zapOf(mist)))
    .add(n ? calledSigns(mist, rim) : vec3(0)).add(n ? mistEdge(mist, rim) : vec3(0));
}
/** Dithered fade: f < 1.5 draws where noise < f; f >= 2 is the other half of a cross-fade (noise >= f - 2). */
function keep(f: N): N {
  const n = interleavedGradientNoise(screenCoordinate.xy);
  const k = mix(step(n, f), step(f.sub(2), n), step(1.5, f));
  return k.greaterThan(0.5);
}

// ---------------------------------------------------------------- the view

interface Batch {
  mesh: THREE.Mesh;
  geom: THREE.InstancedBufferGeometry;
  inst: THREE.InstancedInterleavedBuffer;
  n: number;
  tris: number;
}
/** tribe: whose each one is (only on the props that show it). */
interface PropBatch { mesh: THREE.InstancedMesh; n: number; tribe?: THREE.InstancedBufferAttribute; veil?: THREE.InstancedBufferAttribute }

/** The weapons that heat up under War Fever. */
const HOT = new Set(['axe', 'maul', 'sword', 'dagger']);

/** One person this frame, as KinView hands it over. */
/** The part of a person that says what pose they are drawn in. */
/** Somebody holding something: a clip's frame, or a ragdoll's pose. */
type Handed = Posed & { feet: THREE.Vector3; q: THREE.Quaternion; scale: number };
export type Posed = Pick<PeopleItem, 'sex' | 'clip' | 'frame' | 'frame1' | 'frac' | 'frameB1' | 'fracB' | 'drop'> & Partial<Pick<PeopleItem, 'clipB' | 'frameB' | 'blend' | 'body'>>;

/** a towards b by w, the short way (as the bone pass blends turns). */
function nlerpQ(a: THREE.Quaternion, b: THREE.Quaternion, w: number): THREE.Quaternion {
  const s = a.dot(b) < 0 ? -w : w, k = 1 - w;
  return a.set(a.x * k + b.x * s, a.y * k + b.y * s, a.z * k + b.z * s, a.w * k + b.w * s).normalize();
}

export interface PeopleItem {
  slot: number;
  /** Who it is (for what carries on from frame to frame: the swing of their clothes). */
  id?: number;
  /** In the view's frustum (false: only the shadow copy is drawn). */
  seen: boolean;
  sex: Sex;
  outfit: DrawOutfit;
  feet: THREE.Vector3;
  q: THREE.Quaternion;
  scale: number;
  tribe: number;
  tint: number;
  /** Step 258: how far the colour has drained out of the dead (0..1). */
  drain?: number;
  hair: number;
  /** 0..1 near detail (1 = fully near), and the hut-door fade. */
  near: number;
  fade: number;
  /** Step 159: how far a Mist Veil has closed round them (0..1); step 164: 1 + how strong War Fever is in them (1..2); step 165: 2 + how much a shadow they are (2..3); step 166: 3 + how much they are light, on a Spirit Step (3..4; 4..5 in a Last Gathering's ember); step 178: 5 + how sick the Wasting Fever has made them (5..6). */
  veil?: number;
  /** Clip rows (absolute texture rows) and the blend; the clip and frame used for props. */
  clip: string;
  frame: number;
  clipB: string;
  frameB: number;
  blend: number;
  /** Step 116: the next frame of each clip and how far towards it (what is held goes as smoothly as the hands). */
  frame1?: number;
  frac?: number;
  frameB1?: number;
  fracB?: number;
  /** Step 117: how far the hips are down on a slope (m, <= 0): what is held goes with them. */
  drop?: number;
  /** Step 150: the ragdoll's pose drawn in place of the clips (what is held goes with it). */
  body?: Float32Array;
  /** Step 207: thrown down or getting up in a fight: a Shade keeps its dagger in hand. */
  blade?: boolean;
  carry: boolean;
  /** Step 144: what it carries, picks up or puts down is a basket of food, not a log. */
  basket?: boolean;
  /** The Food web: a trader's load: a pole over the shoulder, a basket hanging from each end. */
  yoke?: boolean;
  /** A spear for fish in place of the clip's hammer. */
  spear?: boolean;
  /** Prop overrides: show the clip's own prop (work), the cord's far end (world). */
  workProp: boolean;
  dust: number;
  flame: number;
  /** Step 22: 1 when the mouse is over this person (the hover outline). */
  hl?: number;
  /** Step 21b: 0..1 a lantern on the left hip at night (its size as it is lit). Missing = none. */
  torch?: number;
  distance: number;
}

export class PeopleView {
  readonly group = new THREE.Group();
  readonly gpu: ReturnType<typeof boneCompute>;
  private readonly crowd = new Map<string, Batch>();
  private readonly crowdShadow = new Map<string, Batch>();
  /** Near detail: per body one skin draw (head, body, eyes) and one hair draw (cards, brows, beard); per body and
   *  outfit one garments draw. near maps a body + outfit to the three it is written into; nearAll lists each once. */
  private readonly near = new Map<string, Batch[]>();
  private readonly nearAll: Batch[] = [];
  private readonly nearHair = new Map<Sex, Batch>();
  private readonly nearSkin = new Map<string, Batch>();
  private spiritGarm!: Batch[];
  private readonly props = new Map<string, PropBatch>();
  private jobN = 0;
  /** Step 150: ragdoll poses this frame. */
  private bodyN = 0;
  private bodyWas = 0;
  get bodiesFull(): boolean { return this.bodyN >= TUMBLE_CAP; }
  stats = { crowd: 0, near: 0, props: 0, draws: 0, triangles: 0 };
  private readonly m4 = new THREE.Matrix4();
  private readonly m4b = new THREE.Matrix4();
  private readonly pm = new THREE.Matrix4();
  private readonly flameT = passUniform(0);

  /** Each tribe's clothes for each role. (A warrior of a tribe that does not play, which only the tools can make, wears a
   *  playing tribe's.) */
  private readonly wears: readonly Partial<Record<DrawOutfit, Outfit>>[];

  constructor(readonly a: PeopleAssets) {
    this.group.name = 'people';
    const loaded = (o?: Outfit): boolean => !!o && a.outfits.includes(o);
    this.wears = TRIBE_OUTFITS.map((own) => Object.fromEntries(ALL_TRIBES.map((o) => [o, loaded(own[o]) ? own[o] : TRIBE_OUTFITS.find((t) => loaded(t[o]))?.[o] ?? 'kin'])));
    const bc = a.sexes.man.boneCols;
    this.gpu = boneCompute(a, bc.neck_01, bc.head, new Set([bc.neck_01, bc.neck_02, bc.head]), (['l', 'r'] as const).map((x) => [bc['thigh_' + x], bc['calf_' + x], bc['foot_' + x], bc['ball_' + x]]));
    for (const w of SEXES) for (const o of a.outfits) {
      const S = a.sexes[w];
      const crowdMat = this.crowdMaterial(w, o);
      this.crowd.set(w + o, this.batch(S.crowd[o], crowdMat, `people-crowd-${w}-${o}`, false));
      const sb = this.batch(SWAYS.has(o) ? still(S.shadow.clone()) : S.shadow, crowdMat, `people-shadow-${w}-${o}`, true);
      sb.mesh.layers.set(SHADOW_LAYER);
      sb.mesh.layers.enable(FIRE_SHADOW_LAYER);
      sb.mesh.receiveShadow = false;
      this.crowdShadow.set(w + o, sb);
      const kind = skinOf(o);
      const sk = w + SKIN_KEY[kind];
      if (!this.nearSkin.has(sk)) {
        const of = (m: string): THREE.BufferGeometry | null => S.near.kin!.find((x) => x.mat === m)?.geo ?? null;
        const skinGeo = merge([of('head')!, of('body')!, ...(of('eye') ? [of('eye')!] : [])]);
        const hairGeo = merge([of('hair')!, ...(of('brows') ? [withPart(of('brows')!.clone(), 5)] : []), ...(of('beard') ? [withPart(of('beard')!.clone(), 6)] : [])]);
        const skin = this.batch(skinGeo, this.nearSkinMaterial(w, kind), `people-near-${sk}-skin`, false);
        this.nearSkin.set(sk, skin);
        this.nearAll.push(skin);
        if (!this.nearHair.has(w)) {
          const hair = this.batch(hairGeo, this.nearHairMaterial(w), `people-near-${w}-hair`, false);
          this.nearHair.set(w, hair);
          this.nearAll.push(hair);
        }
      }
      const garm = this.batch(S.near[o]!.find((x) => x.mat === 'garments')!.geo, this.nearMaterial(w, o, 'garments'), `people-near-${w}-${o}-garments`, false);
      this.nearAll.push(garm);
      this.near.set(w + o, [this.nearSkin.get(sk)!, this.nearHair.get(w)!, garm]);
    }
    // Step 13b: the Spiritcaller: the woman's skin and hair draws, her own garments draw (every tribe's in one; each
    // instance shows only its tribe's mask and headdress). Few and always near: her garments cast their own shadow.
    {
      const mat = this.nearMaterial('woman', 'spirit', 'garments');
      this.spiritGarm = a.sexes.woman.near.spirit!.map((x, t) => this.batch(x.geo, mat, `people-near-woman-spirit${t}-garments`, true));
      this.nearAll.push(...this.spiritGarm);
      // U10: each tribe's own skin draw (tattooed skins, the smaller outfit's hide mask). One body texture per draw
      // (the fragment stage's texture limit).
      const of = (m: string): THREE.BufferGeometry | null => a.sexes.woman.near.kin!.find((x) => x.mat === m)?.geo ?? null;
      const skinGeo = merge([of('head')!, of('body')!, ...(of('eye') ? [of('eye')!] : [])]);
      for (const t of [0, 1, 2, 3]) {
        const skin = this.batch(skinGeo, this.nearSkinMaterial('woman', 'kin', t), `people-near-woman-spirit${t}-skin`, false);
        this.nearSkin.set('womanSpirit' + t, skin);
        this.nearAll.push(skin);
        this.near.set('womanspirit' + t, [skin, this.nearHair.get('woman')!, this.spiritGarm[t]]);
      }
    }
    this.makeProps();
  }

  private batch(shape: THREE.BufferGeometry, mat: THREE.Material, name: string, shadow: boolean): Batch {
    const g = sharedCorners(shape);
    const geom = new THREE.InstancedBufferGeometry();
    for (const k of Object.keys(g.attributes)) geom.setAttribute(k, g.attributes[k]);
    if (g.index) geom.setIndex(g.index);
    const inst = new THREE.InstancedInterleavedBuffer(new Float32Array(PEOPLE_CAP * INST_STRIDE), INST_STRIDE, 1);
    INST.forEach((nm, k) => geom.setAttribute(nm, new THREE.InterleavedBufferAttribute(inst, 4, k * 4)));
    geom.instanceCount = 0;
    const mesh = new THREE.Mesh(geom, mat);
    mesh.frustumCulled = false;
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    mesh.name = name;
    mesh.visible = false;
    this.group.add(mesh);
    return { mesh, geom, inst, n: 0, tris: (g.index ? g.index.count : g.attributes.position.count) / 3 };
  }

  /** What an outfit's swinging cloth keeps clear of (null: nothing swings). */
  private clothOf(w: Sex, o: DrawOutfit): Cloth | null {
    if (!SWAYS.has(o)) return null;
    const S = this.a.sexes[w], D = this.a.boneTex.image.data as Float32Array, stride = this.a.cols * 8, row = this.a.restRow[w] * stride;
    const legs = S.legs.map((col) => ({ col, rest: new THREE.Vector3().fromArray(D, row + (col * 2 + 1) * 4) }));
    let shield: Cloth['shield'] = null;
    const u = o === 'shield4' || o === 'shield5' || o === 'shield6' || o === 'shield7' ? S.units.shield : undefined, col = u ? S.boneCols[u.bone] : undefined;
    if (u && col !== undefined) {
      // The shield's place at rest: from any clip frame, its arm's turn and move undone.
      const f = S.start['shield-stand'], k = (this.a.rowBase[w] + f) * stride + col * 8;
      const q = new THREE.Quaternion().fromArray(D, k), joint = new THREE.Vector3().fromArray(D, k + 4), rest = new THREE.Vector3().fromArray(D, row + col * 8 + 4);
      const m = new THREE.Matrix4().fromArray(S.propBones[u.bone], f * 16).multiply(u.m).multiply(BISON_SHIELD_OUT);
      const back = (v: THREE.Vector3): THREE.Vector3 => v.sub(joint).applyQuaternion(q.clone().invert()).add(rest);
      const at = back(new THREE.Vector3().setFromMatrixPosition(m));
      shield = { col, at, out: back(new THREE.Vector3(0, 0, 1).applyMatrix4(m)).sub(at).normalize(), r: BISON_SHIELD_R };
    }
    return { legs, clock: this.flameT, shield };
  }

  /** The atlas cell of a garment's piece, by the look this person wears (their skin's tint, 0.92 to 1.06, picks it). */
  private cellOf(A: PeopleAssets['atlas'][DrawOutfit], pid: N, tint: N): N {
    const cell = floor(pid.sub(4).max(0).add(0.5));
    if (!A.looks) return cell;
    const look = floor(tint.sub(0.92).div(0.14).mul(LOOKS)).clamp(0, LOOKS - 1);
    return fixedArray(A.looks, 'float').element(int(cell.mul(LOOKS).add(look).add(0.5)));
  }

  /** The smouldering edges of burnt hide: only its bright orange glows, each person's breathing slowly in their own time. */
  private embers(c: N, on: N, tint: N): N {
    const hot = smoothstep(0.04, 0.2, c.y.sub(c.z.mul(1.3))).mul(on);
    return c.mul(hot).mul(sin(this.flameT.mul(1.7).add(tint.mul(400))).mul(0.25).add(1.15));
  }

  private crowdMaterial(w: Sex, o: Outfit): THREE.MeshStandardNodeMaterial {
    const S = this.a.sexes[w], A = this.a.atlas[o];
    const sk = skinned(this.gpu.read, this.a.cols, this.clothOf(w, o));
    const m = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide });
    m.userData.nightRim = 1; // step 21: moonlit rim at night
    m.positionNode = sk.pos;
    m.mrtNode = outlineMask(sk.hl);
    const war = warPaintOn(sk.veil, sk.tribe, step(2.5, varying(attribute('part', 'float'), 'vPart')));
    const part = attribute('part', 'float');
    const pid = varying(part, 'vPart');
    const u = uv();
    const kind = skinOf(o);
    const cHead = texture(S.tex['headS' + SKIN_KEY[kind]], u).rgb;
    const cBody = texture(S.tex['bodyS' + SKIN_KEY[kind]], u).rgb, cEye = texture(S.tex.eye, u).rgb;
    const paint = (c: N): N => (isEmber(kind) ? warPaint(c, sk.tribe) : c);
    const cell = this.cellOf(A, pid, sk.tint);
    const g = A.grid;
    const at = vec2(cell.mod(g), floor(cell.div(g)));
    const wrap = fixedArray(A.wrap.map((x) => x), 'float').element(int(cell));
    const wu = step(0.5, wrap.mod(2)), wv = step(1.5, wrap);
    const fu = vec2(mix(clamp(u.x, 0.001, 0.999), fract(u.x), wu), mix(clamp(u.y, 0.001, 0.999), fract(u.y), wv));
    const gar = texture(A.crowd, at.add(fu).div(g));
    const skin = sk.tint;
    let col: N = paint(cHead).mul(skin);
    col = mix(col, paint(cBody).mul(skin), step(0.5, pid));
    col = mix(col, cEye, step(1.5, pid));
    col = mix(col, hairShade(vec3(0.028, 0.018, 0.012), sk.hair), step(2.5, pid));
    const dyeOn = SWAYS.has(o) ? fixedArray(A.dye.map((x) => x), 'float').element(int(cell)) : float(1);
    col = mix(col, recolour(gar.rgb, sk.tribe, dyeOn), step(3.5, pid));
    m.colorNode = wetColour(col, 0.22);
    if (A.glow) m.emissiveNode = this.embers(gar.rgb, fixedArray(A.glow, 'float').element(int(cell)).mul(step(3.5, pid)), sk.tint);
    m.roughnessNode = max(wetRough(mix(float(0.62), float(0.88), step(2.5, pid)), 0.42), hostOf(sk.veil, false).own);
    m.maskNode = keep(sk.fade).and(seenThrough(sk.veil, sk.nrm)).and(worn(sk.veil)).and(gar.a.greaterThan(0.45).or(pid.lessThan(3.5))).and(torn(sk.veil).or(pid.lessThan(3.5)));
    m.colorNode = veiled(m.colorNode, sk.veil, sk.nrm, war, step(pid, float(1.5)));
    m.emissiveNode = A.glow ? (m.emissiveNode as N).add(fevered(sk.veil, sk.nrm, war)) : fevered(sk.veil, sk.nrm, war);
    drained(m, sk.drain);
    ghostly(m, sk.veil, sk.nrm);
    m.name = `people-crowd-${w}-${o}`;
    return m;
  }

  /** Near garments: one atlas per outfit (cell per material). */
  private nearMaterial(w: Sex, o: DrawOutfit, which: string): THREE.MeshStandardNodeMaterial {
    const A = this.a.atlas[o];
    const sk = skinned(this.gpu.read, this.a.cols, this.clothOf(w, o));
    const m = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide });
    m.userData.nightRim = 1; // step 21: moonlit rim at night
    m.positionNode = sk.pos;
    m.mrtNode = outlineMask(sk.hl);
    const war = warPaintOn(sk.veil, sk.tribe, float(1));
    const u = uv();
    const keepF = keep(sk.fade).and(seenThrough(sk.veil, sk.nrm)).and(worn(sk.veil));
    {
      // Garments: one atlas per outfit (cell per material); derivatives from the unwrapped UV (no seams at the wrap).
      const pid = varying(attribute('part', 'float'), 'vPartN');
      const cell = this.cellOf(A, pid, sk.tint);
      const g = A.grid;
      const at = vec2(cell.mod(g), floor(cell.div(g)));
      const wrap = fixedArray(A.wrap.map((x) => x), 'float').element(int(cell));
      const wu = step(0.5, wrap.mod(2)), wv = step(1.5, wrap);
      const fu = vec2(mix(clamp(u.x, 0.002, 0.998), fract(u.x), wu), mix(clamp(u.y, 0.002, 0.998), fract(u.y), wv));
      const auv = at.add(fu).div(g);
      const dx = dFdx(u).div(g), dy = dFdy(u).div(g);
      const c = texture(A.near, auv).grad(dx, dy);
      const nm = texture(A.nearN, auv).grad(dx, dy);
      // Masks and headdresses (dye 0) keep their colours: as the Bison's (tribe 0), which is the art's own.
      const dyeOn = fixedArray(A.dye.map((x) => x), 'float').element(int(cell));
      m.colorNode = wetColour(recolour(c.rgb, sk.tribe, dyeOn), 0.28);
      m.colorNode = veiled(m.colorNode, sk.veil, sk.nrm, war);
      if (A.glow) m.emissiveNode = this.embers(c.rgb, fixedArray(A.glow, 'float').element(int(cell)), sk.tint);
      m.emissiveNode = A.glow ? (m.emissiveNode as N).add(fevered(sk.veil, sk.nrm, war)) : fevered(sk.veil, sk.nrm, war);
      m.normalNode = (tsl as any).normalMap(nm.rgb, vec2(0.8, 0.8));
      m.roughnessNode = max(wetRough(fixedArray(A.rough, 'float').element(int(cell)), 0.45), hostOf(sk.veil, false).own);
      m.maskNode = keepF.and(c.a.greaterThan(0.45)).and(torn(sk.veil));
      m.alphaToCoverage = true;
      drained(m, sk.drain);
      ghostly(m, sk.veil, sk.nrm);
    }
    m.name = `people-near-${w}-${o}-${which}`;
    return m;
  }


  /** Near skin: head (part 0), body (1), eyes (2) in one draw (the Emberthrower's: his sooty skin and hide mask). */
  private nearSkinMaterial(w: Sex, kind: SkinKind, spiritTribe = -1): THREE.MeshStandardNodeMaterial {
    const ember = isEmber(kind), bumps = ember && kind !== 'ember' ? 'E4' : '';
    const S = this.a.sexes[w], T = S.tex;
    const sk = skinned(this.gpu.read, this.a.cols);
    const m = new THREE.MeshStandardNodeMaterial({ side: THREE.FrontSide });
    m.userData.nightRim = 1; // step 21: moonlit rim at night
    m.positionNode = sk.pos;
    m.mrtNode = outlineMask(sk.hl);
    const war = warPaintOn(sk.veil, sk.tribe, float(0));
    const u = uv();
    const part = varying(attribute('part', 'float'), 'vPartS');
    const isBody = step(0.5, part).mul(float(1).sub(step(1.5, part))), isEye = step(1.5, part);
    const head = texture(T['head' + SKIN_KEY[kind]], u).rgb;
    // U10 Spiritcaller (spiritTribe 0 Bison, 1 Lion, 2 Serpent): her tattooed skin.
    const bodyT = texture(spiritTribe >= 0 ? T['bodySp' + spiritTribe] : T['body' + SKIN_KEY[kind]], u), body = bodyT.rgb;
    m.colorNode = mix((ember ? warPaint(mix(head, body, isBody), sk.tribe) : mix(head, body, isBody)).mul(sk.tint), texture(T.eye, u).rgb, isEye);
    // Unreal normal maps are DirectX style (green down); the eyes keep their own normal.
    const n = mix(mix(texture(T['headN' + bumps], u).rgb, texture(T['bodyN' + bumps], u).rgb, isBody), vec3(0.5, 0.5, 1), isEye);
    m.normalNode = (tsl as any).normalMap(n, vec2(1, -1));
    const orm = mix(texture(T.headOrm, u), texture(spiritTribe >= 0 ? T.bodyOrmHSp : ember ? T.bodyOrmHE : kind === 'nomad' ? T.bodyOrmHN : T.bodyOrmH, u), isBody);
    m.roughnessNode = max(wetRough(mix(orm.g.max(0.45), float(0.25), isEye), 0.3), hostOf(sk.veil, false).own);
    m.aoNode = mix(orm.r, float(1), isEye);
    m.metalnessNode = float(0);
    m.colorNode = veiled(m.colorNode, sk.veil, sk.nrm, war, isEye.oneMinus());
    m.emissiveNode = fevered(sk.veil, sk.nrm, war).mul(isEye.oneMinus());
    // War Fever: their eyes burn.
    { const W = warOf(sk.veil), e = lookColour(WAR_LOOK.glowColour); m.emissiveNode = (m.emissiveNode as N).add(vec3(e.r, e.g, e.b).mul(isEye).mul(W.drawn.mul(W.cool.oneMinus())).mul(warBeat.mul(0.8).add(1.2)).mul(lookNum(WAR_LOOK, 'eyes'))); }
    if (spiritTribe >= 0) {
      // Her tattoos hold her tribe's spirit light: a slow swell passing over them, blazing while she casts.
      const L = AURA_LIGHT[spiritTribe], t = this.flameT, P = uniformArray(this.spiritP, 'float').element(int(spiritTribe));
      const swell = sin(t.mul(1.3).add(u.y.mul(16))).mul(0.5).add(0.5);
      m.emissiveNode = (m.emissiveNode as N).add(vec3(L.r, L.g, L.b).mul(bodyT.a).mul(isBody).mul(swell.mul(0.09).add(0.05).add(P.mul(swell.mul(0.3).add(0.7)))));
    }
    // Skin that lies well under the close-up clothes is not drawn (it can never poke through them).
    const hide = orm.b;
    m.maskNode = keep(sk.fade).and(seenThrough(sk.veil, sk.nrm)).and(hide.greaterThan(0.5).or(isBody.lessThan(0.5)).or(zapOf(sk.veil).greaterThan(0.12)));
    drained(m, sk.drain);
    ghostly(m, sk.veil, sk.nrm);
    m.name = `people-near-${w}${kind === 'kin' ? '' : '-' + kind}${spiritTribe >= 0 ? '-spirit' + spiritTribe : ''}-skin`;
    return m;
  }

  /** Near hair: the cards (part 0) over their dark under-helmet (3), the brows (5), the beard (6), in one draw. */
  private nearHairMaterial(w: Sex): THREE.MeshStandardNodeMaterial {
    const T = this.a.sexes[w].tex;
    const sk = skinned(this.gpu.read, this.a.cols);
    const m = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide });
    m.userData.nightRim = 1; // step 21: moonlit rim at night
    m.positionNode = sk.pos;
    m.mrtNode = outlineMask(sk.hl);
    const u = uv();
    const part = varying(attribute('part', 'float'), 'vPartH');
    const solid = step(2.5, part).mul(float(1).sub(step(4.5, part)));
    let t: N = texture(T.hairAtlas, u);
    if (T.brows) t = mix(t, texture(T.brows, u), step(4.5, part).mul(float(1).sub(step(5.5, part))));
    if (T.beard) t = mix(t, texture(T.beard, u), step(5.5, part));
    // Darker than the test page: the game's sun and sky are brighter, and dark hair read as grey.
    const dark = hairShade(vec3(0.012, 0.008, 0.005), sk.hair), tip = hairShade(vec3(0.04, 0.026, 0.016), sk.hair);
    m.colorNode = veiled(mix(mix(dark, tip, t.r), dark, solid), sk.veil, sk.nrm);
    m.roughnessNode = float(0.82);
    m.maskNode = keep(sk.fade).and(seenThrough(sk.veil, sk.nrm)).and(worn(sk.veil)).and(smoothstep(0.04, 0.45, t.a).max(solid).greaterThan(0.3));
    m.alphaToCoverage = true;
    drained(m, sk.drain);
    ghostly(m, sk.veil, sk.nrm);
    m.name = `people-near-${w}-hair`;
    return m;
  }

  /** War Fever: a weapon glows red-hot, most at its far end. */
  private heated(mat: THREE.MeshStandardNodeMaterial, name: string, g: THREE.BufferGeometry, v: N): void {
    g.computeBoundingBox();
    const b = g.boundingBox!, size = b.getSize(new THREE.Vector3()), axis = size.x > size.y && size.x > size.z ? 0 : size.y > size.z ? 1 : 2;
    const [lo, hi] = [b.min.getComponent(axis), b.max.getComponent(axis)], tip = Math.abs(hi) >= Math.abs(lo) ? hi : lo, back = tip === hi ? lo : hi, mid = b.getCenter(new THREE.Vector3());
    const at = (x: number): THREE.Vector3 => mid.clone().setComponent(axis, x);
    this.hotEnds.set(name, [at(tip * 0.35), at(tip)]);
    const P = positionGeometry, along = [P.x, P.y, P.z][axis].sub(back).div(tip - back), W = warOf(v), k = W.drawn.mul(W.cool.oneMinus());
    const heat = smoothstep(0.3, 0.95, along).mul(k).mul(warBeat.mul(0.35).add(0.7)).toVar(), c = (n: string): N => { const q = lookColour(WAR_LOOK[n]); return vec3(q.r, q.g, q.b); };
    mat.colorNode = vec4((mat.colorNode as N).rgb.mul(heat.mul(0.85).oneMinus()), (mat.colorNode as N).a);
    mat.emissiveNode = (mat.emissiveNode as N).add(mix(c('deepColour'), c('paintColour'), heat).mul(heat).mul(lookNum(WAR_LOOK, 'weapon')).mul(warLight));
  }
  /** Where a weapon's blade runs from and to, in its own space. */
  private readonly hotEnds = new Map<string, [THREE.Vector3, THREE.Vector3]>();
  /** War Fever: the blade (from, to: world) of every glowing weapon drawn this frame. */
  hotWeapons(each: (from: THREE.Vector3, to: THREE.Vector3) => void): void {
    const m = new THREE.Matrix4();
    for (const [name, [a, b]] of this.hotEnds) {
      const p = this.props.get(name)!;
      for (let i = 0; i < p.mesh.count; i++) {
        const v = p.veil!.array[i];
        if (v <= 1.006 || v > 1.96) continue;
        p.mesh.getMatrixAt(i, m);
        each(a.clone().applyMatrix4(m), b.clone().applyMatrix4(m));
      }
    }
  }

  private makeProps(): void {
    const P = this.a.props, T = this.a.propTex;
    const lit = (map?: THREE.Texture, alpha = false): THREE.MeshStandardNodeMaterial => {
      const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.85, side: THREE.DoubleSide });
      m.vertexColors = true;
      // The test page's colours were picked under its softer light: in the game's sun they read washed out.
      m.color.setScalar(0.62);
      if (map) m.map = map;
      if (alpha) { m.alphaTest = 0.45; m.alphaToCoverage = true; }
      return m;
    };
    const add = (name: string, mat: THREE.Material, cap = 256, shadow = true, ofTribe = false): void => {
      const tribe = ofTribe ? new THREE.InstancedBufferAttribute(new Float32Array(cap), 1) : undefined;
      if (tribe) P[name].setAttribute('iTribe', tribe);
      // Step 159: what someone under a Mist Veil holds washes out with them.
      let veil: THREE.InstancedBufferAttribute | undefined;
      if (mat instanceof THREE.MeshStandardNodeMaterial) {
        veil = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1);
        P[name].setAttribute('iVeil', veil);
        let c: N = vec4(mat.colorNode ?? (tsl as any).materialColor);
        if (mat.vertexColors && P[name].hasAttribute('color')) c = c.mul(vec4(attribute('color', 'vec3'), 1));
        mat.vertexColors = false;
        const v = varying(attribute('iVeil', 'float'), 'vPropVeil');
        mat.colorNode = vec4(veiled(c.rgb, v, null), c.a);
        mat.maskNode = mat.maskNode ? (mat.maskNode as N).and(seenThrough(v, null)) : seenThrough(v, null);
        ghostly(mat, v, null);
        mat.emissiveNode = mat.emissiveNode ? (mat.emissiveNode as N).add(fevered(v, null)) : fevered(v, null);
        if (HOT.has(name)) this.heated(mat, name, P[name], v);
      }
      const mesh = new THREE.InstancedMesh(sharedCorners(P[name]), mat, cap);
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.castShadow = shadow;
      mesh.receiveShadow = true;
      mesh.visible = false;
      mesh.name = `people-prop-${name}`;
      this.group.add(mesh);
      this.props.set(name, { mesh, n: 0, tribe, veil });
    };
    const propTribe = (): N => varying(attribute('iTribe', 'float'), 'vPropTribe');
    for (const k of ['axe', 'maul', 'paddle', 'log', 'pole', 'sword', 'dagger', 'shield', 'drum', 'cord', 'basket']) add(k, lit());
    add('lantern', lit(), 512);
    // Step 21b: the lantern's horn panes, glowing amber from the flame inside.
    const lg = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    // Step 108: its light is tinted with the tribe's colour.
    lg.colorNode = tribeLights.element(int(propTribe().add(0.5))).mul(float(0.85).add(sin(this.flameT.mul(9).add(varying(float(instanceIndex), 'vLanI').mul(2.1))).mul(0.15)));
    add('lanternGlow', lg, 512, false, true);
    // Step 108: the shield's face: hide painted in the tribe's dye with its sign in bone white (it was a red bison for
    // every tribe); the drum's painted spiral in the dye.
    const sf = lit();
    {
      const p = uv(), tr = propTribe(), r = p.sub(0.5).length().mul(2);
      const hide = texture(T.shieldFace, p.mul(1.3)).rgb;
      const l = dot(hide, LUM).mul(2.6).add(0.12);
      const sq = clamp(p.sub(0.5).div(0.82).add(0.5), 0.004, 0.996);
      const sign = texture(T.signs, vec2(floor(tr.add(0.5)).add(sq.x).div(4), sq.y)).r;
      const worn = smoothstep(0.1, 0.3, dot(texture(T.shieldFace, p.mul(0.45).add(0.3)).rgb, LUM)).mul(0.3).add(0.7);
      const bone = mix(vec3(0.78, 0.7, 0.55), vec3(0.05, 0.036, 0.024), step(2.5, tr));
      let c: N = mix(hide.mul(vec3(0.9, 0.8, 0.68)), dyes.element(int(tr.add(0.5))).mul(l), smoothstep(0.92, 0.89, r).mul(worn));
      c = mix(c, bone.mul(l.mul(0.5).add(0.5)), smoothstep(0.35, 0.65, sign).max(smoothstep(0.03, 0.02, abs(r.sub(0.84)))).mul(worn));
      sf.colorNode = c;
    }
    add('shieldFace', sf, 256, true, true);
    if (TRIBE_LOOKS) add('shieldBison', lit());
    for (const f of TRIBE_FACES) {
      if (!P[f.name]) continue;
      const m = lit(), face = recolour(texture(T[f.name], uv().sub(0.5).mul(f.shield ? 0.985 : 0.97).add(0.5)).rgb, propTribe());
      m.colorNode = f.shield ? face.mul(0.8) : face;
      add(f.name, m, 256, true, true);
    }
    const df = lit();
    df.colorNode = recolour(texture(T.drumFace, uv()).rgb, propTribe());
    add('drumFace', df, 256, true, true);
    add('rattle', lit(T.rattle, true));
    if (P.nomadStaff) add('nomadStaff', lit(T.nomadStaff));
    // Palm fire: three crossed additive cards, flickering (the test page's flame).
    const fm = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const ph = attribute('color', 'vec3').x;
    const t = this.flameT.add(ph).add(varying(float(instanceIndex), 'vFlameI').mul(3.1));
    const p = uv(), y = p.y;
    const x = p.x.sub(0.5).mul(2).add(sin(y.mul(9).sub(t.mul(8))).mul(0.16).mul(y)).add(sin(y.mul(17).sub(t.mul(13))).mul(0.06).mul(y));
    const wd = pow(float(1).sub(y), float(0.55)).mul(0.85).mul(float(0.85).add(sin(t.mul(11)).mul(0.15)));
    const body = smoothstep(wd, wd.mul(0.25), abs(x)).mul(smoothstep(1.0, 0.45, y)).mul(smoothstep(0.0, 0.1, y));
    const inner = smoothstep(wd.mul(0.55), float(0), abs(x)).mul(smoothstep(0.75, 0.15, y));
    fm.colorNode = mix(vec3(1.0, 0.22, 0.02), vec3(1.0, 0.78, 0.35), inner).mul(body).mul(2.6);
    fm.opacityNode = body;
    void time;
    add('flame', fm, 768, false);
    // Dust kicked up by a levelling jump: a soft broken ring on the ground.
    const dm = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    const r = p.sub(0.5).length().mul(2);
    const ang = (tsl as any).atan(p.y.sub(0.5), p.x.sub(0.5));
    const ring = smoothstep(0.45, 0.75, r).mul(smoothstep(1.0, 0.8, r)).mul(sin(ang.mul(9)).mul(0.3).add(0.7));
    dm.colorNode = vec3(0.5, 0.4, 0.28);
    dm.opacityNode = ring.mul((tsl as any).varyingProperty('vec3', 'vInstanceColor').x).mul(0.9);
    dm.polygonOffset = true;
    dm.polygonOffsetFactor = -4;
    add('dust', dm, 128, false);
    // The dust's strength rides in the instance colour.
    (this.props.get('dust')!.mesh as THREE.InstancedMesh).setColorAt(0, new THREE.Color(1, 1, 1));
  }

  /**
   * Reserves a bone slot for a person this frame: their two clips (absolute rows), each between two frames. Step 58:
   * `blend` (person id, seconds since their last switch, its length, a switch this frame) for dead blending.
   * Step 150: `body`, a ragdoll's pose to draw in place of the clips.
   */
  slot(sex: Sex, a0: number, a1: number, fa: number, b0: number, b1: number, fb: number, w: number, blend?: { id: number; since: number; dur: number; switched: boolean }, look?: { x: number; y: number; z: number }, slope?: { x: number; z: number; drop: number }, body?: Float32Array): number {
    const k = this.jobN++;
    const J = this.gpu.jobs.array as Float32Array;
    const o = k * JOB_FLOATS;
    const rb = this.a.rowBase[sex];
    J[o] = rb + a0; J[o + 1] = rb + a1; J[o + 2] = fa; J[o + 3] = this.a.restRow[sex];
    J[o + 4] = rb + b0; J[o + 5] = rb + b1; J[o + 6] = fb; J[o + 7] = w;
    let h = -1, switched = false, since = 1e3;
    if (blend) {
      const had = this.hist.get(blend.id);
      h = this.histOf(blend.id);
      // A history from the last frame only (one just made, or out of sight a while, holds nothing to fade from).
      // (Two frames running: the motion is read from the last two poses.)
      const e = this.hist.get(blend.id);
      const running = had !== undefined && e !== undefined && e.seen === this.frameNo - 1;
      if (e && !running) {
        e.first = this.frameNo;
        e.fromOk = false;
      }
      const fresh = running && e!.first <= this.frameNo - 2;
      switched = blend.switched && fresh;
      if (e && switched) e.fromOk = true;
      // Only a switch the pass saw has a pose to fade from.
      since = e?.fromOk ? blend.since : 1e3;
      if (e) e.seen = this.frameNo;
    }
    J[o + 16] = slope?.x ?? 0; J[o + 17] = slope?.z ?? 0; J[o + 18] = slope?.drop ?? 0;
    if (body && this.bodyN < TUMBLE_CAP) {
      const at = PEOPLE_CAP * JOB_FLOATS + this.bodyN++ * body.length;
      J.set(body, at);
      for (let c = at + 7; c < at + body.length; c += 8) J[c] = k + 1;
    }
    J[o + 12] = look?.x ?? 0; J[o + 13] = look?.y ?? 0; J[o + 14] = look?.z ?? 0;
    J[o + 8] = h; J[o + 9] = since; J[o + 10] = blend?.dur ?? 0; J[o + 11] = switched ? 1 : 0;
    return k;
  }

  /** Step 58: each drawn person's history index (kept while they are seen; freed after a second out of sight). */
  private readonly hist = new Map<number, { h: number; seen: number; first: number; fromOk: boolean }>();
  private readonly histFree: number[] = Array.from({ length: HIST_CAP }, (_, k) => HIST_CAP - 1 - k);
  private frameNo = 0;
  private histOf(id: number): number {
    const e = this.hist.get(id);
    if (e) return e.h;
    if (!this.histFree.length) {
      for (const [pid, x] of this.hist)
        if (this.frameNo - x.seen > 60) {
          this.hist.delete(pid);
          this.histFree.push(x.h);
        }
      if (!this.histFree.length) return -1;
    }
    const h = this.histFree.pop()!;
    this.hist.set(id, { h, seen: -10, first: this.frameNo, fromOk: false });
    return h;
  }
  get slots(): number { return this.jobN; }
  get full(): boolean { return this.jobN >= PEOPLE_CAP; }

  /** CPU in add() for the near detail this frame (ms). */
  nearMs = 0;

  /** Swinging clothes: a spring per drawn person, and the lean of the one being written. */
  private readonly sways = new Map<number, Sway>();
  private readonly lean = new THREE.Vector2();
  private dtS = 0;

  begin(dt: number): void {
    this.dtS = dt;
    if (this.frameNo % 256 === 0) {
      for (const [id, s] of this.sways) if (this.frameNo - s.seen > 60) this.sways.delete(id);
      for (const [id, s] of this.laid) if (this.frameNo - s.seen > 60) this.laid.delete(id);
    }
    this.jobN = 0;
    this.bodyN = 0;
    this.frameNo++;
    this.gpu.dt.value = Math.max(1 / 240, Math.min(0.1, dt));
    this.nearMs = 0;
    this.flameT.value += dt;
    for (const b of this.crowd.values()) b.n = 0;
    for (const b of this.crowdShadow.values()) b.n = 0;
    for (const b of this.nearAll) b.n = 0;
    for (const p of this.props.values()) p.n = 0;
    this.torchN = 0;
  }

  private write(b: Batch, it: PeopleItem, fade: number): void {
    if (b.n >= PEOPLE_CAP) return;
    const A = b.inst.array as Float32Array;
    const o = b.n * INST_STRIDE;
    A[o] = it.feet.x; A[o + 1] = it.feet.y; A[o + 2] = it.feet.z; A[o + 3] = it.scale;
    A[o + 4] = it.q.x; A[o + 5] = it.q.y; A[o + 6] = it.q.z; A[o + 7] = it.q.w;
    A[o + 8] = it.slot; A[o + 9] = it.tribe; A[o + 10] = it.drain ? packDrain(it.tint, it.drain) : it.tint; A[o + 11] = fade;
    A[o + 12] = it.hair; A[o + 13] = (it.hl ?? 0) + 2 * Math.round((it.veil ?? 0) * 50); A[o + 14] = this.lean.x; A[o + 15] = this.lean.y;
    b.n++;
  }

  /** Draws a person: crowd, near or both (cross-fading), its shadow, and its props. */
  add(it: PeopleItem): void {
    // The tribe proof: a Bison Shieldbearer, Kin or Emberthrower (or whoever looks like one) in the tribe's own clothes.
    if (TRIBE_LOOKS) it.outfit = this.wears[it.tribe]?.[it.outfit] ?? it.outfit;
    this.lean.set(0, 0);
    if (it.id !== undefined && SWAYS.has(it.outfit)) {
      let s = this.sways.get(it.id);
      if (!s) this.sways.set(it.id, (s = newSway()));
      const w = uWindDir.value, g = 0.04 + 0.02 * Math.sin(this.flameT.value * 0.7 + it.feet.x * 0.2 + it.feet.z * 0.17);
      stepSway(s, this.frameNo, this.dtS, it.feet.x, it.feet.y, it.feet.z, it.q, w.x * g, w.y * g, w.z * g);
      this.lean.set(s.lx, s.lz);
    }
    const key = it.sex + it.outfit;
    const nearKey = it.outfit === 'spirit' ? key + (it.tribe & 3) : key;
    const f = it.fade;
    const spirit = it.outfit === 'spirit';
    // The Spiritcaller is always near (her garments cast their own shadow; her body's comes from the Kin's copy).
    const nearW = spirit ? 1 : it.near;
    this.write(this.crowdShadow.get(spirit ? it.sex + 'kin' : key)!, it, f);
    if (!it.seen && !spirit) return;
    if (!it.seen) { this.write(this.spiritGarm[it.tribe] ?? this.spiritGarm[0], it, f); return; }
    if (nearW < 1) {
      // Crowd: the other half of the dither when cross-fading with the near detail.
      const fc = nearW > 0 ? 2 + nearW : f;
      this.write(this.crowd.get(key)!, it, fc);
    }
    if (nearW > 0) {
      const t0 = performance.now();
      for (const b of this.near.get(nearKey)!) this.write(b, it, nearW < 1 ? nearW : f);
      this.nearMs += performance.now() - t0;
    }
    // (Someone fading away lets go of what they hold.)
    if (it.distance < PROP_M && !(it.veil && it.fade < 0.35)) this.addProps(it);
  }

  /** Bone matrix (person space) of a prop bone at a clip frame. */
  private bone(sex: Sex, name: string, clip: string, frame: number, out: THREE.Matrix4): THREE.Matrix4 | null {
    const S = this.a.sexes[sex];
    const arr = S.propBones[name];
    if (!arr) return null;
    return out.fromArray(arr, (S.start[clip] + frame) * 16);
  }

  /** Step 116: a prop bone in the pose drawn (person space): both clips, each between its two frames, as the bone pass blends them. */
  private posed(it: Posed, name: string, out: THREE.Matrix4): THREE.Matrix4 | null {
    const S = this.a.sexes[it.sex];
    const arr = S.propBones[name];
    if (!arr) return null;
    if (it.body) {
      // How the bone sits in its column in any clip frame, carried to where the ragdoll has that column.
      const c = S.boneCols[name] * 8, D = this.a.boneTex.image.data as Float32Array;
      const o = (this.a.rowBase[it.sex] + S.start[it.clip] + it.frame) * S.cols * 8 + c;
      this.bm.compose(this.bpA.fromArray(D, o + 4), this.bqA.fromArray(D, o), this.bs.setScalar(1)).invert();
      out.compose(this.bpA.fromArray(it.body, c + 4), this.bqA.fromArray(it.body, c), this.bs);
      return out.multiply(this.bm).multiply(this.bm.fromArray(arr, (S.start[it.clip] + it.frame) * 16));
    }
    const w = it.clipB === undefined ? 0 : it.blend ?? 0;
    const side = (clip: string, f0: number, f1: number, f: number, q: THREE.Quaternion, p: THREE.Vector3): void => {
      const o = S.start[clip];
      this.bm.fromArray(arr, (o + f0) * 16).decompose(p, q, this.bs);
      if (f > 0.01 && f1 !== f0) {
        this.bm.fromArray(arr, (o + f1) * 16).decompose(this.bp2, this.bq2, this.bs);
        nlerpQ(q, this.bq2, f);
        p.lerp(this.bp2, f);
      }
    };
    if (w < 0.999) side(it.clip, it.frame, it.frame1 ?? it.frame, it.frac ?? 0, this.bqA, this.bpA);
    if (w > 0.001) side(it.clipB!, it.frameB!, it.frameB1 ?? it.frameB!, it.fracB ?? 0, this.bqB, this.bpB);
    const drop = it.drop ?? 0;
    if (w >= 0.999) {
      this.bpB.y += drop;
      return out.compose(this.bpB, this.bqB, this.bs);
    }
    if (w > 0.001) {
      nlerpQ(this.bqA, this.bqB, w);
      this.bpA.lerp(this.bpB, w);
    }
    this.bpA.y += drop;
    return out.compose(this.bpA, this.bqA, this.bs);
  }
  /**
   * Step 207: posed(), and then the same fade from the last move that the bone pass gives the body (Step 58), so what is
   * held stays in the hand: at the start of a blow the sword used to jump ahead of it.
   */
  private inHand(it: PeopleItem, name: string, out: THREE.Matrix4): THREE.Matrix4 | null {
    const S = this.a.sexes[it.sex];
    if (!this.posed(it, name, out)) return null;
    // (Too far off to see the hand, or out of the picture: as the clip has it.)
    if (!it.seen || (it.near <= 0 && it.outfit !== 'spirit')) return out;
    const J = this.gpu.jobs.array as Float32Array, o = it.slot * JOB_FLOATS, h = J[o + 8];
    if (h < 0) return out;
    const col = S.boneCols[name], key = h * this.a.cols + col;
    let f = this.fades.get(key);
    if (!f) this.fades.set(key, (f = new BoneFade()));
    const P = this.fadePose, drop = it.body ? 0 : it.drop ?? 0;
    if (f.frame !== this.frameNo) {
      if (it.body) for (let i = 0; i < 7; i++) P[i] = it.body[col * 8 + i];
      else this.column(it, S, col, P);
      this.fading.set(key, f.step(P, this.frameNo, J[o + 9], J[o + 10], J[o + 11] > 0.5, this.gpu.dt.value as number, !!it.body));
    } else if (this.fading.get(key)) this.column(it, S, col, P);
    if (!this.fading.get(key)) return out;
    // From the clips' own bone to the faded one.
    this.bm.compose(this.bpA.set(P[4], P[5] + drop, P[6]), this.bqA.set(P[0], P[1], P[2], P[3]), this.bs.setScalar(1)).invert();
    const F = f.out;
    this.bm2.compose(this.bpA.set(F[4], F[5] + drop, F[6]), this.bqA.set(F[0], F[1], F[2], F[3]), this.bs.setScalar(1)).multiply(this.bm);
    return out.premultiply(this.bm2);
  }
  /** One bone column in the clips' pose, as the bone pass blends it (turn, then place). */
  private column(it: PeopleItem, S: SexData, col: number, out: Float64Array): void {
    const D = this.a.boneTex.image.data as Float32Array, w = it.clipB === undefined ? 0 : it.blend ?? 0, base = this.a.rowBase[it.sex];
    const side = (clip: string, f0: number, f1: number, f: number, q: THREE.Quaternion, p: THREE.Vector3): void => {
      const at = (r: number): number => ((base + S.start[clip] + r) * S.cols + col) * 8, a = at(f0), b = at(f1);
      nlerpQ(q.fromArray(D, a), this.bq2.fromArray(D, b), f);
      p.fromArray(D, a + 4).lerp(this.bp2.fromArray(D, b + 4), f);
    };
    side(it.clip, it.frame, it.frame1 ?? it.frame, it.frac ?? 0, this.bqA, this.bpA);
    if (w > 0) {
      side(it.clipB!, it.frameB!, it.frameB1 ?? it.frameB!, it.fracB ?? 0, this.bqB, this.bpB);
      nlerpQ(this.bqA, this.bqB, w);
      this.bpA.lerp(this.bpB, w);
    }
    this.bqA.toArray(out, 0);
    this.bpA.toArray(out, 4);
  }
  /** By a person's history index and the bone's column. */
  private readonly fades = new Map<number, BoneFade>();
  private readonly fading = new Map<number, boolean>();
  private readonly fadePose = new Float64Array(7);
  private readonly bm2 = new THREE.Matrix4();
  private readonly bm = new THREE.Matrix4();
  private readonly bqA = new THREE.Quaternion();
  private readonly bqB = new THREE.Quaternion();
  private readonly bq2 = new THREE.Quaternion();
  private readonly bpA = new THREE.Vector3();
  private readonly bpB = new THREE.Vector3();
  private readonly bp2 = new THREE.Vector3();
  private readonly bs = new THREE.Vector3();

  private put(name: string, it: PeopleItem, local: THREE.Matrix4): void {
    const p = this.props.get(name);
    if (!p || p.n >= p.mesh.instanceMatrix.count) return;
    this.pm.compose(it.feet, it.q, this.sc.setScalar(it.scale)).multiply(local);
    if (p.tribe) p.tribe.array[p.n] = it.tribe;
    if (p.veil) p.veil.array[p.n] = it.veil ?? 0;
    p.mesh.setMatrixAt(p.n++, this.pm);
  }
  /** Step 144: a prop of a clip; a log is a basket in its place, upright, for someone carrying food. */
  private load(name: string, it: PeopleItem, local: THREE.Matrix4): void {
    if (name === 'maul' && it.spear) {
      // It is held slanting, its point down before them, and goes up and down with the hands.
      const at = this.tv.setFromMatrixPosition(local);
      at.y += 0.42; at.z -= 0.16;
      return this.put('pole', it, local.compose(at, SPEAR_Q, this.sc2.set(0.42, 1, 0.42)));
    }
    if (name === 'log' && it.yoke) {
      const e = local.elements, at = new THREE.Vector3().setFromMatrixPosition(local), along = new THREE.Vector3(e[4], e[5] * 0.25, e[6]).normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(UP_Y, along);
      this.put('pole', it, new THREE.Matrix4().compose(at, q, new THREE.Vector3(0.62, 0.86, 0.62)));
      for (const s of [-1, 1]) {
        const end = at.clone().addScaledVector(along, 0.86 * s), drop = Math.min(0.62, Math.max(0, end.y - 0.36));
        const foot = end.clone();
        foot.y -= drop + 0.34;
        this.put('basket', it, new THREE.Matrix4().compose(foot, IDENT_Q, new THREE.Vector3(1.15, 1.15, 1.15)));
        for (const dx of [-0.19, 0.19]) {
          const rim = foot.clone();
          rim.x += dx;
          rim.y += 0.23;
          const v = end.clone().sub(rim), l = v.length();
          this.put('cord', it, new THREE.Matrix4().compose(rim, new THREE.Quaternion().setFromUnitVectors(UP_Y, v.divideScalar(Math.max(1e-6, l))), new THREE.Vector3(1.6, l, 1.6)));
        }
      }
      return;
    }
    if (name !== 'log' || !it.basket) return this.put(name, it, local);
    const at = this.tv.setFromMatrixPosition(local);
    at.y -= 0.085;
    this.put('basket', it, local.compose(at, IDENT_Q, this.sc2.setScalar(1)));
  }
  private readonly sc = new THREE.Vector3();
  private readonly sc2 = new THREE.Vector3();
  private readonly tv = new THREE.Vector3();
  private readonly tv2 = new THREE.Vector3();
  private readonly tv3 = new THREE.Vector3();
  private readonly tv4 = new THREE.Vector3();
  private readonly tv5 = new THREE.Vector3();
  private readonly lq = new THREE.Quaternion();
  private readonly dustC = new THREE.Color();
  /** Step 21: this frame's lantern flames in the world (x, y, z, size, tribe), for the light list. */
  readonly torchAt = new Float32Array(TORCH_CAP * 5);
  torchN = 0;

  private addProps(it: PeopleItem): void {
    const S = this.a.sexes[it.sex];
    // The prop follows the clip that leads the blend.
    const lead = it.blend >= 0.5 ? it.clipB : it.clip, frame = it.blend >= 0.5 ? it.frameB : it.frame;
    const c = S.file.clips[lead];
    const pr = c?.prop;
    if (pr && it.workProp) {
      const kind = pr.kind as string;
      const name = kind === 'axe' ? 'axe' : kind === 'hammer' ? 'maul' : kind === 'log' ? 'log' : kind === 'paddle' ? 'paddle' : kind === 'pole' ? 'pole' : kind === 'cord' ? 'cord' : null;
      if (pr.track && name) {
        const B = this.bone(it.sex, pr.bone ?? 'root', lead, frame, this.m4);
        if (B) this.load(name, it, B.multiply(this.m4b.fromArray(pr.track, 16 * frame)));
      } else if (pr.m && name) {
        const B = this.inHand(it, pr.bone, this.m4);
        if (B) this.load(name, it, B.multiply(this.m4b.fromArray(pr.m)));
      } else if (kind === 'cord' && pr.fixture) {
        // Lashing: a cord from the right fist to the joint.
        const fist = this.bone(it.sex, 'middle_01_r', lead, frame, this.m4) ?? this.bone(it.sex, 'hand_r', lead, frame, this.m4)!;
        const a = new THREE.Vector3().setFromMatrixPosition(fist);
        const j = this.bone(it.sex, pr.fixture.bone ?? 'root', lead, frame, this.m4b)!.multiply(new THREE.Matrix4().fromArray(pr.fixture.m));
        const b = new THREE.Vector3().setFromMatrixPosition(j);
        const d = a.clone().sub(b);
        const len = d.length();
        b.addScaledVector(d.normalize(), Math.min(len * 0.5, (pr.fixture.postR ?? 0.06) + 0.01));
        const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), a.clone().sub(b).normalize());
        this.put('cord', it, new THREE.Matrix4().compose(b, q, new THREE.Vector3(1, a.distanceTo(b), 1)));
      } else if (kind === 'dust' && it.dust > 0.01) {
        const s = 0.7 + 0.9 * Math.sqrt(Math.min(1, 1 - it.dust));
        const p = this.props.get('dust')!;
        if (p.n < p.mesh.instanceMatrix.count) {
          p.mesh.setColorAt(p.n, this.dustC.setScalar(it.dust * it.dust));
          this.put('dust', it, new THREE.Matrix4().compose(new THREE.Vector3(0, 0.03, 0), new THREE.Quaternion(), new THREE.Vector3(s, 1, s)));
        }
      }
    }
    if (it.carry && pr?.kind !== 'log' && pr?.kind !== 'paddle') {
      // Carrying (any clip): the log rides the right shoulder, as in carry-idle.
      const cc = S.file.clips['carry-idle'].prop;
      const B = this.inHand(it, cc.bone, this.m4);
      if (B) this.load('log', it, B.multiply(this.m4b.fromArray(cc.m)));
    }
    // Warriors' gear.
    const U = S.units;
    const hold = (name: string, key: string, out?: THREE.Matrix4): void => {
      const u = U[key];
      if (!u) return;
      const B = this.inHand(it, u.bone, this.m4);
      if (B) this.put(name, it, out ? B.multiply(u.m).multiply(out) : B.multiply(u.m));
    };
    // Step 21b: a lantern strapped to the left hip at night, hanging straight down from the belt and swinging a little
    // with the stride; a small flame inside.
    if (it.torch && it.torch > 0.03) {
      const P = this.inHand(it, 'pelvis', this.m4);
      const T = P && this.inHand(it, 'thigh_l', this.m4b);
      if (P && T) {
        const s = it.torch;
        const pv = this.tv.setFromMatrixPosition(P);
        const hip = this.tv2.setFromMatrixPosition(T);
        // Out from the middle through the left hip joint (horizontal), to the belt's side, a little up.
        const side = this.tv3.subVectors(hip, pv).setY(0);
        if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
        side.normalize();
        const at = hip.addScaledVector(side, 0.085).add(this.tv4.set(0, 0.07, 0));
        const sway = Math.sin(frame * 0.45 + it.slot * 0.7) * 0.12;
        this.lq.setFromAxisAngle(this.tv4.set(-side.z, 0, side.x), sway);
        this.put('lantern', it, this.m4b.compose(at, this.lq, this.sc2.setScalar(s)));
        this.put('lanternGlow', it, this.m4b.compose(at, this.lq, this.sc2.setScalar(s)));
        const fl = this.tv5.set(0, -0.19 * s, 0).applyQuaternion(this.lq).add(at);
        this.put('flame', it, this.m4b.compose(fl, IDENT_Q, this.sc2.setScalar(0.38 * s)));
        if (this.torchN < TORCH_CAP && it.seen) {
          const w = fl.addScaledVector(this.tv4.set(0, 1, 0), 0.08 * s).multiplyScalar(it.scale).applyQuaternion(it.q).add(it.feet);
          const o = this.torchN++ * 5;
          this.torchAt[o] = w.x; this.torchAt[o + 1] = w.y; this.torchAt[o + 2] = w.z; this.torchAt[o + 3] = s; this.torchAt[o + 4] = it.tribe;
        }
      }
    }
    // Step 238: hands on a paddle hold nothing else.
    if (pr?.kind === 'paddle') return;
    if (it.outfit === 'nomad') this.nomadStaff(it);
    else if (it.outfit === 'shield4' || it.outfit === 'shield5' || it.outfit === 'shield6' || it.outfit === 'shield7') { hold('sword', 'sword'); hold('shieldBison', 'shield', BISON_SHIELD_OUT); hold(it.outfit === 'shield7' ? 'shieldFaceOwl' : it.outfit === 'shield6' ? 'shieldFaceSerpent' : it.outfit === 'shield5' ? 'shieldFaceLion' : 'shieldFaceBison', 'shield', BISON_SHIELD_OUT); }
    else if (it.outfit === 'shield3') { hold('sword', 'sword'); hold('shield', 'shield'); hold('shieldFace', 'shield'); }
    else if (it.outfit === 'truth' || it.outfit === 'truth4' || it.outfit === 'truth5' || it.outfit === 'truth6' || it.outfit === 'truth7') { hold('rattle', 'sword'); hold('drum', 'shield'); hold(it.outfit === 'truth4' ? 'drumFaceBison' : it.outfit === 'truth5' ? 'drumFaceLion' : it.outfit === 'truth7' ? 'drumFaceOwl' : it.outfit === 'truth6' ? 'drumFaceSerpent' : 'drumFace', 'shield'); }
    // Step 119: a Shade fights with its dagger drawn.
    else if (it.outfit === 'shade' || it.outfit === 'shade4' || it.outfit === 'shade5' || it.outfit === 'shade6' || it.outfit === 'shade7') { if (it.blade || daggerOut(it.blend >= 0.5 ? it.clipB : it.clip)) hold('dagger', 'sword'); }
    else if (isEmber(it.outfit) && it.flame > 0.03) {
      for (const k of ['flame_l', 'flame_r']) {
        const u = U[k];
        const B = u && this.inHand(it, u.bone, this.m4);
        if (!B) continue;
        const at = new THREE.Vector3().setFromMatrixPosition(B.multiply(u.m));
        this.put('flame', it, new THREE.Matrix4().compose(at, new THREE.Quaternion(), new THREE.Vector3(it.flame, it.flame, it.flame)));
      }
    }
  }

  /** The Wanderers' staffs: how far each has gone from the hand (0) to the ground beside them (1). */
  private readonly laid = new Map<number, { k: number; seen: number }>();
  private readonly sq = new THREE.Quaternion();
  private readonly sp = new THREE.Vector3();
  private readonly laidQ = new THREE.Quaternion().setFromRotationMatrix(STAFF_LAID);
  private readonly laidP = new THREE.Vector3().setFromMatrixPosition(STAFF_LAID);
  /** A Wanderer's staff: in the right hand in every clip that holds one, else laid down at their side. */
  private nomadStaff(it: PeopleItem): void {
    if (!this.props.has('nomadStaff')) return;
    const file = this.a.sexes[it.sex].file.clips, holds = (clip: string): boolean => (file[clip] as any)?.prop?.kind === 'staff', id = it.id ?? -1;
    const down = it.body || !holds(it.blend >= 0.5 ? it.clipB : it.clip) ? 1 : 0;
    let s = this.laid.get(id);
    if (!s || this.frameNo - s.seen > 30) this.laid.set(id, (s = { k: down, seen: 0 }));
    else s.k = Math.min(1, Math.max(0, s.k + Math.sign(down - s.k) * (this.dtS / STAFF_LAY_S)));
    s.seen = this.frameNo;
    const k = s.k * s.k * (3 - 2 * s.k);
    if (k >= 1) return this.put('nomadStaff', it, STAFF_LAID);
    const B = this.inHand(it, 'hand_r', this.m4);
    if (!B) return;
    // (Between two clips that both hold it, the grip slides from one's to the other's.)
    const a = holds(it.clip) ? it.clip : it.clipB, b = holds(it.clipB) ? it.clipB : it.clip, A = this.gripOf(it.sex, holds(a) ? a : 'nomad-rest'), G = this.gripOf(it.sex, holds(b) ? b : 'nomad-rest');
    this.bpA.copy(A.p).lerp(G.p, it.blend);
    nlerpQ(this.bqA.copy(A.q), G.q, it.blend);
    B.multiply(this.bm.compose(this.bpA, this.bqA, A.s));
    if (k > 0) {
      B.decompose(this.sp, this.sq, this.bs);
      this.sp.lerp(this.laidP, k);
      nlerpQ(this.sq, this.laidQ, k);
      B.compose(this.sp, this.sq, this.bs);
    }
    this.put('nomadStaff', it, B);
  }

  /** Step 13b: a held unit prop's frame in the world (the Spiritcaller's staff on the sword's bone), or null. */
  held(it: Handed, key: string, out: THREE.Matrix4): THREE.Matrix4 | null {
    const u = this.a.sexes[it.sex].units[key];
    const B = u && (it.body ? this.posed(it, u.bone, this.m4) : this.bone(it.sex, u.bone, it.clip, it.frame, this.m4));
    if (!B) return null;
    return out.compose(it.feet, it.q, this.sc.setScalar(it.scale)).multiply(B).multiply(u.m);
  }

  /** U10: the Spiritcaller's staff: a clip may carry its own grip (the strut's level carry: prop {kind 'staff', bone, m}),
   *  else the sword's grip. */
  heldStaff(it: Handed, out: THREE.Matrix4): THREE.Matrix4 | null {
    // In the hand as it is drawn, between frames and between clips; the grip itself slides from one clip's to the next's.
    const u = this.a.sexes[it.sex].units.sword, B = this.posed(it, u.bone, this.m4), w = it.clipB === undefined ? 0 : it.blend ?? 0;
    if (!B) return null;
    const A = this.gripOf(it.sex, it.clip), G = w > 0 ? this.gripOf(it.sex, it.clipB!) : A;
    this.bpA.copy(A.p).lerp(G.p, w);
    nlerpQ(this.bqA.copy(A.q), G.q, w);
    this.bm.compose(this.bpA, this.bqA, A.s);
    return out.compose(it.feet, it.q, this.sc.setScalar(it.scale)).multiply(B).multiply(this.bm);
  }
  private readonly staffGrip = new Map<string, { p: THREE.Vector3; q: THREE.Quaternion; s: THREE.Vector3 }>();
  /** How a clip holds the staff in the right hand (its own way, or as a sword is held). */
  private gripOf(sex: Sex, clip: string): { p: THREE.Vector3; q: THREE.Quaternion; s: THREE.Vector3 } {
    let g = this.staffGrip.get(clip);
    if (!g) {
      const S = this.a.sexes[sex], pr = (S.file.clips[clip] as any)?.prop;
      g = { p: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3() };
      (pr?.kind === 'staff' && pr.m ? new THREE.Matrix4().fromArray(pr.m) : S.units.sword.m).decompose(g.p, g.q, g.s);
      this.staffGrip.set(clip, g);
    }
    return g;
  }

  /** How strongly each tribe's Spiritcaller is casting (0..1): her tattoos' light. */
  private readonly spiritP: number[] = [0, 0, 0, 0];
  spiritPower(tribe: number, v: number): void { this.spiritP[tribe & 3] = v; }
  /** A bone in the pose drawn (person space, m), or null. */
  bonePose(it: Posed, name: string, out: THREE.Matrix4): THREE.Matrix4 | null { return this.posed(it, name, out); }

  /** A hand's palm in the world (the fire's source), or null. */
  palm(it: Posed & { feet: THREE.Vector3; q: THREE.Quaternion; scale: number }, side: 'l' | 'r', out: THREE.Vector3): THREE.Vector3 | null {
    const u = this.a.sexes[it.sex].units['flame_' + side];
    const B = u && this.posed(it, u.bone, this.m4);
    if (!B) return null;
    out.setFromMatrixPosition(B.multiply(u.m));
    return out.multiplyScalar(it.scale).applyQuaternion(it.q).add(it.feet);
  }

  end(): void {
    let draws = 0, tris = 0, crowd = 0, near = 0, props = 0;
    const fin = (b: Batch, count: boolean): void => {
      b.geom.instanceCount = b.n;
      b.mesh.visible = b.n > 0;
      if (b.n > 0) {
        b.inst.clearUpdateRanges();
        b.inst.addUpdateRange(0, b.n * INST_STRIDE);
        b.inst.needsUpdate = true;
        if (count) { draws++; tris += b.n * b.tris; }
      }
    };
    for (const b of this.crowd.values()) { fin(b, true); crowd += b.n; }
    for (const b of this.crowdShadow.values()) fin(b, false);
    for (const b of this.nearAll) fin(b, true);
    for (const b of this.nearSkin.values()) near += b.n;
    for (const p of this.props.values()) {
      p.mesh.count = p.n;
      p.mesh.visible = p.n > 0;
      if (p.n) {
        p.mesh.instanceMatrix.needsUpdate = true;
        if (p.tribe) p.tribe.needsUpdate = true;
        if (p.veil) p.veil.needsUpdate = true;
        if (p.mesh.instanceColor) p.mesh.instanceColor.needsUpdate = true;
        draws++;
        props += p.n;
      }
    }
    this.gpu.count.value = this.jobN;
    if (this.jobN) {
      this.gpu.jobs.clearUpdateRanges();
      this.gpu.jobs.addUpdateRange(0, this.jobN * JOB_FLOATS);
      // The ragdolls' rows, those used last frame cleared.
      const row = this.a.cols * 8, from = PEOPLE_CAP * JOB_FLOATS, rows = Math.max(this.bodyN, this.bodyWas);
      if (this.bodyWas > this.bodyN) (this.gpu.jobs.array as Float32Array).fill(0, from + this.bodyN * row, from + rows * row);
      if (rows) this.gpu.jobs.addUpdateRange(from, rows * row);
      this.bodyWas = this.bodyN;
      this.gpu.jobs.needsUpdate = true;
    }
    this.stats = { crowd, near, props, draws, triangles: tris };
  }

  compute(renderer: THREE.WebGPURenderer): void {
    if (this.jobN) renderer.compute(this.gpu.node);
    // (Once at the start with nobody in it: built at the first fall, it held up the first blast. Step 267.)
    if (this.bodyN || !this.fallenBuilt) renderer.compute(this.gpu.fallen);
    this.fallenBuilt = true;
  }
  private fallenBuilt = false;

  /** The first frames: every batch once (out of sight), so WebGPU builds the pipelines while the game loads. */
  warm(): void {
    const all: Batch[] = [...this.crowd.values(), ...this.crowdShadow.values(), ...this.nearAll];
    for (const b of all) if (b.n === 0) {
      const A = b.inst.array as Float32Array;
      A.fill(0, 0, INST_STRIDE);
      A[7] = 1;
      A[11] = 0;
      b.n = 1;
    }
  }
}
