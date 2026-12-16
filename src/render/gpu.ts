import { AgXToneMapping, SRGBColorSpace, WebGPURenderer } from 'three/webgpu';

export type Backend = 'WebGPU' | 'WebGL2';

export interface GpuInfo {
  backend: Backend;
  vendor: string;
  architecture: string;
  description: string;
  /** Best human-readable GPU name we could find. */
  name: string;
  timestamps: boolean;
  /** True if this looks like an integrated GPU or the WebGL2 fallback. */
  wrongGpu: boolean;
  reason: string;
}

export const MAX_PIXEL_RATIO = 1.5;

const IGPU_PATTERNS = [
  /AMD Radeon\(TM\) Graphics/i, // Ryzen iGPU, no model number
  /\bintel\b/i,
  /integrated/i,
  /\bUHD Graphics\b|\bIris\b/i,
  /Vega \d+ Graphics/i,
  /Radeon \d{3}M\b/i, // e.g. Radeon 780M
  /SwiftShader|llvmpipe|Microsoft Basic Render/i, // software rendering
];
// WebGPU adapter.info.architecture for AMD iGPUs (RDNA2/3 APUs, Vega APUs).
const IGPU_ARCH = /^(gcn-5|rdna-2|rdna-3)$/i;

async function readAdapter(): Promise<{ vendor: string; architecture: string; description: string }> {
  const empty = { vendor: '', architecture: '', description: '' };
  if (typeof navigator === 'undefined' || !navigator.gpu) return empty;
  try {
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) return empty;
    const info = adapter.info;
    return { vendor: info.vendor ?? '', architecture: info.architecture ?? '', description: info.description ?? '' };
  } catch {
    return empty;
  }
}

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

function classify(info: Omit<GpuInfo, 'wrongGpu' | 'reason'>): { wrongGpu: boolean; reason: string } {
  if (info.backend === 'WebGL2') return { wrongGpu: true, reason: 'WebGL2 fallback backend' };
  const text = `${info.vendor} ${info.description} ${info.name}`;
  // A discrete NVIDIA card is never integrated.
  if (/nvidia/i.test(info.vendor) || /nvidia|geforce|rtx/i.test(info.description)) return { wrongGpu: false, reason: '' };
  for (const re of IGPU_PATTERNS) if (re.test(text)) return { wrongGpu: true, reason: `matches ${re.source}` };
  if (/amd/i.test(info.vendor) && IGPU_ARCH.test(info.architecture) && !/RX\s?\d/i.test(info.description)) {
    // AMD with an APU-style architecture and no "RX" model number: almost certainly the iGPU.
    return { wrongGpu: true, reason: `AMD architecture ${info.architecture} without RX model` };
  }
  return { wrongGpu: false, reason: '' };
}

/**
 * Step 18: the graphics chip before the renderer exists (the start-up graphics preset sets the renderer's MSAA).
 * Same reading and classing as createRenderer's GpuInfo; backend is a guess (WebGPU when the browser has it).
 */
export async function probeChip(): Promise<{ backend: Backend; vendor: string; architecture: string; description: string; wrongGpu: boolean }> {
  const forceWebGL = new URLSearchParams(location.search).get('webgl') === '1';
  const a = await readAdapter();
  const backend: Backend = !forceWebGL && typeof navigator !== 'undefined' && navigator.gpu ? 'WebGPU' : 'WebGL2';
  const name = a.description || [a.vendor, a.architecture].filter(Boolean).join(' ');
  return { backend, ...a, ...classify({ backend, ...a, name, timestamps: false }) };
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
