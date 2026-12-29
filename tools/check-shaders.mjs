// npm run check:shaders: does Chrome accept every shader? Loads a planet with all ten terrains and a Classic one on
// Ultra (where the shaders read the most textures) and lists shaders the browser refused, and any that read more
// textures than WebGPU guarantees (16 a stage). Works without a GPU (SOFTWARE_GPU=1 xvfb-run -a npm run check:shaders):
// the limits are the same on every machine. Takes a few minutes there. Run it after a change to a ground, water, plant
// or unit shader, or to the sun's or the fires' shadows. Extra query strings can be given as arguments.
import { setTimeout as sleep } from 'node:timers/promises';
import { BASE_URL, launchBrowser, startPreview } from './launch.mjs';

const LIMIT = 16;
const queries = process.argv.length > 2 ? process.argv.slice(2) : ['land=2220-2222211111&seed=3', 'seed=3'];
const preview = await startPreview();
let bad = 0;
let browser;
try {
  ({ browser } = await launchBrowser());
  for (const q of queries) {
    const page = await (await browser.newContext({ viewport: { width: 320, height: 180 } })).newPage();
    const refused = new Set();
    page.on('pageerror', (e) => refused.add(`page error: ${String(e).slice(0, 300)}`));
    page.on('console', (m) => {
      if (m.type() === 'error' && /pipeline|WGSL|Validation|Shader/i.test(m.text())) refused.add(m.text().slice(0, 300));
    });
    await page.addInitScript(() => {
      const list = (window.__shaders = {});
      const make = GPUDevice.prototype.createShaderModule;
      GPUDevice.prototype.createShaderModule = function (d) {
        if (d.label?.startsWith('fragment_')) {
          const textures = (d.code.match(/var \w+ : texture_/g) ?? []).length;
          const old = list[d.label];
          if (!old || old.textures < textures) list[d.label] = { textures, kb: Math.round(d.code.length / 1024) };
        }
        return make.call(this, d);
      };
    });
    await page.goto(`${BASE_URL}?gfx=ultra&start=match&village=small&standins=0&perf=0&${q}`);
    // The pipelines are all asked for before the first frame; the ground's is among the last.
    await page.waitForFunction(() => window.__shaders.fragment_terrain, null, { timeout: 300000 });
    await Promise.race([page.waitForFunction(() => window.__game?.ready === true, null, { timeout: 0 }).catch(() => {}), sleep(30000)]);
    const shaders = await page.evaluate(() => window.__shaders);
    const over = Object.entries(shaders).filter(([, s]) => s.textures > LIMIT);
    const g = shaders.fragment_terrain;
    console.log(`${q}: ${Object.keys(shaders).length} shaders, ground ${g.textures} textures, ${g.kb} KB`);
    for (const [name, s] of over) console.log(`  OVER THE LIMIT: ${name} reads ${s.textures} textures (${LIMIT} allowed)`);
    for (const r of refused) console.log(`  REFUSED: ${r}`);
    bad += over.length + refused.size;
    await page.context().close();
  }
} finally {
  await browser?.close();
  preview.kill();
}
console.log(bad ? `${bad} problem(s)` : 'All shaders accepted.');
process.exit(bad ? 1 : 0);
