/** The latest finished step: bump it at the end of every step, so the live site says which one it is. */
export const GAME_STEP = '107b';

declare const __BUILD_COMMIT__: string;
declare const __BUILD_TIME__: string;

/** e.g. "v7b2 · 54a818d · 14 Dec 2026 23:41 UTC": the step, the commit and when the site was built. */
export function versionText(): string {
  const commit = typeof __BUILD_COMMIT__ === 'string' ? __BUILD_COMMIT__ : 'dev';
  const time = typeof __BUILD_TIME__ === 'string' ? new Date(__BUILD_TIME__) : null;
  const when = time
    ? `${time.getUTCDate()} ${time.toLocaleString('en-GB', { month: 'short', timeZone: 'UTC' })} ${time.getUTCFullYear()} ${String(time.getUTCHours()).padStart(2, '0')}:${String(time.getUTCMinutes()).padStart(2, '0')} UTC`
    : '';
  return [`v${GAME_STEP}`, commit, when].filter(Boolean).join(' · ');
}

/** A small, faint label in the bottom-right corner. Left out for the screenshot and perf tools (Playwright). */
export function showVersion(): void {
  if (navigator.webdriver || document.querySelector('.version-label')) return;
  const el = document.createElement('div');
  el.className = 'version-label';
  el.textContent = versionText();
  document.body.appendChild(el);
}
