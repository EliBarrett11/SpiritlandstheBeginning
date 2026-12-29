/**
 * Step 14c: the fog of war's look, shared by the post pass (everything in the depth prepass) and the cut-out cards
 * that are not in it (tree leaves and far-tree impostors). A card darkens itself only where no ground is behind it
 * (against the sky), because where ground is behind it the post pass already darkens the pixel by that ground.
 */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { nightAt } from './lighting';
import { PLANET_RADIUS } from './planet';
import { CUTOUT_LAYER } from './trees';
import * as shared from './sharedUniforms';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
const { abs, bool, cameraPosition, cross, cubeTexture, dot, float, Fn, If, mix, modelWorldMatrix, mrt, normalize, positionLocal, positionWorld, select, smoothstep, vec3, vec4 } = TSL as N;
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
  /** Step 219: land and sea nobody of yours has seen: a bare relief, the same everywhere (scene units), and at night.
   * Near black (step 239, Elliott): only the hills and the coasts still stand out a little. */
  unknownLand: uniform(new THREE.Vector3(0.0105, 0.011, 0.012)),
  unknownSea: uniform(new THREE.Vector3(0.0016, 0.0027, 0.0045)),
  unknownNight: uniform(new THREE.Vector3(0.34, 0.38, 0.48)),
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

/**
 * Step 219: land and sea where the tribe has never been: only their shape, as if modelled in clay, from the ground's
 * height map as it was last seen (sea.ts: metres above the sea). Nothing of the picture itself is used, so nothing under
 * the fog can show: no plants, no terrain colours, no buildings or fires. Lit from the upper left of the screen, by day
 * and by night, so the shape always reads.
 */
export function unknownLand(wp: N, heights: THREE.CubeTexture, night: N): N {
  const STEP = 2.6;
  const at = (d: N): N => cubeTexture(heights, d).level(0).r;
  const n = normalize(wp).toVar();
  const e1 = normalize(cross(select(abs(n.y).lessThan(0.9), vec3(0, 1, 0), vec3(1, 0, 0)), n)).toVar(), e2 = cross(n, e1).toVar();
  const s = STEP / PLANET_RADIUS;
  const h = at(n).toVar();
  // (The sea is flat: its bed does not show.)
  const g = (d: N): N => at(n.add(d.mul(s))).max(0).sub(at(n.sub(d.mul(s))).max(0)).div(STEP * 2);
  const slope = normalize(n.sub(e1.mul(g(e1)).add(e2.mul(g(e2))).mul(1.5)));
  const m = fogU.camWorld, light = normalize(m.mul(vec4(-0.62, 0.62, 0.48, 0)).xyz.add(n.mul(0.35)));
  const shade = dot(slope, light).max(0);
  const land = fogU.unknownLand.mul(shade.mul(0.85).add(0.22)).mul(smoothstep(0, 32, h).mul(0.35).add(0.9));
  // Shallows a little lighter, and a thin pale line along the coast.
  const sea = fogU.unknownSea.mul(smoothstep(-14, 0, h).mul(0.7).add(0.75)).mul(dot(n, light).max(0).mul(0.5).add(0.6));
  const coast = smoothstep(0.9, 0, abs(h.sub(0.2))).mul(0.35).add(1);
  return mix(sea, land, smoothstep(-0.25, 0.25, h)).mul(coast).mul(mix(vec3(1), fogU.unknownNight, night));
}

/** Step 219: a nomad's smoke, seen from afar, over land never seen (it is meant to be: the player's Spiritcaller reads it). */
const smokeOver = (night: N): N => mix(vec3(0.4, 0.4, 0.39), vec3(0.05, 0.062, 0.085), night);

/**
 * The whole picture under the fog (post.ts): `f` the map's value behind the pixel, `mask` the scene pass's outline target,
 * where leaf cards leave their own fog value (leafMask) and smoke how much it covers (smokeMask), as neither is in the
 * depth picture. `sky` 1 where nothing solid is behind.
 */
export function fogPicture(rgb: N, f: N, wp: N, sky: N, mask: N, heights: THREE.CubeTexture): N {
  return Fn(() => {
    const night = nightAt(wp, fogU.sun);
    const cover = mask.g, isLeaf = mask.b.greaterThan(cover.mul(0.45)).and(cover.greaterThan(0.02));
    const leaf = select(isLeaf, cover, float(0)).toVar();
    const ground = fogged(rgb, f, wp), card = fogged(rgb, mask.b.div(cover.max(1e-3)).mul(2).sub(1).clamp(0, 1), wp);
    const land = vec4(ground.rgb, ground.k).toVar();
    If(f.lessThan(0.4).and(sky.lessThan(0.5)).and(fogU.on.greaterThan(0.5)), () => {
      const known = smoothstep(0.08, 0.4, f);
      const bare = mix(unknownLand(wp, heights, night), smokeOver(night), select(isLeaf, float(0), cover));
      land.assign(vec4(land.rgb.add(bare.mul(float(1).sub(known))), land.a));
    });
    const behind = mix(land, vec4(rgb, 1), sky);
    return mix(vec4(rgb, 1), mix(behind, vec4(card.rgb, card.k), leaf), fogU.on);
  })();
}

/** Step 219: what a leaf card or far tree leaves in the outline target: its own place in the fog. */
export function leafMask(wp: N): N {
  const node = cubeTexture(blank, wp);
  cardNodes.push(node);
  return mrt({ outline: vec4(0, 1, node.r.mul(0.5).add(0.5), 1) });
}
/** Step 219: and what smoke seen through the fog leaves: how much of the pixel it covers. */
export function smokeMask(opacity: N): N {
  return mrt({ outline: vec4(0, 1, 0, opacity) });
}

/**
 * See-through things are left out of the depth pass (post.ts draws everything of layer 0 in it as if it were solid): the
 * fog of war and the ambient shade read it, and a spell under the fog would stand there as a grey shape.
 */
export function offDepth(root: THREE.Object3D): void {
  root.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
    if (m && (Array.isArray(m) ? m : [m]).every((x) => x.transparent) && o.layers.mask === 1) o.layers.set(CUTOUT_LAYER);
  });
}

const hiddenIn = new WeakSet<THREE.Material>();
/**
 * Step 219: hides what stands or moves where the player may not see it, by the fog map (`cube`), for everything drawn in
 * `root`. 'unknown': things of the land itself (rocks, landmarks): not drawn where the tribe has never been, so none
 * stands out against the sky. 'live': spells, fires, animals: only drawn where the tribe sees now. Solid and small things
 * are drawn as nothing (their corners all in one place); see-through effects are cut pixel by pixel (`cut`), so a wide one
 * ends at the fog's edge. Call it before the shaders are built; again for materials made later (each is done once).
 */
export function hideInFog(root: THREE.Object3D, cube: THREE.CubeTexture, what: 'unknown' | 'live', cut = false): void {
  root.traverse((o) => {
    const mats = (o as THREE.Mesh).material as N;
    for (const m of Array.isArray(mats) ? mats : mats ? [mats] : []) {
      if (hiddenIn.has(m)) continue;
      hiddenIn.add(m);
      const from = what === 'live' ? 0.62 : 0.03;
      // (Something solid is also in the depth pass, which knows no mask: it goes corner by corner. One of many copies cannot.)
      if (cut && (m.transparent || (o as THREE.InstancedMesh).isInstancedMesh)) {
        const seen = cubeTexture(cube, positionWorld).r.greaterThan(from);
        m.maskNode = m.maskNode ? bool(m.maskNode).and(seen) : seen;
        if (m.maskShadowNode) m.maskShadowNode = bool(m.maskShadowNode).and(seen);
      } else {
        const wrap = (node: N | null): N => Fn(() => {
          const p = vec3(node ?? positionLocal).toVar();
          return select(cubeTexture(cube, modelWorldMatrix.mul(vec4(p, 1)).xyz).level(0).r.greaterThan(from), p, vec3(0));
        })();
        m.positionNode = wrap(m.positionNode ?? null);
        if (m.castShadowPositionNode) m.castShadowPositionNode = wrap(m.castShadowPositionNode);
      }
      m.needsUpdate = true;
    }
  });
}

/**
 * A colour under the fog at a world position, by the map's value f (1 seen, ~0.43 explored, 0 never seen: nothing of it is
 * left; the relief of unknownLand is laid there instead).
 */
export function fogged(rgb: N, f: N, wp: N): { rgb: N; k: N } {
  const night = nightAt(wp, fogU.sun);
  const seen = smoothstep(0.62, 0.95, f);
  const known = smoothstep(0.08, 0.4, f);
  const lum = dot(rgb, vec3(0.2126, 0.7152, 0.0722));
  const dim = mix(vec3(lum), rgb, 0.4).mul(mix(vec3(0.42), fogU.nightTint.mul(fogU.nightKnown), night));
  return { rgb: mix(dim, rgb, seen).mul(known), k: mix(float(0.42), float(1), seen).mul(known) };
}

/**
 * A colour that is to show through the fog of war at its own strength (smoke seen from afar): brightened by as much as the
 * post pass darkens this pixel, by the ground behind it (`ground`: how far that ground is from the planet's middle; at the
 * wrong height the fog's edge is found in the wrong place). Over land never seen the post pass lays it on by itself
 * (smokeMask). Nothing changes against the sky, or where the land is seen.
 */
export function throughFog(rgb: N, wp: N, ground: N): N {
  const o = cameraPosition, d = normalize(wp.sub(o)), b = dot(o, d), c = dot(o, o).sub(ground.mul(ground)), h = b.mul(b).sub(c);
  const node = cubeTexture(blank, o.add(d.mul(b.negate().sub(h.max(0).sqrt()))));
  cardNodes.push(node);
  const behind = b.lessThan(0).and(h.greaterThan(0));
  return rgb.div(select(behind, mix(float(1), fogged(rgb, node.r, wp).k.max(0.4), fogU.on), float(1)));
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
