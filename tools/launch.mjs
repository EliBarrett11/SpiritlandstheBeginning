// Shared helpers for tools/perf.mjs and tools/shots.mjs.
// Starts `vite preview` on the built game and opens it in the installed Chrome (headed, real GPU).
import { execFileSync, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from '@playwright/test';

export const PORT = Number(process.env.PORT ?? 4173);
export const BASE_URL = `http://localhost:${PORT}/SpiritlandstheBeginning/`;
export const VIEWPORT = { width: 2560, height: 1440 };

// Keep Chrome from throttling a window Playwright opened in the background.
const COMMON_ARGS = [
  '--disable-background-timer-throttling',
  '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding',
  '--ignore-gpu-blocklist',
  '--force_high_performance_gpu', // Chrome flag: prefer the discrete GPU on dual-GPU systems
  '--enable-precise-memory-info', // exact JS heap numbers, so the hitch report can spot garbage collections
];
// Chrome on Windows has WebGPU on by default. Linux Chrome needs it switched on.
if (process.platform === 'linux') COMMON_ARGS.push('--enable-unsafe-webgpu', '--enable-features=Vulkan');
// SOFTWARE_GPU=1: force SwiftShader (for machines without a GPU, e.g. cloud containers). Not representative.
// The GPU watchdog would kill a software frame that takes many seconds (heavy shaders at 2560 x 1440).
const SOFTWARE_ARGS = ['--use-vulkan=swiftshader', '--use-webgpu-adapter=swiftshader', '--use-angle=swiftshader', '--disable-gpu-watchdog'];
if (process.env.SOFTWARE_GPU === '1') COMMON_ARGS.push(...SOFTWARE_ARGS);

export async function startPreview() {
  const isWin = process.platform === 'win32';
  // Step 10a: never reuse a server already on the port (a leftover preview of another checkout served its old build).
  const busy = await fetch(BASE_URL).then(() => true, () => false);
  if (busy) throw new Error(`port ${PORT} is already serving something: stop that preview first`);
  const proc = spawn(isWin ? 'npx.cmd' : 'npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], {
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: isWin,
  });
  // On Windows kill() ends only the shell and leaves vite running: end the whole process tree.
  if (isWin) {
    const kill = proc.kill.bind(proc);
    proc.kill = () => {
      try {
        execFileSync('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { stdio: 'ignore' });
        return true;
      } catch {
        return kill();
      }
    };
  }
  let log = '';
  proc.stdout.on('data', (d) => (log += d));
  proc.stderr.on('data', (d) => (log += d));
  for (let i = 0; i < 100; i++) {
    try {
      const res = await fetch(BASE_URL);
      if (res.ok) return proc;
    } catch {
      /* not up yet */
    }
    await sleep(200);
  }
  proc.kill();
  throw new Error(`vite preview did not start:\n${log}`);
}

/**
 * Launch the installed Chrome headed (so Windows uses the real GPU).
 * If Chrome is not installed (e.g. a Linux CI/cloud box), fall back to Playwright's Chromium
 * with software WebGPU; results from that are NOT representative and are marked as such.
 */
export async function launchBrowser() {
  try {
    const browser = await chromium.launch({ channel: 'chrome', headless: false, args: COMMON_ARGS });
    return { browser, fallback: process.env.SOFTWARE_GPU === '1' };
  } catch (err) {
    console.warn(`\n[launch] Installed Chrome not available (${String(err.message).split('\n')[0]}).`);
    console.warn('[launch] Falling back to Playwright Chromium with software WebGPU. Numbers are NOT representative.\n');
    const headless = process.platform === 'linux' && !process.env.DISPLAY;
    if (headless) console.warn('[launch] No display: headless WebGPU canvases may capture blank. Use: xvfb-run -a npm run shots\n');
    const browser = await chromium.launch({
      headless,
      executablePath: process.env.PW_CHROMIUM_PATH || (existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined),
      args: [...new Set([...COMMON_ARGS, '--enable-unsafe-webgpu', '--enable-features=Vulkan', ...SOFTWARE_ARGS])],
    });
    return { browser, fallback: true };
  }
}

export async function openGame(browser, query) {
  const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text()}`);
  });
  // Step 9b: the tools made before the match start keep the old full village 0 (?start=showcase) unless they ask.
  const q = /(^|&)start=/.test(query) ? query : `${query}${query ? '&' : ''}start=showcase`;
  await page.goto(`${BASE_URL}?${q}`);
  await page.waitForFunction(() => window.__game?.ready === true, null, { timeout: 60000 });
  await page.bringToFront();
  return { page, errors };
}

export function printWrongGpuWarning(perf) {
  const bad = perf.gpuInfo?.wrongGpu || perf.backend !== 'WebGPU';
  if (!bad) return false;
  const line = '!'.repeat(78);
  console.log(`\n${line}\n!!  WARNING: NOT RUNNING ON THE DISCRETE GPU\n!!  GPU: ${perf.gpu}   backend: ${perf.backend}`);
  console.log('!!  Fix: Windows Settings > System > Display > Graphics > Chrome > High performance.');
  console.log(`!!  These numbers do NOT reflect the RTX 4070 Ti Super.\n${line}\n`);
  return true;
}
