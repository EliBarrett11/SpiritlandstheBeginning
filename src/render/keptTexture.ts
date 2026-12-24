/** Step 106: as THREE.TextureLoader, for the landmarks' own pictures: through the files kept on this computer (keep.ts). */
import * as THREE from 'three/webgpu';
import { getFile } from './getFile';

export class KeptTextureLoader {
  /** The texture at once; its picture appears when it has come. */
  load(url: string, onLoad?: (t: THREE.Texture) => void): THREE.Texture {
    const t = new THREE.Texture();
    void (async () => {
      const here = URL.createObjectURL(await (await getFile(url)).blob());
      try {
        t.image = await new THREE.ImageLoader().loadAsync(here);
      } finally {
        URL.revokeObjectURL(here);
      }
      t.needsUpdate = true;
      onLoad?.(t);
    })().catch((e: unknown) => console.error(`[texture] ${url}: ${String(e)}`));
    return t;
  }
}
