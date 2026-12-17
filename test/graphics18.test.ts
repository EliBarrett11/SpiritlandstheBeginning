/** Step 18: graphics presets, the start-up pick from the graphics chip, and the slow-start check. */
import { describe, expect, it } from 'vitest';
import { PRESETS, PRESET_ORDER, RENDER_SCALES, SlowCheck, pixelRatioFor, presetOf, startPreset, stepDown } from '../src/ui/graphics';

const chip = (o: Partial<{ backend: string; wrongGpu: boolean; vendor: string; architecture: string; description: string }>) => ({
  backend: 'WebGPU', wrongGpu: false, vendor: '', architecture: '', description: '', ...o,
});

describe('Step 18: graphics settings', () => {
  it('Ultra is today\'s picture: 1.5x pixels on a high-DPI screen, MSAA, three 2048 cascades, AO, bloom, full grass', () => {
    expect(PRESETS.ultra).toEqual({ renderScale: 1.5, antialias: true, shadows: 'high', ambientShadows: true, glow: true, grass: 1, fireShadows: true });
    expect(pixelRatioFor(PRESETS.ultra.renderScale, 2)).toBe(1.5);
    expect(pixelRatioFor(PRESETS.ultra.renderScale, 1)).toBe(1);
  });

  it('each preset is cheaper than the one above it, and Low turns the costly passes off', () => {
    for (let i = 1; i < PRESET_ORDER.length; i++) {
      const a = PRESETS[PRESET_ORDER[i - 1]], b = PRESETS[PRESET_ORDER[i]];
      expect(a.renderScale).toBeLessThanOrEqual(b.renderScale);
      expect(a.grass).toBeLessThanOrEqual(b.grass);
    }
    expect(PRESETS.low).toMatchObject({ antialias: false, shadows: 'off', ambientShadows: false, glow: false, grass: 0 });
    for (const p of PRESET_ORDER) expect(RENDER_SCALES).toContain(PRESETS[p].renderScale);
  });

  it('Low on a 150% Windows laptop draws about a sixth of the pixels Ultra did', () => {
    const ultra = pixelRatioFor(PRESETS.ultra.renderScale, 1.5) ** 2;
    const low = pixelRatioFor(PRESETS.low.renderScale, 1.5) ** 2;
    expect(low / ultra).toBeLessThan(0.17);
  });

  it('presets are recognised, a hand-picked mix is custom, and stepping down ends at Low', () => {
    for (const p of PRESET_ORDER) expect(presetOf({ ...PRESETS[p] })).toBe(p);
    expect(presetOf({ ...PRESETS.high, glow: false })).toBeNull();
    expect(stepDown(PRESETS.ultra)).toBe('high');
    expect(stepDown(PRESETS.medium)).toBe('low');
    expect(stepDown(PRESETS.low)).toBe('lowest');
    expect(stepDown(PRESETS.lowest)).toBeNull();
    expect(stepDown({ ...PRESETS.ultra, renderScale: 0.9 })).toBe('medium');
  });

  it('a built-in graphics chip or a software renderer starts on Lowest, WebGL2 on Low, a real graphics card on Ultra', () => {
    expect(startPreset(chip({ vendor: 'amd', architecture: 'gcn-5', wrongGpu: true }))).toBe('lowest');
    expect(startPreset(chip({ backend: 'WebGL2' }))).toBe('low');
    expect(startPreset(chip({ vendor: 'google', description: 'SwiftShader' }))).toBe('lowest');
    expect(startPreset(chip({ vendor: 'nvidia', architecture: 'ada', description: 'NVIDIA GeForce RTX 4070 Ti SUPER' }))).toBe('ultra');
  });

  it('the slow-start check waits, then reports slow windows until one is fast enough', () => {
    const c = new SlowCheck(3000, 4000, 25);
    let t = 0;
    const run = (ms: number): string | null => {
      let r: string | null = null;
      for (let k = 0; k < 2000 && !r; k++) {
        t += ms;
        r = c.frame(t, ms);
      }
      return r;
    };
    expect(run(290)).toBe('slow');
    expect(run(40)).toBe('slow');
    expect(run(16.7)).toBe('ok');
    expect(c.done).toBe(true);
    expect(c.frame(t + 10000, 500)).toBeNull();
  });

  it('step 37: Lowest is Low plus half the pixels and the simple ground; older saves without it read as before', () => {
    expect(PRESETS.lowest).toEqual({ ...PRESETS.low, renderScale: 0.5, simple: true });
    expect(presetOf({ ...PRESETS.low, simple: false })).toBe('low');
    expect(presetOf({ ...PRESETS.low })).toBe('low');
    expect(presetOf({ ...PRESETS.lowest })).toBe('lowest');
    expect(pixelRatioFor(PRESETS.lowest.renderScale, 1.5) ** 2 / pixelRatioFor(PRESETS.ultra.renderScale, 1.5) ** 2).toBeLessThan(0.12);
  });
});
