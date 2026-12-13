// npm run perf: 5 s warm-up, 30 s recording, 400 stand-ins, overlay on, 2560 x 1440.
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { launchBrowser, openGame, printWrongGpuWarning, startPreview, VIEWPORT } from './launch.mjs';

const STEP = process.env.STEP || 'step-00';
const WARMUP_MS = Number(process.env.WARMUP_MS || 5000);
const RECORD_MS = Number(process.env.RECORD_MS || 30000);

const mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null);
const r2 = (v) => (v === null || v === undefined ? null : Math.round(v * 100) / 100);

const preview = await startPreview();
let browser;
try {
  const launched = await launchBrowser();
  browser = launched.browser;
  const { page, errors } = await openGame(browser, 'perf=1&standins=400');
  console.log(`Warming up ${WARMUP_MS / 1000} s...`);
  await sleep(WARMUP_MS);
  await page.evaluate(() => window.__game.startRecording());
  console.log(`Recording ${RECORD_MS / 1000} s...`);
  await sleep(RECORD_MS);
  const rec = await page.evaluate(() => window.__game.stopRecording());
  const perf = await page.evaluate(() => window.__perf);

  const frames = rec.frameMs;
  const sorted = [...frames].sort((a, b) => b - a);
  const worst1 = sorted.slice(0, Math.max(1, Math.floor(frames.length / 100)));
  const avgMs = mean(frames);
  const result = {
    step: STEP,
    date: new Date().toISOString(),
    representative: !launched.fallback,
    browser: launched.fallback ? 'Playwright Chromium (software fallback)' : 'Installed Chrome (headed)',
    viewport: `${VIEWPORT.width} x ${VIEWPORT.height}`,
    canvas: perf.resolution,
    gpu: perf.gpu,
    gpuInfo: perf.gpuInfo,
    backend: perf.backend,
    standIns: perf.standIns,
    frames: frames.length,
    seconds: RECORD_MS / 1000,
    avgFps: r2(1000 / avgMs),
    low1Fps: r2(1000 / mean(worst1)),
    avgFrameMs: r2(avgMs),
    worstFrameMs: r2(sorted[0]),
    avgGpuMs: r2(mean(rec.gpuMs)),
    drawCalls: Math.round(mean(rec.drawCalls)),
    triangles: Math.round(mean(rec.triangles)),
    budget: perf.budget.map((p) => ({ part: p.name, targetMs: p.targetMs, measuredMs: r2(p.measuredMs) })),
    consoleErrors: errors.slice(0, 20),
  };

  mkdirSync('docs/perf', { recursive: true });
  const out = `docs/perf/${STEP}.json`;
  writeFileSync(out, JSON.stringify(result, null, 2) + '\n');

  const rows = [
    ['GPU', result.gpu],
    ['Backend', result.backend],
    ['Canvas', result.canvas],
    ['Stand-ins', result.standIns],
    ['Average FPS', result.avgFps],
    ['1% low FPS', result.low1Fps],
    ['Average frame ms', result.avgFrameMs],
    ['Worst frame ms', result.worstFrameMs],
    ['Average GPU ms', result.avgGpuMs ?? 'n/a'],
    ['Draw calls', result.drawCalls],
    ['Triangles', result.triangles.toLocaleString('en-GB')],
  ];
  console.log(`\nSpeed check ${STEP} (${result.frames} frames over ${result.seconds} s)`);
  for (const [k, v] of rows) console.log(`  ${k.padEnd(18)} ${v}`);
  console.log('\n  Budget part               measured / target ms');
  for (const b of result.budget) console.log(`  ${b.part.padEnd(26)} ${String(b.measuredMs ?? '-').padStart(6)} / ${b.targetMs}`);
  console.log(`\nSaved ${out}`);
  if (launched.fallback) console.log('NOTE: software fallback browser, not the speed-test PC. Run `npm run perf` on the RTX PC.');
  printWrongGpuWarning(perf);
  if (errors.length) console.log(`Console messages (${errors.length}):\n  ${errors.slice(0, 5).join('\n  ')}`);
} finally {
  await browser?.close();
  preview.kill();
}
