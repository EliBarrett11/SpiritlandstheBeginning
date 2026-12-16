import { budget, type BudgetPart } from './budget';
import type { GpuInfo } from '../render/gpu';

/** Rolling frame statistics, exposed on window.__perf for the tools. */
export interface PerfSnapshot {
  gpu: string;
  backend: string;
  wrongGpu: boolean;
  resolution: string;
  /** Step 18: the graphics settings in use. */
  graphics: string;
  fps: number;
  frameMsAvg: number;
  frameMsWorst: number;
  gpuMs: number | null;
  /** Main view only (the limits apply to these). */
  drawCalls: number;
  triangles: number;
  /** Shadow cascades, depth prepass and effect passes (soft limit). */
  shadowDraws: number;
  shadowTriangles: number;
  standIns: number;
  /** Trees: per species, and how many are drawn as near / mid meshes (the rest are impostors). */
  trees: string;
  /** Ground cover and rocks drawn (step 5b). */
  ground: string;
  /** Step 6b: Huts drawn, instanced draws and triangles. */
  buildings: string;
  /** Step 7b: Kin per detail level, draws, triangles. */
  units: string;
  /** Terrain chunks drawn, and chunks still being built (0 when settled). */
  terrainChunks: number;
  terrainPending: number;
  budget: BudgetPart[];
}

interface Sample { t: number; dt: number; gpu: number | null }

/** Per-frame breakdown, recorded for the speed check's hitch report. */
export interface FrameDetail {
  /** Main-thread time of the whole frame callback, and of its terrain update and render() call. */
  cpuMs: number;
  terrainMs: number;
  renderMs: number;
  /** Terrain chunks uploaded this frame, and how many of them needed a brand-new mesh (new GPU buffers). */
  uploads: number;
  newMeshes: number;
  /** JS heap in MB (Chrome only; a sudden drop means a garbage collection ran). */
  heapMB: number;
  altitude: number;
  /** Shader programs built so far (a rise at a slow frame means a new pipeline was compiled there). */
  programs: number;
}
type Recording = {
  frameMs: number[]; gpuMs: number[]; drawCalls: number[]; triangles: number[]; shadowDraws: number[]; shadowTriangles: number[];
  detail: FrameDetail[];
};

export class PerfStats {
  private samples: Sample[] = [];
  private recording: Recording | null = null;
  /** Set by the frame loop just before frame(); copied into recordings. */
  detail: FrameDetail | null = null;
  gpuMs: number | null = null;
  drawCalls = 0;
  triangles = 0;
  shadowDraws = 0;
  shadowTriangles = 0;
  resolution = '';
  graphics = '';
  standIns = 0;
  trees = '';
  ground = '';
  buildings = '';
  units = '';
  terrainChunks = 0;
  terrainPending = 0;

  constructor(private readonly gpuInfo: GpuInfo) {}

  frame(now: number, dt: number): void {
    this.samples.push({ t: now, dt, gpu: this.gpuMs });
    while (this.samples.length && now - this.samples[0].t > 2000) this.samples.shift();
    if (this.recording) {
      this.recording.frameMs.push(dt);
      if (this.gpuMs !== null) this.recording.gpuMs.push(this.gpuMs);
      this.recording.drawCalls.push(this.drawCalls);
      this.recording.triangles.push(this.triangles);
      this.recording.shadowDraws.push(this.shadowDraws);
      this.recording.shadowTriangles.push(this.shadowTriangles);
      if (this.detail) this.recording.detail.push(this.detail);
    }
  }

  get isRecording(): boolean {
    return this.recording !== null;
  }

  startRecording(): void {
    this.recording = { frameMs: [], gpuMs: [], drawCalls: [], triangles: [], shadowDraws: [], shadowTriangles: [], detail: [] };
  }

  stopRecording(): Recording | null {
    const r = this.recording;
    this.recording = null;
    return r;
  }

  snapshot(): PerfSnapshot {
    const now = this.samples.length ? this.samples[this.samples.length - 1].t : 0;
    const last1s = this.samples.filter((s) => now - s.t <= 1000);
    let sum = 0;
    let worst = 0;
    for (const s of this.samples) {
      sum += s.dt;
      if (s.dt > worst) worst = s.dt;
    }
    const span = last1s.reduce((a, s) => a + s.dt, 0);
    return {
      gpu: this.gpuInfo.name,
      backend: this.gpuInfo.backend,
      wrongGpu: this.gpuInfo.wrongGpu,
      resolution: this.resolution,
      graphics: this.graphics,
      fps: span > 0 ? (last1s.length * 1000) / span : 0,
      frameMsAvg: this.samples.length ? sum / this.samples.length : 0,
      frameMsWorst: worst,
      gpuMs: this.gpuMs,
      drawCalls: this.drawCalls,
      triangles: this.triangles,
      shadowDraws: this.shadowDraws,
      shadowTriangles: this.shadowTriangles,
      standIns: this.standIns,
      trees: this.trees,
      ground: this.ground,
      buildings: this.buildings,
      units: this.units,
      terrainChunks: this.terrainChunks,
      terrainPending: this.terrainPending,
      budget: budget.snapshot(),
    };
  }
}
