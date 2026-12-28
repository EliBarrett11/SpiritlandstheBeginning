import { AgXToneMapping, SRGBColorSpace, WebGPURenderer } from 'three/webgpu';
import { classify, readAdapter, type Backend, type GpuInfo } from './gpuProbe';
import { keepTables } from './sharedUniforms';

export type { Backend, GpuInfo } from './gpuProbe';
export { probeChip } from './gpuProbe';

export const MAX_PIXEL_RATIO = 1.5;

function readWebGLName(renderer: WebGPURenderer): string {
  try {
    const gl = (renderer.backend as unknown as { gl?: WebGL2RenderingContext }).gl;
    if (!gl) return '';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER));
  } catch {
    return '';
  }
}

export async function createRenderer(
  canvasParent: HTMLElement,
  opts: { antialias?: boolean; pixelRatio?: number } = {},
): Promise<{ renderer: WebGPURenderer; gpuInfo: GpuInfo }> {
  const forceWebGL = new URLSearchParams(location.search).get('webgl') === '1';
  const renderer = new WebGPURenderer({
    // Step 18: 4x MSAA unless the graphics settings turn it off (applies at start).
    antialias: opts.antialias ?? true,
    powerPreference: 'high-performance',
    trackTimestamp: true,
    forceWebGL,
  });
  renderer.setPixelRatio(opts.pixelRatio ?? Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO));
  renderer.setSize(window.innerWidth, window.innerHeight);
  // AgX filmic tone mapping exists in three 0.187 (checked in node_modules/three/src/constants.js).
  renderer.toneMapping = AgXToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.outputColorSpace = SRGBColorSpace;
  await renderer.init();
  keepTables(renderer.backend);
  canvasParent.appendChild(renderer.domElement);

  const backend: Backend = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL2';
  const adapter = await readAdapter();
  let name = adapter.description;
  if (backend === 'WebGL2' || !name) name = readWebGLName(renderer) || name;
  if (!name) name = [adapter.vendor, adapter.architecture].filter(Boolean).join(' ') || 'unknown GPU';
  const timestamps = (renderer.backend as { trackTimestamp?: boolean }).trackTimestamp === true;
  const base = { backend, ...adapter, name, timestamps };
  const gpuInfo: GpuInfo = { ...base, ...classify(base) };
  return { renderer, gpuInfo };
}
