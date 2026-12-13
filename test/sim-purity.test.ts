import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * src/sim must stay pure and deterministic: no Three.js, no DOM, no clocks,
 * no Math.random, no imports from render/ui. Comments are ignored.
 */
const SIM_DIR = join(__dirname, '..', 'src', 'sim');

const FORBIDDEN: [RegExp, string][] = [
  [/from\s+['"]three(\/[^'"]*)?['"]/, 'imports three'],
  [/import\s*\(\s*['"]three/, 'imports three'],
  [/from\s+['"][^'"]*\/(render|ui)(\/[^'"]*)?['"]/, 'imports render/ui'],
  [/from\s+['"][^'"]*\/main['"]/, 'imports main'],
  [/\bwindow\b/, 'uses window'],
  [/\bdocument\b/, 'uses document (DOM)'],
  [/\bnavigator\b/, 'uses navigator'],
  [/\bglobalThis\b/, 'uses globalThis'],
  [/\bHTML\w*Element\b/, 'uses DOM element types'],
  [/\bperformance\b/, 'uses performance (time)'],
  [/\bDate\b/, 'uses Date (time)'],
  [/\brequestAnimationFrame\b/, 'uses requestAnimationFrame (time)'],
  [/\bsetTimeout\b|\bsetInterval\b/, 'uses timers'],
  [/Math\.random/, 'uses Math.random'],
  [/Math\.(sin|cos|tan|asin|acos|atan|atan2|exp|log|pow|sqrt|cbrt|hypot)\b/, 'uses float transcendental maths (not deterministic across platforms)'],
];

function listFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? listFiles(p) : [p];
  });
}

function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

describe('src/sim purity rule', () => {
  const files = listFiles(SIM_DIR).filter((f) => /\.(ts|js|mts|tsx)$/.test(f));

  it('finds sim files to check', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it.each(files.map((f) => [relative(SIM_DIR, f), f]))('%s is pure', (_name, file) => {
    const src = stripComments(readFileSync(file, 'utf8'));
    const problems = FORBIDDEN.filter(([re]) => re.test(src)).map(([, why]) => why);
    expect(problems).toEqual([]);
  });
});
