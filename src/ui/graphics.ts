/**
 * Step 18: graphics settings, so the game also runs on weak graphics chips (a laptop's built-in AMD chip drew the
 * full picture at 4 fps). Pure helpers, no DOM: presets, what each option costs, the start-up pick from the
 * graphics chip, and the slow-start check that drops one preset at a time. main.ts applies them; the settings menu
 * shows them.
 */

export type Preset = 'lowest' | 'low' | 'medium' | 'high' | 'ultra';
export type ShadowQuality = 'off' | 'low' | 'high';

export interface Graphics {
  /** Pixels drawn per CSS pixel (1 = one per screen pixel at 100% Windows scaling). Capped by the screen's own. */
  renderScale: number;
  /** 4x MSAA on the main picture (applies after a reload). */
  antialias: boolean;
  /** Sun shadows: off, low (2 x 1024 cascades), high (3 x 2048). The cascades apply after a reload. */
  shadows: ShadowQuality;
  /** Soft ambient shadows in corners and under things (GTAO). */
  ambientShadows: boolean;
  /** Glow round bright things (bloom). */
  glow: boolean;
  /** Grass and small plants: 0 off, else 0.25..1. */
  grass: number;
  /** The nearest campfire's real shadows at night. */
  fireShadows: boolean;
  /**
   * Step 37 (the Lowest preset): a simple ground shader (one colour texture read per material, no relief maps), the
   * fog of war's depth pass at half resolution, and fewer people in full detail. Missing in older saves: off.
   */
  simple?: boolean;
}

export const PRESETS: Record<Preset, Graphics> = {
  // Today's picture: unchanged on the speed-test PC.
  ultra: { renderScale: 1.5, antialias: true, shadows: 'high', ambientShadows: true, glow: true, grass: 1, fireShadows: true },
  high: { renderScale: 1, antialias: true, shadows: 'high', ambientShadows: true, glow: true, grass: 0.6, fireShadows: true },
  medium: { renderScale: 0.8, antialias: true, shadows: 'low', ambientShadows: false, glow: true, grass: 0.35, fireShadows: false },
  low: { renderScale: 0.6, antialias: false, shadows: 'off', ambientShadows: false, glow: false, grass: 0, fireShadows: false },
  // Step 37: for the weakest built-in graphics chips.
  lowest: { renderScale: 0.5, antialias: false, shadows: 'off', ambientShadows: false, glow: false, grass: 0, fireShadows: false, simple: true },
};

export const PRESET_ORDER: Preset[] = ['lowest', 'low', 'medium', 'high', 'ultra'];
export const PRESET_NAMES: Record<Preset, string> = { lowest: 'Lowest', low: 'Low', medium: 'Medium', high: 'High', ultra: 'Ultra' };
export const RENDER_SCALES = [0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.25, 1.5];

/** The canvas pixel ratio for a render scale: never above the screen's own pixels, nor above 1.5. */
export function pixelRatioFor(renderScale: number, devicePixelRatio: number): number {
  const cap = Math.min(Math.max(1, devicePixelRatio || 1), 1.5);
  return Math.max(0.25, Math.min(renderScale, cap));
}

/** The preset whose values these are, or null (custom). */
export function presetOf(g: Graphics): Preset | null {
  for (const p of PRESET_ORDER) {
    const q = PRESETS[p];
    if (q.renderScale === g.renderScale && q.antialias === g.antialias && q.shadows === g.shadows && q.ambientShadows === g.ambientShadows &&
      q.glow === g.glow && q.grass === g.grass && q.fireShadows === g.fireShadows && !!q.simple === !!g.simple) return p;
  }
  return null;
}

/** The next preset down (null at Lowest). A custom mix steps to the preset below its render scale's. */
export function stepDown(g: Graphics): Preset | null {
  const p = presetOf(g);
  if (p) {
    const i = PRESET_ORDER.indexOf(p);
    return i > 0 ? PRESET_ORDER[i - 1] : null;
  }
  for (let i = PRESET_ORDER.length - 1; i >= 0; i--) if (PRESETS[PRESET_ORDER[i]].renderScale < g.renderScale) return PRESET_ORDER[i];
  return g.simple && !g.antialias && g.shadows === 'off' ? null : 'lowest';
}

export interface ChipInfo {
  backend: string;
  wrongGpu: boolean;
  vendor: string;
  architecture: string;
  description: string;
}

/**
 * The first-start preset from the graphics chip: a built-in (integrated) chip or a software renderer starts on Lowest
 * (step 37: Low was still too slow on a laptop's built-in AMD chip), WebGL2 on Low, anything else on Ultra (the
 * slow-start check then steps down if needed).
 */
export function startPreset(chip: ChipInfo): Preset {
  const text = `${chip.vendor} ${chip.architecture} ${chip.description}`;
  if (/swiftshader|llvmpipe|software/i.test(text)) return 'lowest';
  if (chip.wrongGpu) return 'lowest';
  if (chip.backend !== 'WebGPU') return 'low';
  return 'ultra';
}

/**
 * The slow-start check: after the world is up, average the frame time over a window; slower than `slowMs` drops one
 * preset and checks again, down to Lowest. It ends once a window is fast enough, or the player picks settings.
 */
export class SlowCheck {
  private t0 = -1;
  private frames = 0;
  private ms = 0;
  done = false;

  constructor(readonly settleMs = 3000, readonly windowMs = 4000, readonly slowMs = 25) {}

  /** Feed one frame (now and its frame time, ms). Returns 'slow' when the window ends slow, else null. */
  frame(now: number, frameMs: number): 'slow' | 'ok' | null {
    if (this.done) return null;
    if (this.t0 < 0) this.t0 = now;
    if (now - this.t0 < this.settleMs) return null;
    this.frames++;
    this.ms += Math.min(frameMs, 1000);
    if (now - this.t0 < this.settleMs + this.windowMs) return null;
    const avg = this.ms / Math.max(1, this.frames);
    this.restart();
    if (avg > this.slowMs) return 'slow';
    this.done = true;
    return 'ok';
  }

  /** Starts a fresh window (after a change: the new settings settle first). */
  restart(): void {
    this.t0 = -1;
    this.frames = 0;
    this.ms = 0;
  }
}
