/**
 * Spell book, batch 1: the Rushing Tide's standing water. Each tide is one disc on the sphere at the water's surface
 * height (the rules' floodTop), a little wider than the flooded area: the ground higher than the water hides it, so
 * the drawn edge follows the land. It rises over a second and a half, ripples gently (a moving normal), and drains
 * (sinks and fades) over its last three seconds. Muddy, shallow-looking water: a brown-green tint, low opacity at
 * the rim (a radial alpha map). One draw a live tide.
 */
import * as THREE from 'three/webgpu';
import { LAND } from '../sim/spells';
import { R } from './terrainMath';

const RISE_S = 1.5;
const DRAIN_S = 3;
const RINGS = 24;
const SEGS = 64;
/** The disc's radius (m): the flooded radius and a margin. */
const DISC_M = LAND.tide.radiusCm / 100 + 2;

function rimAlpha(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.82, 'rgba(255,255,255,0.95)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

interface Live {
  readonly mesh: THREE.Mesh;
  readonly mat: THREE.MeshStandardMaterial;
  readonly up: THREE.Vector3;
  readonly topM: number;
  readonly t0: number;
  readonly until: number;
}

export class TideWater {
  readonly group = new THREE.Group();
  private readonly live = new Map<number, Live>();
  private readonly geo: THREE.BufferGeometry;
  private readonly alpha = rimAlpha();

  constructor() {
    // A flat disc of unit radius in xz (y up), with uv for the rim alpha; placed and bent onto the sphere per tide.
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    pos.push(0, 0, 0);
    uv.push(0.5, 0.5);
    for (let r = 1; r <= RINGS; r++)
      for (let k = 0; k < SEGS; k++) {
        const a = (k / SEGS) * Math.PI * 2, s = r / RINGS;
        // Bent to the sphere (the drop at distance d is about d^2 / 2R, here in the disc's own units).
        const d = s * DISC_M;
        pos.push(Math.cos(a) * s, -(d * d) / (2 * R), Math.sin(a) * s);
        uv.push(0.5 + Math.cos(a) * s * 0.5, 0.5 + Math.sin(a) * s * 0.5);
      }
    const at = (r: number, k: number): number => (r === 0 ? 0 : 1 + (r - 1) * SEGS + (k % SEGS));
    for (let r = 0; r < RINGS; r++)
      for (let k = 0; k < SEGS; k++) {
        if (r === 0) idx.push(0, at(1, k + 1), at(1, k));
        else idx.push(at(r, k), at(r, k + 1), at(r + 1, k + 1), at(r, k), at(r + 1, k + 1), at(r + 1, k));
      }
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    this.geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    this.geo.setIndex(idx);
    this.geo.computeVertexNormals();
  }

  private sheet(): { mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial } {
    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(0.16, 0.2, 0.16), roughness: 0.08, metalness: 0.0, transparent: true, opacity: 0.82,
      alphaMap: this.alpha, depthWrite: false,
    });
    const mesh = new THREE.Mesh(this.geo, mat);
    mesh.renderOrder = 2;
    mesh.frustumCulled = false;
    return { mesh, mat };
  }

  /** One hidden sheet while the game loads, kept, so the warm-up builds the pipelines every tide then uses. */
  prepare(): void {
    const { mesh } = this.sheet();
    mesh.visible = false;
    this.group.add(mesh);
  }

  /** Per frame: tides from the rules (centre in sphere units, surface cm, ticks), the rules' tick and time between ticks. */
  update(tides: readonly { id: number; at: readonly number[]; topCm: number; until: number; t0: number }[], tick: number, frac: number): void {
    const seen = new Set<number>();
    for (const t of tides) {
      seen.add(t.id);
      let L = this.live.get(t.id);
      if (!L) {
        const { mesh, mat } = this.sheet();
        const up = new THREE.Vector3(t.at[0], t.at[1], t.at[2]).normalize();
        L = { mesh, mat, up, topM: t.topCm / 100, t0: t.t0, until: t.until };
        // The disc's frame: y along the surface normal at the centre, scaled to the flooded radius plus a margin.
        mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), up);
        mesh.scale.set(DISC_M, 1, DISC_M);
        this.live.set(t.id, L);
        this.group.add(mesh);
      }
      const s = (tick + frac - L.t0) / 10;
      const left = (L.until - tick - frac) / 10;
      const rise = Math.min(1, Math.max(0, s / RISE_S));
      const drain = Math.min(1, Math.max(0, left / DRAIN_S));
      const k = Math.min(rise, drain);
      // The surface: rises from 0.8 m below to the top.
      const h = R + L.topM - (1 - k) * 0.8;
      L.mesh.position.copy(L.up).multiplyScalar(h);
      L.mat.opacity = 0.82 * Math.min(1, k * 1.6);
      L.mesh.visible = k > 0.01;
    }
    for (const [id, L] of this.live)
      if (!seen.has(id)) {
        this.group.remove(L.mesh);
        L.mat.dispose();
        this.live.delete(id);
      }
  }
}
