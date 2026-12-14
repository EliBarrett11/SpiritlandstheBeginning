# Spiritlands: The Beginning, step 7e: the four warriors and the Wanderer

Read CLAUDE.md first and follow its speed rules. **Run this after step 7d.** If `docs/BUILD_LOG.md` has no 7d entry, stop and tell Elliott. If Elliott left notes on 7d, do them first, as Part 0b.

Do ONLY this step: the looks, props and animations of the Shieldbearer, Emberthrower, Truthsinger, Shade and Wanderer. No combat rules, training or AI. Actions are triggered by debug keys, as in 7c, and change nothing in the rules except what Part 4 says.

**The design is fixed by the unit design sheet:** https://claude.ai/artifact/R6tAMS7cawQCfQMrTwxyrt (the sections on each unit, movement and animations).

**The look targets:** `docs/reference/r4/r4-3..7_<unit>_<man|woman>.png`.

**Rules from Elliott:**
- Every warrior is trained from a Kin, so it **keeps that Kin's body, skin, face and hair**. Only the clothes, props, paint and stance change.
- There are man and woman versions of each one. The Wanderer has no tribe.

## Part 0: reuse, don't rebuild
- Use the 7b/7b2/7c pipeline unchanged: bodies, faces, clips, GPU bake, close CPU layers, detail levels, and the bone-length tests from 7c Part 0.
- Use the existing materials: T4 (wood, rope, carved), T5 (fur, suede, cloth, feathers, hair), T6 (smoked hide, wraps, trims, accessories) and T3 (boulder, for stone heads).
- Tribe colour is the dye on cloth and paint (Bison madder red by default). It must switch per tribe (Heron indigo, Serpent malachite green, Owl saffron) with a debug key.
- Every new clip passes the bone-length and foot-slide tests.

## Part 1: the five looks (man and woman each)
1. **Shieldbearer** (r4-3):
   - layered boiled hide and bone plate armour, with a bison-fur mantle and the dyed sash;
   - ochre and ash war paint, and the horned headpiece as in the sheet;
   - a heavy round hide shield on a bent-wood frame, painted with the tribe animal, on the left arm;
   - a long stone-tipped spear.
2. **Emberthrower** (r4-4):
   - lean, with soot-blackened arms and small burn scars;
   - a leather apron over a hide kilt, a dyed head wrap and wrapped legs;
   - **real fire in both open palms**: flames, smoke and sparks, with a warm light on the arms and chest (one shared light per group, not one per unit, within budget).
3. **Truthsinger** (r4-5):
   - a long fringed hide robe painted with spirals and a dyed band;
   - bone and turquoise beads, and long braids with feathers;
   - a round hand drum on one arm and a bone rattle in the other hand. No book.
4. **Shade** (r4-6):
   - a wolf-pelt hood and a wrist cord, all undyed (no red strips, whatever the sheet shows);
   - dark, quiet clothes.
5. **Wanderer** (r4-7):
   - wild and ragged: matted hair, a mix of furs and torn hide, no tribe colour, bare feet or worn wraps.

## Part 2: animations (motion capture where good, code-made where not; log which)
- **Every unit:** idle (its own stance), walk, run, turn, hurt, die (falls, then the 7c ragdoll), and wade (7c water rules).
- **Shieldbearer:**
  - shield-up guard idle;
  - spear thrust and an overhead strike;
  - a shield block;
  - a shield shove that knocks a target back.
- **Emberthrower:**
  - the flame grows in the hand;
  - an overarm throw: the fireball leaves the hand on a visible arc, with a trail, and bursts into a code-made fire, smoke and ember splash where it lands. Effect only, no damage;
  - the hand re-ignites;
  - a close-range fire swipe.
- **Truthsinger:**
  - walking with the drum;
  - a chant loop: drum beats, rattle, swaying, and the mouth and head singing;
  - a staff-less defensive push.
- **The listeners (Kin and warriors):** a "sit and listen" clip set: sit down on the ground facing the singer, listen (sways and nods), then get up. Truthsingers and Spiritcallers never sit.
- **Shade:**
  - a crouched sneak walk;
  - a knife-less strangle or club attack (a short club);
  - "set fire": crouch and strike a spark, with a small flame and smoke on the target;
  - the disguise change (Part 4).
- **Wanderer:**
  - an aimless wander;
  - kneel and drink at water;
  - a wary look-around;
  - startle and flee.

## Part 3: debug triggers
With units selected, keys or the `window.__game` hooks:
- spawn each unit type, man or woman, for any tribe, from a chosen Kin (it keeps the Kin's body, face and hair);
- trigger every action above at a target or the cursor;
- start a Truthsinger chant, and make nearby Kin of another tribe sit and listen until the chant stops;
- switch tribe colour.

## Part 4: the Shade disguise (look only)
- **The disguise:** the Shade can disguise itself as a Kin of a chosen enemy tribe. It takes that tribe's Kin look (Kin clothes, that tribe's dye and paint), with a quick cloth-ripple change and a puff of dust.
- **The reveal:** a debug "select as enemy" reveals it. It snaps back to the Shade look with a short stagger.
- **In the rules:** store only `disguisedAs` (a tribe id) on the unit, deterministic. No AI or selection rules beyond this debug reveal.

## Part 5: performance
- 60 fps on the RTX with **400 mixed units**:
  - 300 Kin;
  - 25 of each warrior type;
  - 20 Wanderers;
  - 10 Emberthrowers with fire in hand and 5 fireballs in the air.
- Worst frame under 20 ms. Kin and warrior GPU together about 4 ms or less.
- Report the fire and particle cost separately.

## Part 6: checks
- **Tests:** the new clips pass the bone-length and foot tests; `disguisedAs` is deterministic; the full `npm test` at the end.
- **Shots:**
  - `docs/shots/step-07e/turnaround-<unit>.png`, man and woman next to the r4 sheet;
  - a lineup of all five next to a Kin and the Spiritcaller at the closest zoom;
  - a mixed army at mid zoom.
- **Videos (~10 s):**
  - `video-shieldbearer.webm` (guard, thrust, block, shove);
  - `video-emberthrower.webm` (a throw arcing and bursting);
  - `video-truthsinger.webm` (a chant with Kin sitting down around it);
  - `video-shade.webm` (disguise, sneak, set fire, reveal);
  - `video-wanderer.webm` (wander, drink).
- **BUILD_LOG** entry at the top, with an honest verdict and the time report. Commit to main and push.
