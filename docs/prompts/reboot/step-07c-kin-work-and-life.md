# Spiritlands: The Beginning, step 7c: Kin work, worship, fighting, falling and drowning

Read CLAUDE.md first and follow its speed rules. **Run this after step 7b2 (the Kin motion fix).** If `docs/BUILD_LOG.md` has no 7b2 entry, stop and tell Elliott.

**Read the 7b and 7b2 log entries first.** It says whether motion capture won or code-made animation was chosen.
- **Motion capture won:** follow this prompt as written.
- **Code-made animation was chosen:** build every clip below as code-made animation on the same skeleton, at the same quality bar.

**Elliott's notes on 7b override this prompt.** If he asked for 7b fixes, do those first, as Part 0b.

## Part 0: fix the "noodle arms" first (Elliott's 7b2 verdict)
Elliott: 7b2 "brings the quality of units to a passable level" and the new animations are better. But "when performing animations, the Kin will stretch out their arms unnaturally, like noodle arms that do not look human... This happens very frequently for every Kin when moving their arms." Every 7c clip moves the arms a lot, so this must be fixed and locked by tests **before** any new clip.

A human arm never changes length. Stretching means something writes a bone **length** (a translation or a scale), not only a rotation, or that two poses are blended in a way that does not keep length. Find which layer does it; don't guess.

1. **Measure first.** Build a bone-length check (in `npm run units:check` or a test helper). It reports the upper-arm, forearm, hand, clavicle, thigh and shin length of a pose as a ratio to the rest pose, on **both** drawing paths:
   - **GPU path:** the baked animation texture as the shader reads it, sampled between frames too, since the GPU interpolates;
   - **CPU path:** the 40 close Kin after every layer.

   Run it over every frame of every clip and body, **during cross-fades** (walk↔jog, talk↔listen, idle↔stroll, the 0.6 s talk fades, the settle step) and with each CPU layer switched on alone: arm-swing scale 0.85-1.15×, look-at, nods, laugh, weight shift, stoop, foot IK and the clavicle "keep rest shape, take the motion's change" fix. Write a table to the log: the worst ratio per clip, blend and layer.
2. **Likely suspects, to check in this order:**
   - **Joint positions from the source.** The CMU BVH translation channels, or the 7b2 wrist-to-`FingerBase` mapping, write positions into our bones. Only the hips may take translation; every other bone takes rotation only, at our rest length.
   - **Blending matrices linearly.** On the GPU, interpolating between baked frames, or cross-fading two clips by mixing 4x4 matrices or positions, shortens and bends limbs. Blend local rotations as quaternions (slerp or nlerp) and rebuild from rest lengths. Or bake rotation plus fixed offset per bone instead of full matrices.
   - **The time-warp.** It resamples frames; check that it resamples rotations, not positions.
   - **Per-instance scale** (size ±4 %) applied to bones unevenly, or applied twice.
   - **IK** (foot IK, or any hand IK) that stretches to reach a target. Clamp the reach to 99 % of the chain length; never scale bones.
   - **Skin weights.** A vertex weighted to bones far apart (for example the forearm to the spine) stretches when they move apart, even with correct bones. Check the arm and armpit weights on the MakeHuman mesh after any re-weighting that 7b or 7b2 did.
3. **Fix it at the root.** No bone except the hips may change length, by more than 1 %, on either path, at any frame, blend or layer. Skin should not stretch visibly: elbow and shoulder volume look natural through a full arm swing and the talk gestures.
4. **Tests** (`test/kinClips.test.ts`; keep them for every later step):
   - bone lengths within 1 % of rest, for every clip, every body, every in-between sample at quarter frames, and every cross-fade pair at 25 / 50 / 75 %;
   - the same with every CPU layer on;
   - shoulder to wrist distance never more than the summed rest lengths.
5. **Proof:** a side-on and front-on close-zoom video of one Kin running through talk, listen, walk↔jog and stop (`docs/shots/step-07c/video-arms.webm`), plus a before/after frame grab of the worst case from the table.

Then go on to Part 1. Every new 7c clip and layer must pass the same bone-length tests.

Do ONLY this step: the rest of the Kin animation set, with debug triggers. Gameplay rules for wood, building, worship and combat come in later gameplay steps. Here, actions are triggered by debug commands and change nothing in the economy. No other unit types.

**The design is fixed by the unit design sheet:** https://claude.ai/artifact/R6tAMS7cawQCfQMrTwxyrt. Read its sections on movement and behaviour and on animations.

## Part 1: clips
Add these clips using the same pipeline as 7b. Use motion capture where a good clip exists in the library, and code-made animation or code layered over a close clip where it doesn't. Log which clips came from which source.

| Group | Clips |
| --- | --- |
| Work | chop a tree (a two-handed overhead swing with the stone axe), pick up logs, put down logs, hammer and lift (building), tie a lashing, dig and level ground (with a digging stick) |
| Worship | kneel and pray (with a slow sway), rise |
| Dance | 2-3 dance loops for the Campfire, stamping and turning, different per Kin |
| Social | point, wave, celebrate (arms up) (talking and its gestures were done in 7b2; reuse them) |
| Fight | club ready stance, club swing (2 variants), block, flinch front and back |
| Flee | panic run (arms up, looking back over the shoulder) |
| Fall | knocked down (front and back), get up from the front and from the back, die (2 variants), ragdoll |
| Water | wade through shallow water (slower, knees lifting, arms out for balance), drown (a short splash and struggle, then sinking) |

## Part 2: making it look right
- **Line up with the target.** The axe head must hit the tree trunk at the trunk's real position and height, with no swinging through air or into the bark.
  - Use hand IK on the impact frame.
  - Hammers and hands reach the wall or post being built, using the building parts from 6b.
  - Log pick-up reaches the actual pile.
- **Props.** A stone axe moves from belt to hands when chopping, and a club is held when fighting. A digging stick appears for levelling, and a log bundle for carrying. Props attach to hand bones and never float.
- **Impacts.**
  - Chopping throws small wood chips and makes the tree shiver.
  - Hammering puffs a little dust.
  - Footsteps on dry earth kick tiny dust.
  - Keep it subtle.
- **Ragdoll.** Use a lightweight ragdoll in the render code: verlet or a small physics library, whatever is cheapest and stable. Blend into it from the animation and back out to a get-up clip.
  - The rules only decide where the unit ends up and when it can stand. The ragdoll is visual, but it must land where the rules say, with no clipping into the ground.
  - Cap simultaneous ragdolls to keep the budget; extra ones fall back to the knocked-down clips.
- **Death.** A Kin that dies stays on the ground for about 20 s, then fades out, with no pop.
- **Water (Elliott's rule: deep water kills, as in the classic genre).**
    - **Shallow water** (up to about 0.9 m deep) can be waded. The rules slow the unit to about 60% speed. Show the wade walk, with a waterline on the legs, ripples and a few splashes.
    - **Deep water** (over about 0.9 m) kills any unit the moment it enters. This happens in the rules, not just the visuals: a unit that walks, is pushed, is blasted or lands there dies at once.
        - Pathfinding never routes through deep water, so units only end up there when forced.
        - The visual is about 1.5 s: a splash, a brief struggle, then sinking with bubbles. The body is gone; there is no corpse.
        - A ragdoll that lands in deep water ends in the drown visual.
    - Put the depth threshold in one rules constant so it can be tuned.
- **Variety.** Every looped clip starts at a random time and plays at 95-105% speed, so groups never move in sync.

## Part 3: debug triggers (no economy changes)
- With Kin selected, the keys start: chop the nearest tree, build at the nearest Hut plot (which also advances the 6b debug progress), level the nearest plot, pray at the village centre, dance in a circle, talk, fight a target dummy, and flee from the cursor.
- **Debug blast:** a key that knocks every Kin within 6 m of the cursor into ragdolls, away from the point. Use it near the shore to test blasting units into the sea.
- **Viewer:** `?view=unit` gets every new clip, with a target placed in the scene (tree, wall, dummy or shallow water).

## Part 4: performance
- 60 fps on the RTX with 400 Kin doing mixed actions in a village with the 60 Huts, including 20 ragdolls at once. The worst frame must stay under 20 ms.
- Report the `units` budget per detail level, and the ragdoll and IK CPU cost.
- Kin GPU stays at about 3-4 ms (Elliott's decision after 7b2, `MAX_CLOSE` 80). New clips must not push it past 4 ms.

## Part 5: checks
- **Tests:**
  - the new clips loop cleanly;
  - no foot sliding during work clips;
  - axe-to-trunk contact error under 5 cm;
  - ragdolls end on the ground with no penetration;
  - shallow water slows units;
  - entering deep water by walking, pushing or blasting kills the unit at once, deterministically;
  - pathfinding never routes through deep water;
  - the full `npm test` at the end.
- **Shots and videos** (~10 s each):
  - chopping close-up;
  - a building crew working on a Hut;
  - prayer group;
  - Campfire dance at night;
  - a club fight;
  - a blast with ragdolls;
  - wading across a shallow ford;
  - Kin blasted off a beach into deep water and drowning;
  - 400 Kin at mid zoom doing mixed work.
- **BUILD_LOG** entry at the top: the clip source list, the honest quality verdict per clip group, perf, and the time report. Commit to main and push.
