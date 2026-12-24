/** The graphics chip, read before any renderer exists. No three.js here: the title's settings use it too (step 103). */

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

export async function readAdapter(): Promise<{ vendor: string; architecture: string; description: string }> {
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

export function classify(info: Omit<GpuInfo, 'wrongGpu' | 'reason'>): { wrongGpu: boolean; reason: string } {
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
