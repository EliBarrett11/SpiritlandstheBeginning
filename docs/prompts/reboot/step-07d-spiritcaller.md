# Spiritlands: The Beginning, step 7d: the Spiritcaller

Read CLAUDE.md first and follow its speed rules. **Run this after step 7c.** If `docs/BUILD_LOG.md` has no 7c entry, stop and tell Elliott. Do Elliott's notes on 7c first, as Part 0b.

Do ONLY this step: the Spiritcaller, with her look, her four tribal masks, her movement and her casting animations, plus the turquoise spirit light. No spell gameplay. Spells come in a later gameplay step; here, casting is triggered by debug keys and the effect is only the casting light on her, not a spell landing.

**The design is fixed by the unit design sheet:** https://claude.ai/artifact/R6tAMS7cawQCfQMrTwxyrt (the Spiritcaller section).

**The look targets:**
- `docs/reference/r4/r4-2_spiritcaller.png`: her turnaround.
- `docs/reference/r5/r5-1..4_*_mask.png`: the four masks from the front, side and back.
- `docs/reference/r5/r1-7_tribal_masks.png`: the approved master sheet.

## Part 0: art
The references are on branch `art/r5-masks`. Bring them into main with `git fetch origin art/r5-masks`, then `git checkout origin/art/r5-masks -- docs/reference/r5`, and commit. No new textures are needed: reuse the T4 carved wood and rope, the T5 fur, suede, cloth and feathers, and the T3 boulder for the stone. If a material truly can't be made from these, say so in the log.

## Part 1: her body and clothing
- She is always a woman. Use a female body from the 7b pipeline, tall and upright. Her body is fully covered: no face, and very little skin (forearms and hands only).
- Build her clothing from her turnaround:
  - a heavy, shaggy fur cloak down to the calves, with a ragged hem and layers;
  - a layered hide and woven dress with fringes;
  - a woven poncho panel on her back, tinted in the tribe dye;
  - a sash and hanging cloth strips in the tribe dye;
  - bone and turquoise ornaments;
  - wrist wraps and fur-topped wrapped boots;
  - long braids with bone beads hanging from under the mask.
- **Cloak movement:** the cloak and cloth strips get spring-bone or simple cloth movement at close detail. They swing with her walk, lift when she casts big, and sway in the shared wind.

## Part 2: the four masks (the hero detail)
- Model each mask in code from its three views, at noticeably higher detail than anything else on a unit:
  - **Bison:** dark oak, curved horns with cord-wrapped bases, a fur fringe.
  - **Heron:** pale birch, a long beak, a fan of grey feathers.
  - **Serpent:** a scaled surface, a coiled snake over the brow, fangs, braided cords.
  - **Owl:** a round facial disc, ringed eye holes, a hooked beak, a mane of feathers.
- Use T4 carved wood with painted lines in the tribe dye, small turquoise inlays that faintly glow, bone beads and cord drops, and feather cards from `t5_feathers` (coloured per mask).
- **No metal.** The reference backs show brass buckles and rivets, but this is a Stone Age people. Use rawhide lacing, cord knots and bone toggles instead.
- The mask fully covers the face from every angle, including from above. It is fixed to the head and never clips into the braids or the cloak.
- **Mask viewer:** `?view=unit` shows each mask on its own on a turntable, as well as worn.

## Part 3: the staff and the spirit light
- **The staff:** a twisted driftwood staff with cord wraps, bone and turquoise dangles, and dyed cloth strips. It is topped by a rough turquoise crystal cluster (code-built faceted stone, slightly see-through, with inner glow).
- **The spirit light** is the only turquoise magic in the world, so it must look special but restrained, never like a laser:
  - **Idle:** a faint pulse in the crystal, and tiny motes drifting up.
  - **Casting small:** light gathers in the crystal with a brighter pulse, turquoise mist curls around the staff head, and soft light reaches her cloak and the ground within about 4 m.
  - **Casting big:** both arms up, light pours up from the crystal into the air as glowing smoke and embers, her cloak lifts, and the inlays in her mask glow. Strong turquoise light reaches the ground within about 10 m, and a short bloom flash fires at the release.
- All of this is real light on the scene (a limited number of dynamic lights) plus particles, and it reads at night as well as by day.

## Part 4: her animations
Use the 7b/7c pipeline. Her movement must feel different from a Kin: slower, upright and composed, with authority.
- **The base set** in her own style: walk (staff in hand, planted every other step), run (staff held across the body), idle (both hands on the staff, a slow look-around), turn.
- **Hers:**
  - cast small (one arm forward with the staff);
  - cast big (both arms raised, the staff overhead);
  - channel (a loop for spells that keep going);
  - staff strike (a melee swat);
  - hit flinch, knocked down and get up, die;
  - **appear:** the respawn at the Spirit Circle, rising out of a burst of turquoise light;
  - **guided prayer:** she stands at the circle while Kin pray.
- **Foot IK and look-at** as in 7b. During a cast, she looks at the cast target.
- **Debug:** with her selected, `1` casts small at the cursor, `2` casts big, `3` channels, `4` plays appear, and `T` cycles her tribe (mask and dye).

## Part 5: performance and checks
- She is always drawn at full detail when on screen (she is unique, one per tribe), plus a simple far version at planet zoom.
- Four Spiritcallers casting big at once, among 400 Kin, must hold 60 fps on the RTX with the worst frame under 20 ms. Report her cost and the spirit-light cost separately in the budget overlay.
- **Tests:**
  - the mask covers the face (a test camera ring around her head at many angles sees no face);
  - the clips loop cleanly;
  - the full `npm test` at the end.
- **Shots and videos:**
  - the turnaround compared with r4-2 in `docs/shots/step-07d/compare.png`;
  - all four masks compared with r5 in `docs/shots/step-07d/masks.png`;
  - a close walk;
  - cast small and cast big, by day and at night (videos, about 10 s);
  - appear at the Spirit Circle;
  - four tribes side by side.
- **BUILD_LOG** entry at the top: what was built, the honest verdict, perf, and the time report. Commit to main and push.
