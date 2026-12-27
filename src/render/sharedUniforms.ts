import { renderGroup, uniform as tslUniform, uniformArray as tslUniformArray } from 'three/tsl';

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
