import type { PerfStats } from './perfStats';
import { budget } from './budget';

const MAX_BAR_MS = 3.5; // ms that fills a budget bar
/** Hard limits at any zoom (step 2a). */
export const MAX_TRIANGLES = 1_500_000;
export const MAX_DRAW_CALLS = 200;
/** Soft limits for the shadow cascades, depth prepass and effect passes together. */
export const MAX_SHADOW_TRIANGLES = 3_000_000;
export const MAX_SHADOW_DRAW_CALLS = 400;

interface Row { meas: HTMLElement; num: HTMLElement }

/**
 * Speed overlay, top-right. F3 toggles.
 * DOM is built once; updates (4x per second) only touch text and widths, to stay cheap.
 */
export class Overlay {
  readonly el: HTMLDivElement;
  private visible: boolean;
  private lastUpdate = 0;
  private readonly f: Record<'gpu' | 'backend' | 'fps' | 'frame' | 'gpuMs' | 'counts' | 'shadowCounts' | 'terrain', HTMLElement>;
  private rows = new Map<string, Row>();
  private readonly rowsEl: HTMLElement;

  constructor(private readonly stats: PerfStats, visible: boolean) {
    this.visible = visible;
    this.el = document.createElement('div');
    this.el.className = 'perf-overlay';
    const line = (cls = ''): HTMLElement => {
      const d = document.createElement('div');
      d.className = cls;
      this.el.appendChild(d);
      return d;
    };
    const title = line('p-title');
    title.innerHTML = 'Speed <span class="p-hint">F3</span>';
    this.f = { gpu: line(), backend: line(), fps: line('p-big'), frame: line(), gpuMs: line(), counts: line(), shadowCounts: line(), terrain: line() };
    line('p-sub').textContent = `Frame budget (ms measured / target, total ${budget.totalTargetMs.toFixed(1)})`;
    this.rowsEl = line();
    document.body.appendChild(this.el);
    this.applyVisibility();
    window.addEventListener('keydown', (e) => {
      if (e.key === 'F3') {
        e.preventDefault();
        this.setVisible(!this.visible);
      }
    });
  }

  setVisible(v: boolean): void {
    this.visible = v;
    this.applyVisibility();
    this.lastUpdate = 0;
  }

  private applyVisibility(): void {
    this.el.style.display = this.visible ? 'block' : 'none';
  }

  private row(name: string, targetMs: number): Row {
    let r = this.rows.get(name);
    if (r) return r;
    const d = document.createElement('div');
    d.className = 'b-row';
    d.innerHTML = '<span class="b-name"></span><span class="b-bar"><i class="b-target"></i><i class="b-meas"></i></span><span class="b-num"></span>';
    (d.querySelector('.b-name') as HTMLElement).textContent = name;
    (d.querySelector('.b-target') as HTMLElement).style.width = `${Math.min(100, (targetMs / MAX_BAR_MS) * 100)}%`;
    this.rowsEl.appendChild(d);
    r = { meas: d.querySelector('.b-meas') as HTMLElement, num: d.querySelector('.b-num') as HTMLElement };
    this.rows.set(name, r);
    return r;
  }

  update(now: number): void {
    if (!this.visible || now - this.lastUpdate < 250) return;
    this.lastUpdate = now;
    const s = this.stats.snapshot();
    this.f.gpu.textContent = s.gpu;
    this.f.gpu.className = s.wrongGpu ? 'bad' : '';
    this.f.backend.textContent = `${s.backend} · ${s.resolution}${s.graphics ? ` · ${s.graphics}` : ''}`;
    this.f.fps.textContent = `${s.fps.toFixed(0)} fps`;
    this.f.fps.className = `p-big ${s.fps >= 59 ? 'good' : s.fps >= 50 ? 'warn' : 'bad'}`;
    this.f.frame.textContent = `frame ${s.frameMsAvg.toFixed(2)} ms avg · ${s.frameMsWorst.toFixed(1)} worst (2 s)`;
    this.f.gpuMs.textContent = `GPU ${s.gpuMs === null ? 'n/a' : s.gpuMs.toFixed(2) + ' ms'}`;
    this.f.counts.textContent =
      `view ${s.drawCalls} / ${MAX_DRAW_CALLS} draws · ${(s.triangles / 1e6).toFixed(2)} / ${(MAX_TRIANGLES / 1e6).toFixed(1)} M tris`;
    this.f.counts.className = s.drawCalls > MAX_DRAW_CALLS || s.triangles > MAX_TRIANGLES ? 'bad' : '';
    this.f.shadowCounts.textContent =
      `shadows + prepass ${s.shadowDraws} / ${MAX_SHADOW_DRAW_CALLS} · ${(s.shadowTriangles / 1e6).toFixed(2)} / ${(MAX_SHADOW_TRIANGLES / 1e6).toFixed(1)} M`;
    this.f.shadowCounts.className = s.shadowDraws > MAX_SHADOW_DRAW_CALLS || s.shadowTriangles > MAX_SHADOW_TRIANGLES ? 'bad' : '';
    this.f.terrain.textContent = `terrain ${s.terrainChunks} chunks${s.terrainPending ? ` (+${s.terrainPending} building)` : ''} · ${s.units || `${s.standIns} stand-ins`}${s.trees ? ` · ${s.trees}` : ''}${s.ground ? ` · ${s.ground}` : ''}${s.buildings ? ` · ${s.buildings}` : ''}`;
    for (const p of s.budget) {
      const r = this.row(p.name, p.targetMs);
      const m = p.measuredMs;
      r.meas.style.width = m === null ? '0' : `${Math.min(100, (m / MAX_BAR_MS) * 100)}%`;
      r.meas.className = m !== null && m > p.targetMs ? 'b-meas over' : 'b-meas';
      r.num.textContent = `${m === null ? '-' : m.toFixed(2)} / ${p.targetMs.toFixed(1)}`;
    }
  }
}
