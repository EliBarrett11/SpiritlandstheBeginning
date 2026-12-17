import type { GpuInfo } from '../render/gpu';

/** How long the note stays before it fades by itself (ms). */
const SHOW_MS = 10_000;

/**
 * A small note, top-left beside the Spirit column, when Chrome draws on built-in graphics or the WebGL2 fallback.
 * Step 36 (Elliott): it was a red "wrong GPU" banner that stayed; on a laptop with only built-in graphics that read
 * as an error. Now it says what it means and how to fix it if the machine has a graphics card, can be closed, and
 * fades after 10 s. The F3 perf overlay still names the GPU. Never blocks.
 */
export function showGpuBadge(info: GpuInfo): void {
  if (!info.wrongGpu) return;
  console.warn(`[gpu] On built-in or software graphics (${info.name}${info.backend === 'WebGL2' ? ', WebGL2' : ''}). Reason: ${info.reason}`, info);
  const el = document.createElement('div');
  el.className = 'gpu-badge';
  const text = document.createElement('div');
  const head = document.createElement('b');
  head.textContent = 'Running on built-in graphics';
  text.append(head, document.createTextNode(` (${info.name || 'unknown'}${info.backend === 'WebGL2' ? ', WebGL2' : ''}), so the game may run slowly. If this computer has a graphics card: Windows Settings > System > Display > Graphics > Chrome > High performance, then restart Chrome.`));
  const close = document.createElement('button');
  close.className = 'gpu-badge-x';
  close.textContent = '×';
  close.setAttribute('aria-label', 'Close');
  el.append(text, close);
  let gone = false;
  const hide = (): void => {
    if (gone) return;
    gone = true;
    el.classList.add('gpu-badge-out');
    setTimeout(() => el.remove(), 600);
  };
  close.addEventListener('click', (e) => {
    e.stopPropagation();
    hide();
  });
  for (const t of ['pointerdown', 'pointerup', 'wheel', 'contextmenu'] as const) el.addEventListener(t, (e) => e.stopPropagation());
  setTimeout(hide, SHOW_MS);
  document.body.appendChild(el);
}
