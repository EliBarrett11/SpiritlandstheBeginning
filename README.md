# Spiritlands: The Beginning

An original god game on a small 3D planet, in a mature, hyper-realistic tribal style, built with Three.js (WebGPU) and TypeScript for Chrome. Four tribes, deterministic game rules for lockstep online play, 60 fps at 1440p. Play the latest build at https://elibarrett11.github.io/SpiritlandstheBeginning/.

## Run

```bash
npm install
npm run dev      # local dev server
npm test         # unit tests (deterministic rules, sim purity)
npm run perf     # 35 s speed check in installed Chrome -> docs/perf/
npm run shots    # screenshots -> docs/shots/
```

In game: drag to orbit, mouse wheel to zoom, F3 for the speed overlay. URL options: `?perf=1`, `?standins=N`, `?webgl=1`.
