# Spiritlands: The Beginning, step 7f: Kin clothes and hair (the 7b2 leftovers)

Read CLAUDE.md first and follow its speed rules. **Run this after step 7e.** If `docs/BUILD_LOG.md` has no 7e entry, stop and tell Elliott.

Do ONLY this step: the parts of the 7b2 detail pass that were not done (see the 7b2 log's "Not done" list). These apply to the Kin and carry through to every unit trained from a Kin. Use the existing T5 and T6 art; no new art.

## Part 1: clothes as real layers
- **The tunic** becomes a separate layer over the leggings. It has thickness at the hem, neckline and sleeve edges, mapped with the `t6_hide_trims` strips (stitched, laced, fringed and frayed per outfit). It must not clip through the body in any clip: test the worst frames of each clip with the 7c poses.
- **The sash** becomes a wrapped, knotted band with one long hanging tail (`t6_accessories` sash tail, tribe-dyed), moved by the close CPU spring bones.
- **Accessories** as simple textured geometry, not flat cards where it shows: the bone and tooth necklace, the pouch on the belt and the fur shoulder piece.
  - Roughly 1 Kin in 3 has a necklace, 1 in 2 a pouch, and 1 in 5 a fur piece, per Kin, deterministic.
  - Lower detail levels drop them.

## Part 2: hair
- Denser hair cards with a proper root layer, so no scalp shows through.
- Fuller braids, and a real cord wrap.
- Remove any floating hair flakes.
- At least 4 hairstyles per sex, matched to the T6 faces' hairlines.

## Part 3: small look fixes
- No head tilt in idle.
- The ochre face paint goes on about half the Kin, not all, per Kin, deterministic.

## Part 4: performance and checks
- **Speed:** 60 fps with 400 Kin, and Kin GPU within about 4 ms (Elliott's decision). Report the cost of the new layers per detail level.
- **Tests:** a clipping check (the tunic doesn't go inside the body) over the worst frames of every clip, the bone-length tests, and the full `npm test`.
- **Shots:**
  - `docs/shots/step-07f/compare.png` (r4-1 next to the new Kin, man and woman);
  - a closest-zoom crop before and after;
  - a group of 8 Kin with mixed outfits.
- **BUILD_LOG** entry at the top, with the time report. Commit to main and push.
