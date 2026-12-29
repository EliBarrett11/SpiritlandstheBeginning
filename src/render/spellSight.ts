/**
 * Which places the player sees now (main.ts sets it, from the fog of war): what a spell does to the grass, the ground's
 * surface and the picture itself is left out elsewhere, or it would give away a spell under the fog. (What a spell draws
 * by itself is cut by hideInFog, fogTint.ts.)
 */
import type { Vector3 } from 'three/webgpu';

export const spellSight: { sees: (at: Vector3) => boolean } = { sees: () => true };
