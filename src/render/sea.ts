import { fenMist, fenMistU, terrainKinds, washRise } from './terrainKinds';
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';

import type { Atmosphere } from './atmosphereGpu';
import { GRID_N } from '../sim/planetConstants';
import { classifyWater, LAKE } from '../sim/water';
import { dirToFace, type FaceST } from './terrainMath';
import { PLANET_RADIUS } from './planet';
import { ATMO } from './atmosphere';
import { uniform as passUniform } from './sharedUniforms';
import { shareNode } from './weatherKinds';
import { biteSea } from './hungerGround';
import { pathGlow, pathSea } from './pathGround';
import { fallAt, moonShade, rainRings, roughSea, skyShade, sunShade, uWindDir } from './weather';
import {
  LAKE_DEEP, FOAM_DEPTH_M, FOAM_EDGE_M, FOAM_LINE_DEPTH, FOAM_SPEED, MAX_WAVE_HEIGHT, OPAQUE_DEPTH, WATER_DEEP, WAVE_GROUPS, waveK, waveOmega,
} from './seaLook';

/* eslint-disable @typescript-eslint/no-explicit-any -- TSL node types are loose; the graph is checked when built. */
type N = any;
const {
  attribute, cameraPosition, clamp, cos, cubeTexture, dot, exp, float, length, max, mix, mx_noise_float,
  mx_noise_vec3, normalize, positionWorld, pow, reflect, sin, smoothstep, transformNormalToView, uniform, vec3,
} = TSL as any;

const R = PLANET_RADIUS;
/** Rings (out from below the camera) and segments (around) of the sea grid. */
const RINGS = 192;
const SEGMENTS = 256;
/** Height cube: texels per face edge (about 3.4 m at a face centre). */
const CUBE_N = 320;

/** Seconds of sea time (waves, foam, wet sand); shared with the ground shader. */
export const seaTime = passUniform(0);

/**
 * The sea: a camera-centred polar grid wrapped onto the sea-level sphere (fine rings under the camera, coarser
 * out to the horizon), moved by two groups of Gerstner swell, with fine ripples, sky reflection, the sun's
 * glitter path, depth colour and foam in the fragment shader.
 *
 * The ground below the water is tinted by the ground shader itself (it knows how deep it is); this surface adds
 * what the water surface does: reflection, glint, foam, and the opaque deep-water body where the seabed stops
 * being drawn.
 */
export class Sea {
  readonly mesh: THREE.Mesh;
  /** Ground height (m, red) and steepness (rise per metre, green) in every direction from the planet centre. */
  readonly heightCube: THREE.CubeTexture;
  private readonly uCentre = uniform(new THREE.Vector3(0, 1, 0));
  private readonly uE1 = uniform(new THREE.Vector3(1, 0, 0));
  private readonly uE2 = uniform(new THREE.Vector3(0, 0, 1));
  private readonly uThetaMax = uniform(0.2);
  private readonly uCurve = uniform(1);

  constructor(heightCube: THREE.CubeTexture, atmo: Atmosphere) {
    this.heightCube = heightCube;

    // Grid: s (0 at the centre, 1 at the horizon) and the angle around. Positions are made in the shader.
    const verts = (RINGS + 1) * SEGMENTS;
    const grid = new Float32Array(verts * 2);
    for (let r = 0; r <= RINGS; r++) {
      for (let k = 0; k < SEGMENTS; k++) {
        const i = r * SEGMENTS + k;
        grid[i * 2] = r / RINGS;
        grid[i * 2 + 1] = (k / SEGMENTS) * Math.PI * 2;
      }
    }
    const index: number[] = [];
    for (let r = 0; r < RINGS; r++) {
      for (let k = 0; k < SEGMENTS; k++) {
        const a = r * SEGMENTS + k;
        const b = r * SEGMENTS + ((k + 1) % SEGMENTS);
        const c = a + SEGMENTS;
        const d = b + SEGMENTS;
        index.push(a, c, b, b, c, d);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(verts * 3), 3));
    geo.setAttribute('grid', new THREE.BufferAttribute(grid, 2));
    geo.setIndex(index);

    // Physical material only for its specular-intensity control: the sun's own highlight is drawn by the
    // glitter below (compressed), so the lighting model's needle-sharp, unclamped one is turned off.
    const mat = new THREE.MeshPhysicalNodeMaterial();
    mat.specularIntensityNode = float(0);
    mat.name = 'sea';
    mat.transparent = true;
    mat.depthWrite = true;
    // Premultiplied: the shader's colour is added in full, the ground behind is kept by (1 - alpha).
    mat.blending = THREE.CustomBlending;
    mat.blendSrc = THREE.OneFactor;
    mat.blendDst = THREE.OneMinusSrcAlphaFactor;
    mat.blendSrcAlpha = THREE.OneFactor;
    mat.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
    mat.userData.ownSkyReflection = true; // the sky light skips its blurry stand-in reflection on the sea

    // ---- vertex: grid -> sphere, plus the swell near the camera
    const g = attribute('grid', 'vec2');
    const span = exp(this.uCurve).sub(1);
    const theta = this.uThetaMax.mul(exp(this.uCurve.mul(g.x)).sub(1)).div(span);
    const dir = this.uCentre.mul(cos(theta)).add(this.uE1.mul(cos(g.y)).add(this.uE2.mul(sin(g.y))).mul(sin(theta)));
    const base = dir.mul(R);
    const vdist = length(base.sub(cameraPosition));
    const wv = swell(base, dir, vdist, 4, 10);
    // Enclosed lakes have no swell.
    const lakeV = cubeTexture(this.heightCube, dir).level(0).b;
    // Step 90: nor has the fen's still black water, nearly.
    const kinds = terrainKinds();
    const fenV = kinds?.hasMire ? kinds.sample(dir).mire.mul(0.85) : float(0);
    // Step 98: on Saltshore's beaches the waves wash up the sand and slide back.
    const wash = (q: N, d: N): N => (kinds?.hasSalt ? washRise(q).mul(kinds.sampleSalt(normalize(q)).salt).mul(float(1).sub(smoothstep(0.7, 1.9, d))).mul(smoothstep(-1.0, -0.6, d)) : float(0));
    const washV = wash(base, cubeTexture(this.heightCube, dir).level(0).r.negate()).mul(float(1).sub(lakeV));
    // Step 101: bigger waves under a front, but not in the shallows (the water never comes farther up the land).
    const deepV = smoothstep(1, 5, cubeTexture(this.heightCube, dir).level(0).r.negate());
    mat.positionNode = base.add(wv.offset.mul(roughSea(base).mul(deepV).mul(0.8).add(1)).mul(float(1).sub(lakeV)).mul(float(1).sub(fenV))).add(dir.mul(washV)).add(dir.mul(pathSea(base).x)).add(dir.mul(biteSea(base, dir).element(0).x));

    // ---- fragment
    const p = positionWorld;
    const up = normalize(p);
    const dist = length(p.sub(cameraPosition)).toVar('seaDist');
    const view = normalize(cameraPosition.sub(p));
    // Swell slopes per pixel (no swimming: the grid moves, the wave field does not); fade each set out where it
    // is too small to see and let roughness take over.
    const sw = swell(p, up, dist, 25, 70);
    // Depth of water here (m), the steepness of the ground below and the lake mask, from the height cube.
    const hc = cubeTexture(this.heightCube, up).toVar('seaCube');
    const depth0 = hc.r.negate();
    const saltS = kinds?.hasSalt ? kinds.sampleSalt(up).salt.toVar('seaSalt') : float(0);
    const depth = (kinds?.hasSalt ? depth0.add(wash(p, depth0).mul(float(1).sub(clamp(hc.b, 0, 1)))) : depth0).toVar('seaDepth');

    const lake = clamp(hc.b, 0, 1).toVar('seaLake');
    // Step 90: the fen (Mirefen) is still water: no swell there.
    const kindAt = kinds?.sample(up);
    const fen = kinds?.hasMire ? kindAt!.mire.toVar('seaFen') : float(0);
    const open = float(1).sub(lake).mul(float(1).sub(fen.mul(0.85)));
    // Ripples: two octaves of 3D noise drifting with the wind; their slopes perturb the normal.
    const t = seaTime;
    const drift = vec3(0.55, 0.12, 0.4).mul(t);
    const r1 = mx_noise_vec3(p.mul(0.9).add(drift)).mul(float(1).sub(smoothstep(25, 90, dist))).mul(0.16);
    const r2 = mx_noise_vec3(p.mul(2.6).sub(drift.mul(1.7))).mul(float(1).sub(smoothstep(10, 35, dist))).mul(0.09);
    // Lakes: no swell, gentler ripples.
    // (Step 90: the fen's still water barely ripples.)
    const ripple = r1.mul(open.mul(0.5).add(0.5)).add(r2.mul(open.mul(0.3).add(0.7))).mul(float(1).sub(fen.mul(0.7)));
    // Step 101: the front's rough water (see the waves above), and rings where rain falls.
    const storm = roughSea(p).mul(open).toVar('seaStorm');
    // Sea's Hunger: the whirlpool, its foam and light, the eye.
    const bite = biteSea(p, view).toVar('seaBite'), bit = bite.element(0);
    const rings = rainRings(p, t).mul(max(fallAt(p), bit.w)).mul(shareNode(kindAt ?? null, depth.negate()).rain).mul(smoothstep(50, 18, dist)).mul(0.22);
    const slope = sw.slope.mul(storm.mul(smoothstep(1, 5, depth)).mul(0.8).add(1)).mul(open).add(ripple.sub(up.mul(dot(ripple, up))).mul(storm.mul(0.9).add(1)));
    const nrm = normalize(up.sub(slope).sub(bite.element(1).xyz).add(rings.sub(up.mul(dot(rings, up))))).toVar('seaN');
    mat.normalNode = transformNormalToView(nrm);
    // Roughness: glassy close up; wider glitter where the ripples fade (keeps the sun path, no shimmer), widest
    // from space for a soft glint.
    mat.roughnessNode = float(0.075).add(smoothstep(20, 120, dist).mul(0.08)).add(smoothstep(300, 2500, dist).mul(0.1));
    mat.metalnessNode = float(0);


    // Fresnel (Schlick, water F0 0.02).
    const nv = clamp(dot(nrm, view), 0, 1);
    const fres = float(0.02).add(float(0.98).mul(pow(float(1).sub(nv), 5))).toVar('seaF');

    // Foam (beach part as foamAmount in seaLook.ts, tested): wash lines coming in over the shallows, the shore line, and surf where waves hit steep rock.
    const breakup = mx_noise_float(p.mul(0.55).add(drift.mul(0.3))).mul(0.5).add(0.5);
    const fine = mx_noise_float(p.mul(2.2).sub(drift.mul(0.5))).mul(0.5).add(0.5);
    const phase = t.mul(FOAM_SPEED).add(breakup.mul(2.5));
    const shallow = float(1).sub(smoothstep(0, FOAM_DEPTH_M, depth));
    const edge = float(1).sub(smoothstep(0, FOAM_EDGE_M, depth));
    const line = pow(sin(phase.add(depth.div(FOAM_LINE_DEPTH).mul(Math.PI * 2))).mul(0.5).add(0.5), 6);
    const beach = clamp(edge.mul(0.6).add(line.mul(shallow).mul(shallow)), 0, 1).mul(smoothstep(0.0, 0.02, depth));
    // Surf where swell meets steep rock (step 4b): broken white water churning at the rock and draining back.
    // Distance to the rock (m) from depth / steepness of the ground below. Each surge (wave phase, drifting
    // along the coast) pushes the churn out to a few metres, then it drains back and tears into streaks; three
    // scales of moving noise break it into clumps, streaks and bubbles. Densest and brightest at the rock.
    // Distance from the nearest rock wall (m, baked into the cube's alpha).
    const shoreDist = hc.a.toVar('rockDist');
    const rocky = float(1).sub(smoothstep(14, 20, hc.a));
    const surge = sin(t.mul(1.05).add(dot(p, vec3(0.11, 0.07, 0.13))).add(breakup.mul(3.5))).mul(0.5).add(0.5).toVar('surge');
    const reach = float(2.5).add(surge.mul(surge).mul(7.0));
    const zone = float(1).sub(smoothstep(reach.mul(0.35), reach, shoreDist.add(breakup.sub(0.5).mul(1.5))));
    const n1 = mx_noise_float(p.mul(0.45).add(drift.mul(0.6))).mul(0.5).add(0.5);
    const n2 = mx_noise_float(p.mul(1.6).sub(drift.mul(1.4))).mul(0.5).add(0.5);
    const n3 = mx_noise_float(p.mul(5.0).add(drift.mul(2.6))).mul(0.5).add(0.5);
    const churn = n1.mul(0.35).add(n2.mul(0.4)).add(n3.mul(0.25));
    // Coverage: nearly solid at the rock during a surge, thinning outward and as it drains to streaks/bubbles.
    const dens = zone.mul(float(0.5).add(surge.mul(0.4))).mul(float(1).sub(smoothstep(0, reach, shoreDist).mul(0.5)));
    const thr = float(1).sub(dens);
    const clumps = smoothstep(thr.sub(0.04), thr.add(0.16), churn);
    // Lacing: a thin web of foam streaks (ridges of a drifting noise) left behind as the water drains back,
    // out past the churn, thinning with distance.
    const laceN = mx_noise_float(p.mul(vec3(0.9, 0.8, 1.0)).add(drift.mul(0.9)).add(n1.mul(1.4)));
    const lace = float(1).sub(smoothstep(0.02, 0.1, laceN.abs())).mul(float(1).sub(smoothstep(reach.mul(0.6), reach.mul(1.7), shoreDist)))
      .mul(float(1).sub(surge.mul(0.5))).mul(0.8);
    // Bubbles: fine speckle inside the foam (darker pits) and scattered just outside it.
    const bubbles = n3.mul(0.6).add(0.4).mul(smoothstep(0.2, 0.45, n2).mul(0.35).add(0.65));
    const surf = max(clumps.mul(bubbles), lace.mul(n2.mul(0.5).add(0.5))).mul(rocky).mul(smoothstep(-0.05, 0.05, depth)).toVar('surf');
    // Step 98: the front of each wave on Saltshore's sand: a lacy white edge a hand's depth wide, thinning as it slides back.
    const swash = kinds?.hasSalt
      ? saltS.mul(float(1).sub(smoothstep(0.03, 0.17, depth))).mul(smoothstep(0.0, 0.012, depth)).mul(smoothstep(0.42, 0.62, fine.mul(0.6).add(n3.mul(0.4)).add(float(1).sub(smoothstep(0.0, 0.05, depth)).mul(0.3)))).toVar('swash')
      : float(0);
    const beachFoam0 = clamp(beach.mul(smoothstep(0.38, 0.72, breakup.mul(0.55).add(fine.mul(0.45)).add(beach.mul(0.3)))), 0, 1);
    const beachFoam = max(beachFoam0, swash.mul(0.9));
    // Step 82: jungle swamps and shores are still water, nearly without foam. (Step 90: the fen's too.)
    const calm = (kinds?.hasJungle ? float(1).sub(kindAt!.jungle.mul(0.85)) : float(1)).mul(float(1).sub(fen.mul(0.9)));
    // Step 101: whitecaps: the highest crests of the swell break into streaks that run with the wind, on rough open water.
    const run = p.sub(uWindDir.mul(t.mul(2.2)));
    const high = dot(sw.offset, up);
    // Thin streaks along each crest: short with the wind, long across it.
    const streak = smoothstep(0.27, 0.46, mx_noise_float(run.add(uWindDir.mul(dot(run, uWindDir)).mul(2.6)).mul(0.24)).add(mx_noise_float(run.mul(0.06).add(5.3)).mul(0.35)));
    const caps = smoothstep(0.0, 0.13, high).mul(streak).mul(smoothstep(0.36, 0.6, fine.mul(0.45).add(n3.mul(0.55)))).mul(smoothstep(0.35, 0.9, storm)).mul(smoothstep(1.5, 5, depth)).mul(0.9).toVar('caps');
    // Rising Path: the water it throws back, and its light coming up from below.
    const risen = pathSea(p).toVar('seaPath');
    const foam = max(clamp(max(max(beachFoam, surf), caps), 0, 1).mul(open).mul(calm)
      .mul(float(1).sub(smoothstep(150, 600, dist)).mul(0.6).add(0.4)), clamp(max(risen.y, bit.y), 0, 1))
      .toVar('seaFoam');

    // Opaque deep-water body (the seabed stops being drawn below SEABED_CULL_M); lakes a little greener/darker.
    let body: ReturnType<typeof float> = smoothstep(OPAQUE_DEPTH[0], OPAQUE_DEPTH[1], depth);
    // Step 82: jungle water is tea-brown and murky, so even the shallows hide most of the mud below.
    if (kinds?.hasJungle) body = max(body, kindAt!.jungle.mul(smoothstep(0, 0.35, depth)).mul(0.8));
    // Step 90: the fen's peat water is black: a hand's depth already hides the bed.
    if (kinds?.hasMire) body = max(body, fen.mul(smoothstep(0, 0.22, depth)).mul(0.9));
    // Step 92: the Ashlands' sea is dark slate, cloudy with ash: the black sand below fades out within a metre.
    if (kinds?.hasAsh) body = max(body, kindAt!.ash.mul(float(1).sub(lake)).mul(smoothstep(0, 1.0, depth)).mul(0.8));
    let deep = mix(vec3(...WATER_DEEP), vec3(...LAKE_DEEP), lake);
    // Step 79: desert seas are a clearer, bluer teal.
    if (kinds?.hasDesert) deep = mix(deep, vec3(0.018, 0.085, 0.1), kindAt!.desert.mul(float(1).sub(lake)));
    // Step 82: jungle seas and swamps are a dark tea-brown.
    if (kinds?.hasJungle) deep = mix(deep, vec3(0.03, 0.022, 0.01), kindAt!.jungle.mul(float(1).sub(lake)));
    // Step 90: black peat water in the fen.
    if (kinds?.hasMire) deep = mix(deep, vec3(0.012, 0.011, 0.005), fen);
    // Step 92: the Ashlands' sea is a dark slate grey.
    if (kinds?.hasAsh) deep = mix(deep, vec3(0.016, 0.022, 0.026), kindAt!.ash.mul(float(1).sub(lake)));
    // Step 94: Emberleaf's sea keeps the woods' green-blue, a touch warmer and darker off its leafy shores.
    if (kinds?.hasEmber) deep = mix(deep, vec3(0.022, 0.036, 0.03), kindAt!.ember.mul(float(1).sub(lake)).mul(0.7));
    // Step 96: Stonecrown's sea is a cold steel blue.
    if (kinds?.hasStone) deep = mix(deep, vec3(0.012, 0.036, 0.052), kindAt!.stone.mul(float(1).sub(lake)).mul(0.8));
    // Step 98: Saltshore's is a clear bright blue.
    if (kinds?.hasSalt) deep = mix(deep, vec3(0.014, 0.11, 0.145), saltS.mul(float(1).sub(lake)).mul(0.85));
    // Step 90: duckweed: drifting green rafts on the fen's still water, thick along its edges and in the shallows, thinning
    // to scattered specks, with open black leads between. Two scales of speckle so a raft is made of tiny leaves.
    let weed: ReturnType<typeof float> = float(0);
    if (kinds?.hasMire) {
      const wd = drift.mul(0.04);
      const raft = mx_noise_float(p.mul(0.21).add(wd)).mul(0.55).add(mx_noise_float(p.mul(0.8).add(wd.mul(1.5))).mul(0.45)).mul(0.5).add(0.5);
      const cover = smoothstep(0.56, 0.66, raft.add(float(1).sub(smoothstep(0.05, 0.3, depth)).mul(0.22)));
      const speck = smoothstep(0.1, 0.35, mx_noise_float(p.mul(9).add(wd)).mul(0.5).add(0.5).add(cover.mul(0.5)).sub(0.25));
      // (Step 91: none on deep water, so the Drowned Hollow lies black and clear in the green.)
      weed = fen.mul(cover.mul(speck.mul(0.45).add(0.55))).mul(smoothstep(-0.02, 0.03, depth)).mul(smoothstep(2.2, 1.2, depth)).toVar('seaWeed');
    }
    // Step 101: a front's sea is darker and greyer.
    deep = mix(deep, vec3(dot(deep, vec3(0.3, 0.6, 0.1))).mul(vec3(0.6, 0.75, 0.8)), storm.mul(0.75).min(1));
    deep = deep.mul(float(1).sub(bit.z.mul(0.85)));
    body = max(body, bit.z);
    const notF = float(1).sub(fres);
    // Diffuse: the water body (lit like the ground) and foam (bright white surf, softer beach foam).
    const foamCol = mix(vec3(0.82, 0.84, 0.82), vec3(0.95, 0.96, 0.95), surf);
    // (Step 90: the fen's low mist lies over its water too.)
    const fm = kinds?.hasMire ? fenMist(p, float(0), dist).mul(fen).toVar('seaFenMist') : float(0);
    const water = mix(deep.mul(body).mul(notF), foamCol, foam);
    // (Duckweed: a matt layer of green leaves on top, a little paler and yellower at the speck tips.)
    const weedCol = mix(vec3(0.022, 0.05, 0.008), vec3(0.06, 0.1, 0.016), mx_noise_float(p.mul(4.3)).mul(0.5).add(0.5));
    mat.colorNode = kinds?.hasMire ? mix(water, weedCol, weed).mul(float(1).sub(fm)) : water;
    // Reflection of the sky.
    const refl = atmo.skyEnv(reflect(view.negate(), nrm), up).mul(skyShade()); // step 100: greyer under a weather front
    // Sun glint (step 4b): a soft path from the rippled surface, kept well below white, plus glitter: tiny facets
    // (a noise normal field whose cells grow with distance, so they stay a few pixels wide) that each catch the
    // sun in a needle-sharp highlight inside the path. Each sparkle is compressed, so none burns into a blob.
    const sunDir = atmo.uSunDir;
    const hv = normalize(view.add(sunDir));
    const ndh = clamp(dot(nrm, hv), 0, 1);
    const wide = mix(float(260), float(45), smoothstep(40, 2500, dist));
    const path = exp(ndh.sub(1).mul(wide));
    const cellM = clamp(dist.mul(0.006), 0.08, 12);
    const sparkN = mx_noise_vec3(p.div(cellM).add(drift.mul(1.6))).mul(0.22);
    const nS = normalize(nrm.add(sparkN.sub(up.mul(dot(sparkN, up)))));
    const sparkle = exp(clamp(dot(nS, hv), 0, 1).sub(1).mul(2200)).mul(exp(ndh.sub(1).mul(wide.mul(0.25))));
    const fSun = float(0.02).add(float(0.98).mul(pow(float(1).sub(clamp(dot(view, hv), 0, 1)), 5)));
    const sunUp = smoothstep(-0.05, 0.05, dot(up, sunDir));
    const sunCol = atmo.transmittanceAt(p, sunDir).mul(ATMO.sunIntensity).mul(vec3(1, 0.97, 0.9)).mul(sunShade());
    const sp = sparkle.mul(fSun).mul(60);
    const gl = path.mul(fSun).mul(4).add(sp.div(sp.mul(0.45).add(1))).mul(sunUp).mul(float(1).sub(foam));
    const glint = sunCol.mul(gl).mul(0.5);
    // A little glow in the surf (spray and light scattered inside the foam), so it stays white in a cliff's shade.
    const spray = sunCol.mul(surf.mul(foam).mul(0.06)).mul(sunUp.mul(0.85).add(0.15));
    // Step 8: the moon's path on the sea at night: the same soft path and glitter, cool and faint, only with the
    // moon up and the sun down.
    const moonDir = atmo.uMoonDir;
    const hm = normalize(view.add(moonDir));
    const ndm = clamp(dot(nrm, hm), 0, 1);
    const mPath = exp(ndm.sub(1).mul(wide.mul(0.8)));
    const mSpark = exp(clamp(dot(nS, hm), 0, 1).sub(1).mul(2200)).mul(exp(ndm.sub(1).mul(wide.mul(0.2))));
    const fMoon = float(0.02).add(float(0.98).mul(pow(float(1).sub(clamp(dot(view, hm), 0, 1)), 5)));
    const moonOn = smoothstep(-0.02, 0.08, dot(up, moonDir)).mul(smoothstep(0.05, -0.12, dot(up, sunDir)));
    const msp = mSpark.mul(fMoon).mul(60);
    const mGl = mPath.mul(fMoon).mul(4).add(msp.div(msp.mul(0.45).add(1))).mul(moonOn).mul(float(1).sub(foam));
    const moonGlint = vec3(0.62, 0.72, 0.9).mul(mGl).mul(1.6).mul(moonShade());
    const shine = refl.mul(fres).mul(float(1).sub(foam)).add(glint).add(spray).add(moonGlint).add(pathGlow.mul(risen.z)).add(bite.element(2).xyz.mul(float(1).sub(foam)));
    const alpha = clamp(fres.add(notF.mul(max(body, foam))).add(gl.mul(0.5)), 0, 1);
    // Step 90: the fen's low mist lies over its water too (premultiplied: the mist's own light, at the mist's share).
    mat.emissiveNode = kinds?.hasMire ? shine.mul(float(1).sub(weed.mul(0.85))).mul(float(1).sub(fm)).add(fenMistU.colour.mul(fm)) : shine;
    mat.opacityNode = kinds?.hasMire ? max(max(alpha, weed), fm) : alpha;

    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.name = 'sea';
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.renderOrder = 5; // after the ground it shows through
    void MAX_WAVE_HEIGHT;
  }

  /** Recentres the grid under the camera and sizes it to the horizon. */
  update(camera: THREE.PerspectiveCamera, timeS: number): void {
    seaTime.value = timeS;
    const c = camera.position;
    const len = c.length();
    const alt = Math.max(0.5, len - R);
    const n = this.uCentre.value.copy(c).divideScalar(len);
    // A tangent frame from the world axis least aligned with the centre.
    const ax = Math.abs(n.x) < 0.6 ? _x : _z;
    this.uE1.value.crossVectors(ax, n).normalize();
    this.uE2.value.crossVectors(n, this.uE1.value);
    // Out to the horizon, plus a margin of 28 m.
    const thetaMax = Math.min(Math.PI * 0.6, Math.acos(R / (R + alt)) + 28 / R);
    this.uThetaMax.value = thetaMax;
    // Ring spacing under the camera follows the height (0.12 m at the closest zoom); solve the curve for it.
    const first = THREE.MathUtils.clamp(alt * 0.03, 0.12, 4);
    const want = (first * RINGS) / (R * thetaMax); // a / (e^a - 1) must equal this
    let a = 1e-3;
    if (want < 1) {
      let lo = 1e-3;
      let hi = 40;
      for (let i = 0; i < 40; i++) {
        const m = (lo + hi) / 2;
        if (m / Math.expm1(m) > want) lo = m;
        else hi = m;
      }
      a = (lo + hi) / 2;
    }
    this.uCurve.value = a;
  }
}

const _x = new THREE.Vector3(1, 0, 0);
const _z = new THREE.Vector3(0, 0, 1);

/**
 * The two swell groups at world point p with unit up `up`: the surface offset (vertical and the Gerstner
 * sideways sway) and the surface slope (for the normal). Each set fades between fadeA and fadeB wavelengths of
 * distance from the camera.
 */
function swell(p: N, up: N, dist: N, fadeA: number, fadeB: number): { offset: N; slope: N } {
  const wx = pow(float(1).sub(up.x.mul(up.x)), 2);
  const wz = pow(float(1).sub(up.z.mul(up.z)), 2);
  const wsum = max(wx.add(wz), 1e-4);
  let offset: N = vec3(0);
  let slope: N = vec3(0);
  WAVE_GROUPS.forEach((group, gi) => {
    const gw = (gi === 0 ? wx : wz).div(wsum);
    for (const w of group) {
      const k = waveK(w);
      const d = vec3(...w.dir);
      const fade = float(1).sub(smoothstep(w.length * fadeA, w.length * fadeB, dist));
      const amp = gw.mul(w.amp).mul(fade);
      const th = dot(d, p).mul(k).sub(seaTime.mul(waveOmega(w))).add(w.phase);
      const along = d.sub(up.mul(dot(d, up)));
      const h = along.div(max(length(along), 1e-4));
      offset = offset.add(up.mul(amp.mul(sin(th)))).add(h.mul(amp.mul(w.steep).mul(cos(th))));
      slope = slope.add(h.mul(amp.mul(k).mul(cos(th))));
    }
  });
  return { offset, slope };
}

/**
 * Bakes the ground height (m) and steepness into a half-float cube map (WebGPU cube face order and axes; the
 * lookup in three.js flips x, which the bake undoes).
 */
/**
 * How much "lake" each direction is (0 open sea or dry land, 1 an enclosed lake), from the rules' water map:
 * lake points spread two grid points onto their shores (so lake shores get no surf either), then bilinear.
 */
export function lakeField(heights: Int32Array[]): (x: number, y: number, z: number) => number {
  const water = classifyWater(heights);
  const S = GRID_N + 1;
  const grid = water.kind.map((kind) => {
    const out = new Float32Array(S * S);
    for (let j = 0; j < S; j++) {
      for (let i = 0; i < S; i++) {
        if (kind[j * S + i] !== LAKE) continue;
        for (let b = Math.max(0, j - 2); b <= Math.min(GRID_N, j + 2); b++)
          for (let a = Math.max(0, i - 2); a <= Math.min(GRID_N, i + 2); a++) out[b * S + a] = 1;
      }
    }
    return out;
  });
  const fst: FaceST = { face: 0, s: 0, t: 0 };
  return (x, y, z) => {
    const f = dirToFace(x, y, z, fst);
    const s = Math.min(GRID_N - 1e-6, Math.max(0, f.s));
    const t = Math.min(GRID_N - 1e-6, Math.max(0, f.t));
    const i = Math.floor(s);
    const j = Math.floor(t);
    const u = s - i;
    const v = t - j;
    const g = grid[f.face];
    const a = g[j * S + i] + (g[j * S + i + 1] - g[j * S + i]) * u;
    const b = g[(j + 1) * S + i] + (g[(j + 1) * S + i + 1] - g[(j + 1) * S + i]) * u;
    return a + (b - a) * v;
  };
}

export function bakeHeightCube(
  ground: (x: number, y: number, z: number) => number,
  lake: (x: number, y: number, z: number) => number = () => 0,
): THREE.CubeTexture {
  const n = CUBE_N;
  texelSpans(); // at load, not on the first spell
  const heights: Float32Array[] = [];
  for (let f = 0; f < 6; f++) {
    const h = new Float32Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) h[j * n + i] = ground(...texelDir(f, i, j));
    heights.push(h);
  }
  return finishCube(heights, lake);
}

/** The world direction a texel (face, i, j) of the height cube holds. */
export function texelDir(face: number, i: number, j: number, n = CUBE_N): [number, number, number] {
  {
    const sc = ((i + 0.5) / n) * 2 - 1;
    const tc = ((j + 0.5) / n) * 2 - 1;
    let x: number, y: number, z: number;
    switch (face) {
      case 0: [x, y, z] = [1, -tc, -sc]; break;
      case 1: [x, y, z] = [-1, -tc, sc]; break;
      case 2: [x, y, z] = [sc, 1, tc]; break;
      case 3: [x, y, z] = [sc, -1, -tc]; break;
      case 4: [x, y, z] = [sc, -tc, 1]; break;
      default: [x, y, z] = [-sc, -tc, -1]; break;
    }
    const l = Math.hypot(x, y, z);
    return [-x / l, y / l, z / l]; // undo the lookup's x flip
  }
}

function finishCube(heights: Float32Array[], lake: (x: number, y: number, z: number) => number): THREE.CubeTexture {
  const n = CUBE_N;
  const dir = texelDir;
  const images = heights.map((h, f) => {
    const data = new Uint16Array(n * n * 4);
    const steepness = new Float32Array(n * n);
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const k = j * n + i;
        // Steepness from neighbours within the face (metres between texel centres from their directions).
        const i0 = Math.max(0, i - 1), i1 = Math.min(n - 1, i + 1);
        const j0 = Math.max(0, j - 1), j1 = Math.min(n - 1, j + 1);
        const da = angle(dir(f, i0, j), dir(f, i1, j)) * R;
        const db = angle(dir(f, i, j0), dir(f, i, j1)) * R;
        const gx = (h[j * n + i1] - h[j * n + i0]) / Math.max(da, 1e-3);
        const gy = (h[j1 * n + i] - h[j0 * n + i]) / Math.max(db, 1e-3);
        steepness[k] = Math.min(8, Math.hypot(gx, gy));
        data[k * 4] = THREE.DataUtils.toHalfFloat(Math.max(-60, Math.min(80, h[k])));
        data[k * 4 + 1] = THREE.DataUtils.toHalfFloat(steepness[k]);
        data[k * 4 + 2] = THREE.DataUtils.toHalfFloat(lake(...dir(f, i, j)));
      }
    }
    const rock = rockDistance(h, steepness, n, angle(dir(f, n / 2 - 1, n / 2), dir(f, n / 2, n / 2)) * R);
    for (let k = 0; k < n * n; k++) data[k * 4 + 3] = THREE.DataUtils.toHalfFloat(rock[k]);
    void f;
    const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat, THREE.HalfFloatType);
    return t;
  });
  const cube = new THREE.CubeTexture(images as unknown as HTMLImageElement[]);
  cube.format = THREE.RGBAFormat;
  cube.type = THREE.HalfFloatType;
  cube.magFilter = THREE.LinearFilter;
  cube.minFilter = THREE.LinearFilter;
  cube.generateMipmaps = false;
  cube.needsUpdate = true;
  cube.userData.heights = heights;
  return cube;
}

/**
 * Step 12a: a land spell changed the ground round a direction: the height cube is baked again in a window of
 * radiusM round it (height, steepness, lake) and the rock distance 24 m further out, so the sea's depth, surf and
 * foam follow the new coast. Only the face the centre is on (a window crossing a face edge keeps the rest).
 * Returns the texels written.
 */
export function rebakeHeightCube(
  cube: THREE.CubeTexture,
  ground: (x: number, y: number, z: number) => number,
  lake: (x: number, y: number, z: number) => number,
  centre: readonly number[],
  radiusM: number,
): number {
  const n = CUBE_N;
  const heights = cube.userData.heights as Float32Array[] | undefined;
  if (!heights) return 0;
  const [f, ci, cj] = cubeTexelOf(centre[0], centre[1], centre[2], n);
  const texelM = angle(texelDir(f, n / 2 - 1, n / 2), texelDir(f, n / 2, n / 2)) * R;
  const cap = Math.ceil(ROCK_DIST_CAP / texelM) + 1;
  const r1 = Math.ceil(radiusM / texelM) + 2;
  const box = (r: number): number[] => [Math.max(0, Math.floor(ci - r)), Math.max(0, Math.floor(cj - r)), Math.min(n - 1, Math.ceil(ci + r)), Math.min(n - 1, Math.ceil(cj + r))];
  const [a0, b0, a1, b1] = box(r1);
  const h = heights[f];
  const span = texelSpans();
  for (let j = b0; j <= b1; j++) for (let i = a0; i <= a1; i++) h[j * n + i] = ground(...texelDir(f, i, j));
  const img = (cube.images as unknown as THREE.DataTexture[])[f];
  const data = img.image.data as unknown as Uint16Array;
  const H = THREE.DataUtils.toHalfFloat;
  // Height and steepness of the window and one texel round it (its neighbours changed); the lake in the window.
  const [s0, t0, s1, t1] = box(r1 + 1);
  for (let j = t0; j <= t1; j++)
    for (let i = s0; i <= s1; i++) {
      const k = j * n + i;
      const i0 = Math.max(0, i - 1), i1 = Math.min(n - 1, i + 1);
      const j0 = Math.max(0, j - 1), j1 = Math.min(n - 1, j + 1);
      const gx = (h[j * n + i1] - h[j * n + i0]) * span.a[k];
      const gy = (h[j1 * n + i] - h[j0 * n + i]) * span.b[k];
      data[k * 4] = H(Math.max(-60, Math.min(80, h[k])));
      data[k * 4 + 1] = H(Math.min(8, Math.hypot(gx, gy)));
      if (i >= a0 && i <= a1 && j >= b0 && j <= b1) data[k * 4 + 2] = H(lake(...texelDir(f, i, j)));
    }
  // Rock distance: sources looked for in a window two caps wider, written back one cap wider.
  const [u0, v0, u1, v1] = box(r1 + 2 * cap);
  const w = u1 - u0 + 1, hh = v1 - v0 + 1;
  const sub = new Float32Array(w * hh), steep = new Float32Array(w * hh);
  const F = THREE.DataUtils.fromHalfFloat;
  for (let j = v0; j <= v1; j++)
    for (let i = u0; i <= u1; i++) {
      sub[(j - v0) * w + i - u0] = h[j * n + i];
      steep[(j - v0) * w + i - u0] = F(data[(j * n + i) * 4 + 1]);
    }
  const rock = rockDistanceRect(sub, steep, w, hh, texelM);
  const [p0, q0, p1, q1] = box(r1 + cap);
  for (let j = q0; j <= q1; j++) for (let i = p0; i <= p1; i++) data[(j * n + i) * 4 + 3] = H(rock[(j - v0) * w + i - u0]);
  img.needsUpdate = true;
  cube.needsUpdate = true;
  return (a1 - a0 + 1) * (b1 - b0 + 1);
}

/**
 * 1 / metres between each texel's two neighbours across (a) and down (b): the same on every face (the faces are
 * alike), worked out once for the re-bakes.
 */
let spans: { a: Float32Array; b: Float32Array } | null = null;
function texelSpans(): { a: Float32Array; b: Float32Array } {
  if (spans) return spans;
  const n = CUBE_N;
  const a = new Float32Array(n * n), b = new Float32Array(n * n);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const i0 = Math.max(0, i - 1), i1 = Math.min(n - 1, i + 1);
      const j0 = Math.max(0, j - 1), j1 = Math.min(n - 1, j + 1);
      a[j * n + i] = 1 / Math.max(angle(texelDir(0, i0, j), texelDir(0, i1, j)) * R, 1e-3);
      b[j * n + i] = 1 / Math.max(angle(texelDir(0, i, j0), texelDir(0, i, j1)) * R, 1e-3);
    }
  spans = { a, b };
  return spans;
}

/** Face and texel of a unit direction in the height cube (the inverse of texelDir). */
function cubeTexelOf(x: number, y: number, z: number, n: number): [number, number, number] {
  const sx = -x, sy = y, sz = z;
  const ax = Math.abs(sx), ay = Math.abs(sy), az = Math.abs(sz);
  let f: number, sc: number, tc: number;
  if (ax >= ay && ax >= az) {
    if (sx > 0) { f = 0; sc = -sz / ax; tc = -sy / ax; } else { f = 1; sc = sz / ax; tc = -sy / ax; }
  } else if (ay >= az) {
    if (sy > 0) { f = 2; sc = sx / ay; tc = sz / ay; } else { f = 3; sc = sx / ay; tc = -sz / ay; }
  } else if (sz > 0) { f = 4; sc = sx / az; tc = -sy / az; } else { f = 5; sc = -sx / az; tc = -sy / az; }
  return [f, ((sc + 1) / 2) * n - 0.5, ((tc + 1) / 2) * n - 0.5];
}


/** Metres the surf can reach from rock; the rock distance is capped here. */
const ROCK_DIST_CAP = 24;

/**
 * Distance (m, capped) from each texel to the nearest steep shore texel: above or just below sea level and
 * steeper than about 30 degrees (cliffs and rock walls, not beaches). Two-pass chamfer distance within the face.
 */
function rockDistance(h: Float32Array, steep: Float32Array, n: number, texelM: number): Float32Array {
  return rockDistanceRect(h, steep, n, n, texelM);
}

function rockDistanceRect(h: Float32Array, steep: Float32Array, n: number, rows: number, texelM: number): Float32Array {
  const d = new Float32Array(n * rows);
  for (let k = 0; k < n * rows; k++) d[k] = h[k] > -1.5 && steep[k] > 0.6 ? 0 : ROCK_DIST_CAP;
  const a = texelM;
  const b = texelM * Math.SQRT2;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      let v = d[k];
      if (i > 0) v = Math.min(v, d[k - 1] + a);
      if (j > 0) {
        v = Math.min(v, d[k - n] + a);
        if (i > 0) v = Math.min(v, d[k - n - 1] + b);
        if (i < n - 1) v = Math.min(v, d[k - n + 1] + b);
      }
      d[k] = v;
    }
  }
  for (let j = rows - 1; j >= 0; j--) {
    for (let i = n - 1; i >= 0; i--) {
      const k = j * n + i;
      let v = d[k];
      if (i < n - 1) v = Math.min(v, d[k + 1] + a);
      if (j < rows - 1) {
        v = Math.min(v, d[k + n] + a);
        if (i < n - 1) v = Math.min(v, d[k + n + 1] + b);
        if (i > 0) v = Math.min(v, d[k + n - 1] + b);
      }
      d[k] = v;
    }
  }
  return d;
}

function angle(a: readonly number[], b: readonly number[]): number {
  return Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]));
}
