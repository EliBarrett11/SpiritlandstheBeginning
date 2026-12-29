import { describe, expect, it } from 'vitest';
import { PEOPLE_CLIPS } from '../src/render/peopleClips';
import { ROW_ON, rowClip, rowOf } from '../src/render/rowing';

describe('Step 238: rowing', () => {
  it('everyone aboard strokes at the same time, turn about left and right', () => {
    const rows = [0, 1, 2, 3, 4].map((k) => rowClip(rowOf(7, k, 100, 101.5), k * 3.1));
    expect(rows.map((r) => r.clip)).toEqual(['paddle-l', 'paddle-r', 'paddle-l', 'paddle-r', 'paddle-l']);
    expect(new Set(rows.map((r) => r.t)).size).toBe(1);
    expect(rowClip(rowOf(7, 0, 100, 102), 0).t).toBeGreaterThan(rows[0].t);
  });
  it('the paddles rest once the canoe has lain still a moment', () => {
    expect(rowOf(7, 0, 100, 100 + ROW_ON).going).toBe(true);
    const r = rowOf(7, 1, 100, 101 + ROW_ON);
    expect(rowClip(r, 0).clip).toBe('paddle-rest-r');
  });
  it('the game asks for clips the people have', () => {
    for (const going of [100, -1e6]) for (const k of [0, 1]) expect(PEOPLE_CLIPS as readonly string[]).toContain(rowClip(rowOf(1, k, going, 100), 0).clip);
  });
});
