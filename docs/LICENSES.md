# Licences of outside sources

Everything else in Spiritlands is made for the game: code, and Elliott's own texture art in `art/raw`.
The outside sources below are used only offline by the tools. The game ships only what the tools bake from them
(`public/units/kin.bin`); the sources stay in `art/src`, which is never served or bundled.

## MakeHuman base mesh, skeleton, skin weights and shape targets (step 7b)

- **Used:** `base.obj` (body, eyes and teeth, plus the tights and skirt helper shells as clothing shapes),
  `default.mhskel`, `default_weights.mhw`, and `targets/macrodetails/*` (gender, age, muscle, weight, height, race).
  Copied to `art/src/makehuman/`.
- **Where from:** https://github.com/makehumancommunity/makehuman (master), folders `makehuman/data/3dobjs`,
  `makehuman/data/rigs` and `makehuman/data/targets/macrodetails`.
- **Licence:** CC0 1.0 Universal (public domain dedication). The project's `LICENSE.md`, section C, says the base
  mesh, proxies, targets and modifiers, textures, clothes, and poses and expressions are released under CC0 1.0. The
  weights file's header says `"license": "CC0"`, and the target files say they were explicitly released as CC0 in
  September 2020. No attribution is required; we credit MakeHuman anyway.
- **Copies kept:** `art/src/makehuman/LICENSE.md` and `art/src/makehuman/LICENSE.ASSETS.md` (the CC0 text, as below).

## CMU Graphics Lab Motion Capture Database (steps 7b, 7b2, 7c)

- **Used clips:**

  | Clip | What it is |
  |---|---|
  | 77_02 | standing |
  | 82_08 | stand still (step 7b2, replaces 111_28, which had the arms folded) |
  | 113_21 | standing still |
  | 35_01 | walk (step 7b2: the stroll, replaces 08_05) |
  | 35_18 | run/jog (step 7b2: the task jog, same subject as the walk; replaces 16_45) |
  | 74_18 | "slope 3": walking up a slope (step 7b2, replaces 74_14) |
  | 18_08 | conversation, explaining with hand gestures (step 7b2: a speaker and a listener) |
  | 19_08 | conversation, explaining with hand gestures, the other subject (step 7b2: a speaker) |
  | 140_06 | idle (step 7b2: a listener) |
  | 137_28 | "normal wait" (step 7b2: a listener) |
  | 69_16 | turn in place |
  | 80_71 | chopping wood (step 7c: chop) |
  | 26_10 | bend, lift (step 7c: pick up logs) |
  | 26_09 | bend, pick up (step 7c: put down logs, the end of the take) |
  | 62_10 | hammering sequence (step 7c: hammer) |
  | 111_17 | pick up (step 7c: lift) |
  | 62_21 | coiling a rope (step 7c: tie a lashing) |
  | 79_04 | digging (step 7c: dig and level) |
  | 23_03 | kneels, comforts another, subject B (step 7c: kneel, pray, rise) |
  | 94_01, 94_02, 94_05 | dances, "unknown" in CMU's index (step 7c: the three Campfire dance loops) |
  | 111_37 | wave (step 7c) |
  | 79_69 | very happy (step 7c: celebrate) |
  | 02_07, 02_08 | swordplay (step 7c: club ready, the two swings, block) |
  | 90_18 | rug-pull fall (step 7c: knocked down backwards, die a) |
  | 140_01 | get up, face down (step 7c) |
  | 140_08 | get up from lying on the back (step 7c) |
  | 77_02 (again) | standing (step 7c: the base for point, flinch, knocked down forwards, die b and drown, shaped by code layers) |
  | 35_18, 35_01 (again) | run, walk (step 7c: the base for the panic run and wading, shaped by code layers) |

  They are in `art/src/cmu/`, as BVH.
- **Where from:**
  - The original database: http://mocap.cs.cmu.edu/.
  - The BVH conversion: the 2010 "MotionBuilder-friendly" release by Bruce Hahne (cgspeed). It came from the GitHub
    mirror https://github.com/sfd158/cmu-mocap (`data/NNN/NN_MM.bvh`). Its `READMEFIRST.txt` is kept in
    `art/src/cmu/`.
- **Terms (from the CMU database's FAQ):** "The motion capture data may be copied, modified, or redistributed without
  permission." The game ships only retargeted, resampled poses baked into `public/units/kin.bin`.
- **Credit line (as CMU asks):** *The data used in this project was obtained from mocap.cs.cmu.edu. The database was
  created with funding from NSF EIA-0196217.*
- **Credit to the converter:** BVH conversion by B. Hahne (cgspeed), 2010.

## meshoptimizer (step 7b, a tool dependency only)

- `meshoptimizer@1.1.1` on npm, MIT licence, © Arseny Kapoulkine. It is used by `tools/units.mjs` to reduce the
  meshes and is not shipped.

---

## CC0 1.0 Universal: the full text (from MakeHuman's LICENSE.ASSETS.md)

# Creative Commons CC0 1.0 Universal

CREATIVE COMMONS CORPORATION IS NOT A LAW FIRM AND DOES NOT PROVIDE LEGAL SERVICES. DISTRIBUTION OF THIS DOCUMENT DOES NOT CREATE AN ATTORNEY-CLIENT RELATIONSHIP. CREATIVE COMMONS PROVIDES THIS INFORMATION ON AN "AS-IS" BASIS. CREATIVE COMMONS MAKES NO WARRANTIES REGARDING THE USE OF THIS DOCUMENT OR THE INFORMATION OR WORKS PROVIDED HEREUNDER, AND DISCLAIMS LIABILITY FOR DAMAGES RESULTING FROM THE USE OF THIS DOCUMENT OR THE INFORMATION OR WORKS PROVIDED HEREUNDER.

### Statement of Purpose

The laws of most jurisdictions throughout the world automatically confer exclusive Copyright and Related Rights (defined below) upon the creator and subsequent owner(s) (each and all, an "owner") of an original work of authorship and/or a database (each, a "Work").

Certain owners wish to permanently relinquish those rights to a Work for the purpose of contributing to a commons of creative, cultural and scientific works ("Commons") that the public can reliably and without fear of later claims of infringement build upon, modify, incorporate in other works, reuse and redistribute as freely as possible in any form whatsoever and for any purposes, including without limitation commercial purposes. These owners may contribute to the Commons to promote the ideal of a free culture and the further production of creative, cultural and scientific works, or to gain reputation or greater distribution for their Work in part through the use and efforts of others.

For these and/or other purposes and motivations, and without any expectation of additional consideration or compensation, the person associating CC0 with a Work (the "Affirmer"), to the extent that he or she is an owner of Copyright and Related Rights in the Work, voluntarily elects to apply CC0 to the Work and publicly distribute the Work under its terms, with knowledge of his or her Copyright and Related Rights in the Work and the meaning and intended legal effect of CC0 on those rights.

1. __Copyright and Related Rights.__ A Work made available under CC0 may be protected by copyright and related or neighboring rights ("Copyright and Related Rights"). Copyright and Related Rights include, but are not limited to, the following:

    i. the right to reproduce, adapt, distribute, perform, display, communicate, and translate a Work;

    ii. moral rights retained by the original author(s) and/or performer(s);

    iii. publicity and privacy rights pertaining to a person's image or likeness depicted in a Work;

    iv. rights protecting against unfair competition in regards to a Work, subject to the limitations in paragraph 4(a), below;

    v. rights protecting the extraction, dissemination, use and reuse of data in a Work;

    vi. database rights (such as those arising under Directive 96/9/EC of the European Parliament and of the Council of 11 March 1996 on the legal protection of databases, and under any national implementation thereof, including any amended or successor version of such directive); and

    vii. other similar, equivalent or corresponding rights throughout the world based on applicable law or treaty, and any national implementations thereof.

2. __Waiver.__ To the greatest extent permitted by, but not in contravention of, applicable law, Affirmer hereby overtly, fully, permanently, irrevocably and unconditionally waives, abandons, and surrenders all of Affirmer's Copyright and Related Rights and associated claims and causes of action, whether now known or unknown (including existing as well as future claims and causes of action), in the Work (i) in all territories worldwide, (ii) for the maximum duration provided by applicable law or treaty (including future time extensions), (iii) in any current or future medium and for any number of copies, and (iv) for any purpose whatsoever, including without limitation commercial, advertising or promotional purposes (the "Waiver"). Affirmer makes the Waiver for the benefit of each member of the public at large and to the detriment of Affirmer's heirs and successors, fully intending that such Waiver shall not be subject to revocation, rescission, cancellation, termination, or any other legal or equitable action to disrupt the quiet enjoyment of the Work by the public as contemplated by Affirmer's express Statement of Purpose.

3. __Public License Fallback.__ Should any part of the Waiver for any reason be judged legally invalid or ineffective under applicable law, then the Waiver shall be preserved to the maximum extent permitted taking into account Affirmer's express Statement of Purpose. In addition, to the extent the Waiver is so judged Affirmer hereby grants to each affected person a royalty-free, non transferable, non sublicensable, non exclusive, irrevocable and unconditional license to exercise Affirmer's Copyright and Related Rights in the Work (i) in all territories worldwide, (ii) for the maximum duration provided by applicable law or treaty (including future time extensions), (iii) in any current or future medium and for any number of copies, and (iv) for any purpose whatsoever, including without limitation commercial, advertising or promotional purposes (the "License"). The License shall be deemed effective as of the date CC0 was applied by Affirmer to the Work. Should any part of the License for any reason be judged legally invalid or ineffective under applicable law, such partial invalidity or ineffectiveness shall not invalidate the remainder of the License, and in such case Affirmer hereby affirms that he or she will not (i) exercise any of his or her remaining Copyright and Related Rights in the Work or (ii) assert any associated claims and causes of action with respect to the Work, in either case contrary to Affirmer's express Statement of Purpose.

4. __Limitations and Disclaimers.__

    a. No trademark or patent rights held by Affirmer are waived, abandoned, surrendered, licensed or otherwise affected by this document.

    b. Affirmer offers the Work as-is and makes no representations or warranties of any kind concerning the Work, express, implied, statutory or otherwise, including without limitation warranties of title, merchantability, fitness for a particular purpose, non infringement, or the absence of latent or other defects, accuracy, or the present or absence of errors, whether or not discoverable, all to the greatest extent permissible under applicable law.

    c. Affirmer disclaims responsibility for clearing rights of other persons that may apply to the Work or any use thereof, including without limitation any person's Copyright and Related Rights in the Work. Further, Affirmer disclaims responsibility for obtaining any necessary consents, permissions or other rights required for any use of the Work.

    d. Affirmer understands and acknowledges that Creative Commons is not a party to this document and has no duty or obligation with respect to this CC0 or use of the Work.

## The new people (step 13a)

- **People made with MetaHuman Creator (Epic Games).** The MetaHuman meshes, textures, hair and clips are kept in
  the private repo `EliBarrett11/SpiritlandsPeople` and are never committed here: `npm run people` copies them into
  `public/people/` (ignored by git) for local runs and the deploy; `npm run check:people` (also run in CI) fails if
  any of them is tracked.
- **Motion:** 100STYLE (Ian Mason, Sebastian Starke, Taku Komura), CC BY 4.0, and the CMU Graphics Lab Motion
  Capture Database, http://mocap.cs.cmu.edu/ (the database was created with funding from NSF EIA-0196217),
  retargeted to the MetaHuman skeleton in the private repo's tools.
- The same credits are shown in the game, at the bottom of the settings menu.
