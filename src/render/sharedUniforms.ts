import { renderGroup, sharedUniformGroup, uniform as tslUniform, uniformArray as tslUniformArray } from 'three/tsl';

/**
 * Shader values that are the same for everything drawn in one go (the sun, the weather, the fires, fixed tables).
 *
 * Three's own `uniform()` gives every object its own copy, compared and sent again for every object in every pass: with
 * some 670 draws a frame that was 22,000 comparisons and 2,000 uploads. These live in the group that all objects of a
 * pass share, like the camera's, and are sent once a pass.
 *
 * Not for a value that changes from one object to the next while a pass is drawn, nor for one a compute shader reads.
 */
export const uniform = ((...a: Parameters<typeof tslUniform>) => tslUniform(...a).setGroup(renderGroup)) as typeof tslUniform;
export const uniformArray = ((...a: Parameters<typeof tslUniformArray>) => tslUniformArray(...a).setGroup(renderGroup)) as typeof tslUniformArray;

/** Tables that never change: sent when they are made, then not again (step 199: people's tables were sent 236 times a frame). */
const tables = sharedUniformGroup('tables');
export const fixedArray = ((...a: Parameters<typeof tslUniformArray>) => tslUniformArray(...a).setGroup(tables)) as typeof tslUniformArray;

interface Buffers { createUniformBuffer(b: { groupNode?: unknown }): void }
/** A table's buffer may be made anew during a match (its last user went, another came), and is empty then: send it again. */
export function keepTables(backend: unknown): void {
  const b = backend as Buffers, make = b.createUniformBuffer.bind(b);
  b.createUniformBuffer = (binding) => {
    make(binding);
    if (binding.groupNode === tables) tables.needsUpdate = true;
  };
}
