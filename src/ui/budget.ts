/**
 * Frame budget: every part of the game registers here and reports the CPU time
 * of its per-frame work (performance.now() around its update).
 * Targets add up to 16.6 ms (60 fps).
 */
export interface BudgetPart {
  name: string;
  targetMs: number;
  /** Rolling average of reported ms, or null until the part reports. */
  measuredMs: number | null;
}

const DEFAULT_PARTS: ReadonlyArray<[string, number]> = [
  ['Terrain', 2.5],
  ['Sea', 1.0],
  ['Trees and grass', 3.0],
  ['Buildings', 1.5],
  ['Units', 3.0],
  ['Shadows', 2.0],
  ['Colour and effects', 1.5],
  ['Game rules and interface', 1.0],
  ['Spare', 1.1],
];

const SMOOTHING = 0.05; // exponential moving average weight per frame (~1 s window at 60 fps)

class Budget {
  readonly parts = new Map<string, BudgetPart>();
  private frameTotals = new Map<string, number>();

  constructor() {
    for (const [name, targetMs] of DEFAULT_PARTS) this.register(name, targetMs);
  }

  get totalTargetMs(): number {
    let t = 0;
    for (const p of this.parts.values()) t += p.targetMs;
    return t;
  }

  register(name: string, targetMs: number): void {
    const existing = this.parts.get(name);
    if (existing) existing.targetMs = targetMs;
    else this.parts.set(name, { name, targetMs, measuredMs: null });
  }

  /** Add ms to a part for the current frame (a part may report several times per frame). */
  report(name: string, ms: number): void {
    this.frameTotals.set(name, (this.frameTotals.get(name) ?? 0) + ms);
  }

  /** Time fn() and report it under name. */
  measure<T>(name: string, fn: () => T): T {
    const t0 = performance.now();
    try {
      return fn();
    } finally {
      this.report(name, performance.now() - t0);
    }
  }

  /** Call once at the end of every frame. */
  endFrame(): void {
    for (const [name, ms] of this.frameTotals) {
      const p = this.parts.get(name);
      if (!p) continue;
      p.measuredMs = p.measuredMs === null ? ms : p.measuredMs + (ms - p.measuredMs) * SMOOTHING;
    }
    this.frameTotals.clear();
  }

  snapshot(): BudgetPart[] {
    return [...this.parts.values()].map((p) => ({ ...p }));
  }
}

export const budget = new Budget();
