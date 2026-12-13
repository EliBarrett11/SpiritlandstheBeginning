import type { GpuInfo } from '../render/gpu';

/** Red badge, top-left, when Chrome is on the integrated GPU or the WebGL2 fallback. Never blocks. */
export function showGpuBadge(info: GpuInfo): void {
  if (!info.wrongGpu) return;
  const msg = `Running on the wrong GPU (${info.name}${info.backend === 'WebGL2' ? ', WebGL2' : ''}). Set Chrome to High performance in Windows Graphics settings.`;
  console.warn(`[gpu] ${msg} Reason: ${info.reason}`, info);
  const el = document.createElement('div');
  el.className = 'gpu-badge';
  el.textContent = msg;
  document.body.appendChild(el);
}
