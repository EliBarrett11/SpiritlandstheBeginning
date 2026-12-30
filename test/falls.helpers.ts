/** A stand-in for the people's data (a stick figure standing, and its get-up clip), for the tests of falls. */
import type { PeopleAssets } from '../src/render/people';
import { tumbleRig } from '../src/render/tumble';

const BODY: Record<string, [string | null, number, number, number]> = {
  pelvis: [null, 0, 0.95, 0], spine_01: ['pelvis', 0, 1.0, 0], spine_02: ['spine_01', 0, 1.08, 0], spine_03: ['spine_02', 0, 1.18, 0],
  neck_01: ['spine_03', 0, 1.46, 0], neck_02: ['neck_01', 0, 1.51, 0.01], head: ['neck_02', 0, 1.56, 0.02],
};
for (const [s, k] of [['l', 1], ['r', -1]] as const) {
  BODY['clavicle_' + s] = ['spine_03', 0.03 * k, 1.42, 0];
  BODY['upperarm_' + s] = ['clavicle_' + s, 0.18 * k, 1.41, 0];
  BODY['lowerarm_' + s] = ['upperarm_' + s, 0.32 * k, 1.17, -0.02];
  BODY['hand_' + s] = ['lowerarm_' + s, 0.42 * k, 0.94, 0.05];
  BODY['thigh_' + s] = ['pelvis', 0.1 * k, 0.92, 0];
  BODY['calf_' + s] = ['thigh_' + s, 0.11 * k, 0.5, 0.02];
  BODY['foot_' + s] = ['calf_' + s, 0.12 * k, 0.09, -0.02];
  BODY['ball_' + s] = ['foot_' + s, 0.13 * k, 0.03, 0.12];
}
const names = Object.keys(BODY), cols = names.length, FRAMES = 38;
/** A stand-in for the people's data: standing, and a get-up clip whose body travels 1.56 m backwards, as the real one does. */
const row = (back: number): number[] => names.flatMap((b) => [0, 0, 0, 1, BODY[b][1], BODY[b][2], BODY[b][3] - back, 0]);
const data = Float32Array.from([...row(0), ...Array.from({ length: FRAMES }, (_, f) => row((1.56 * f) / (FRAMES - 1))).flat()]);
export const assets = {
  cols, rowBase: { man: 0 }, boneTex: { image: { data } },
  sexes: { man: { cols, start: { idle: 0, 'knocked-down': 1 }, rig: tumbleRig(names, (b) => BODY[b][0]), file: { clips: { idle: { frames: 1, fps: 30 }, 'knocked-down': { frames: FRAMES, fps: 30 } } } } },
} as unknown as PeopleAssets;
