/** Which way the sun lies (or by night the moon), for the mist of Mist Veil: written once a frame by spellView.ts. */
import * as THREE from 'three/webgpu';
import { mix, smoothstep, uniform, vec3 } from 'three/tsl';

/* eslint-disable-next-line @typescript-eslint/no-explicit-any */
export const gradeSun: any = uniform(new THREE.Vector3(0, 1, 0));

/** The colour of the light on mist where it is this light: white by day, moon-blue by night. */
/* eslint-disable-next-line @typescript-eslint/no-explicit-any */
export const mistTint = (light: any): any => (mix as any)(vec3(0.5, 0.78, 1.25), vec3(1, 1, 1), (smoothstep as any)(0.1, 0.5, light)).mul(light);

/** Whether the picture's edges are smoothed (set once by main.ts, before people are made): then ghosts are see-through without dots. */
export const ghosts = { smooth: false };
