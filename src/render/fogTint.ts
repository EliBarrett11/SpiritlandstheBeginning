/**
 * Step 14c: the fog of war's look, shared by the post pass (everything in the depth prepass) and the cut-out cards
 * that are not in it (tree leaves and far-tree impostors). A card darkens itself only where no ground is behind it
 * (against the sky), because where ground is behind it the post pass already darkens the pixel by that ground.
 */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { nightAt } from './lighting';
import { PLANET_RADIUS } from './planet';
import * as shared from './sharedUniforms';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
const { cameraPosition, cubeTexture, dot, float, mix, normalize, select, smoothstep, vec3 } = TSL as N;
const { uniform } = shared as N;

/** `on` 0 switches it off (the viewers, ?fog=0). */
export const fogU = {
  on: uniform(0),
  projInv: uniform(new THREE.Matrix4()),
  camWorld: uniform(new THREE.Matrix4()),
  /** Step 153: towards the sun (world), so the fog lies lighter and bluer over the night side. */
  sun: uniform(new THREE.Vector3(0, 1, 0)),
  /** At night, explored land keeps this share of its light (0.42 by day). */
  nightKnown: uniform(0.62),
  nightTint: uniform(new THREE.Vector3(0.82, 0.96, 1.22)),
  /** Never seen land at night: a deep blue instead of black. */
  nightUnknown: uniform(new THREE.Vector3(0.0024, 0.0042, 0.0085)),
};

/** Until the real fog map exists: one white texel a face (all seen, nothing darkened). */
const blank = (() => {
  const imgs = Array.from({ length: 6 }, () => new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1));
  const c = new THREE.CubeTexture(imgs as unknown as HTMLImageElement[]);
  c.format = THREE.RGBAFormat;
  c.type = THREE.UnsignedByteType;
  c.generateMipmaps = false;
  c.needsUpdate = true;
  return c;
})();
const cardNodes: N[] = [];

/** The fog map the cards read (the post pass gets it through Post.setFog). */
export function setCardFog(cube: THREE.CubeTexture | null): void {
  for (const n of cardNodes) n.value = cube ?? blank;
}

/** A colour under the fog at a world position, by the map's value f (1 seen, ~0.43 explored, 0 never seen). */
export function fogged(rgb: N, f: N, wp: N): { rgb: N; k: N } {
  const night = nightAt(wp, fogU.sun);
  const seen = smoothstep(0.62, 0.95, f);
  const known = smoothstep(0.08, 0.4, f);
  const lum = dot(rgb, vec3(0.2126, 0.7152, 0.0722));
  const dim = mix(vec3(lum), rgb, 0.4).mul(mix(vec3(0.42), fogU.nightTint.mul(fogU.nightKnown), night));
  return { rgb: mix(rgb.mul(0.045).add(fogU.nightUnknown.mul(night)), mix(dim, rgb, seen), known), k: mix(float(0.045), mix(float(0.42), float(1), seen), known) };
}

/**
 * A colour that is to show through the fog of war at its own strength (smoke seen from afar): brightened by as much as the
 * post pass darkens this pixel, by the ground behind it (`ground`: how far that ground is from the planet's middle; at the
 * wrong height the fog's edge is found in the wrong place). Over land never seen it stays a little dimmer, so the fog's soft
 * edge leaves no glaring spots in it. Nothing changes against the sky, or where the land is seen.
 */
export function throughFog(rgb: N, wp: N, ground: N): N {
  const o = cameraPosition, d = normalize(wp.sub(o)), b = dot(o, d), c = dot(o, o).sub(ground.mul(ground)), h = b.mul(b).sub(c);
  const node = cubeTexture(blank, o.add(d.mul(b.negate().sub(h.max(0).sqrt()))));
  cardNodes.push(node);
  const behind = b.lessThan(0).and(h.greaterThan(0));
  return rgb.div(select(behind, mix(float(1), fogged(rgb, node.r, wp).k.max(0.1), fogU.on), float(1)));
}

/** A cut-out card's final colour (world position wp) under the fog, where nothing solid is behind it. */
export function cardFog(rgb: N, wp: N): N {
  const node = cubeTexture(blank, wp);
  cardNodes.push(node);
  const o = cameraPosition;
  const d = normalize(wp.sub(o));
  const b = dot(o, d);
  const c = dot(o, o).sub((PLANET_RADIUS - 1) * (PLANET_RADIUS - 1));
  // The view ray, carried on past the card, meets the planet: the post pass fogs this pixel by the ground there.
  const groundBehind = b.lessThan(0).and(b.mul(b).sub(c).greaterThan(0));
  const k = select(groundBehind, float(0), fogU.on);
  return mix(rgb, fogged(rgb, node.r, wp).rgb, k);
}
