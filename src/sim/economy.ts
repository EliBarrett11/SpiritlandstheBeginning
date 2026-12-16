/**
 * Step 9a: every number of the wood economy and the player's orders, in one table (easy to tune). Integers only;
 * times in 10 Hz ticks, lengths in cm. The starting guesses are the plan's
 * (https://claude.ai/artifact/NyVJzVh7iNHDuRre5VtUsW).
 */
export const ECONOMY = {
  /** Logs in one tree. The first one cut fells it; the rest are cut from the fallen trunk. */
  logsPerTree: 4,
  /** Ticks of one Kin's chopping to cut a log (about 6 s). */
  cutTicks: 60,
  /** Kin working one tree at a time (they stand on opposite sides). */
  maxPerTree: 2,
  /** A Chop order moves on to the nearest tree with room within this of the last one (cm), else it ends. */
  nextTreeCm: 1500,
  /** A group chop order spreads its Kin over trees within this of the ordered one (cm), 2 per tree. */
  groupSpreadCm: 3000,
  /** A used-up tree leaves a stump; a sapling appears after this many ticks (2 minutes)... */
  saplingTicks: 1200,
  /** ...and it is a full tree again this many ticks after the stump (6 minutes); only full trees can be chopped. */
  regrowTicks: 3600,
  /** Where a chopper stands: this far from the trunk's axis (cm; the renderer fits the swing exactly). */
  chopStandCm: 70,
  /** Cutting a fallen trunk: stand this far beside its axis (cm). */
  buckStandCm: 75,
  /** A log as the rules see it (cm): the first cut is at the stump, the rest step along the trunk. */
  stumpCm: 40,
  logCm: 150,
  /** The fallen trunk blocks walking as circles of this radius (cm) every trunkStepCm along its uncut part... */
  trunkBlockCm: 22,
  trunkStepCm: 70,
  /** ...over this length (cm) past the next cut: a short obstacle (the crown beyond it is soft). */
  trunkBlockLenCm: 450,
  /** The fall: away from the chopper who cut it, leaning this many parts in 4 towards the downhill side. */
  fallDownhill: 2,
  /** A carrier puts its log on the woodpile from this far in front of it (cm). */
  pileDropCm: 140,
  /** Logs a woodpile draws (two stacks of 60; the count itself is unlimited). */
  pileShown: 120,
  pileStack: 60,
  /** Orders a Kin can queue with Shift. */
  queueMax: 8,
  /** Every order runs at the jog (step 10b: 3.3 m/s, MATCH_SCALE.kinWalkCmPerTick). */
  orderSpeedCmPerTick: 33,
} as const;

/**
 * Step 9a: pathfinding (A*-style searches over the rules' grid points, run backwards from the goal so one search
 * serves a whole group). A search spends at most `budget` point expansions per tick (all searches together), so
 * 50 orders in one tick never spike; units wait for their path (a tick or two) standing where they are.
 */
export const PATHING = {
  /** Point expansions per tick, all searches together (step 10a: 2500, from 6000: about 1 ms a tick at most). */
  budget: 2500,
  /** A search gives up after this many points (about 150 m round its goal): beyond, units walk straight. */
  maxPoints: 9000,
  /** The woodpile's standing search reaches this far (points; about 100 m round it). */
  pileMaxPoints: 4500,
  /** Slopes steeper than this are walls: rise per 1000 cm of run (tan 35 degrees = 0.700). */
  maxGradePerMille: 700,
  /** Deeper water than this (cm below sea level) cannot be walked (step 7c: shallow water is waded at 60 %). */
  deepCm: 90,
  /** A path point counts as passed within this of it (cm; cells are about 3 m). */
  passCm: 160,
  /** A wading step costs this many times a dry one, x100 (60 % speed). */
  wadeCostPct: 167,
} as const;

/**
 * Step 9b: building Huts, housing, births and growth (the plan's starting guesses; easy to tune). Integers only; times
 * in 10 Hz ticks, lengths in cm.
 */
export const BUILD = {
  /** Wood a Hut size needs, and how it splits over the four stages (footings, frame, walls, roof). */
  hutWood: [5, 4, 6] as const,
  stageWood: [[1, 1, 2, 1], [1, 1, 1, 1], [1, 2, 2, 1]] as const,
  /** One Kin's work (ticks) to build each size from its stage start (small ~40 s; growing a little longer). */
  workTicks: [400, 450, 500] as const,
  /**
   * Work per tick by the number of builders at it (x100). Step 12b: fitted to the new maximums (a small Hut 4, growing
   * 5 and 6, lodges 8): each extra builder still pays, less each time; 4 about 3.2x, 6 about 4.3x, 8 about 5.1x.
   */
  crewRate: [0, 100, 185, 260, 325, 380, 430, 470, 505] as const,
  /** Step 12b: at most this many builders on a Hut, by the size it is being built to (small 4; growing: medium 5, large 6). */
  hutMaxBuilders: [4, 5, 6] as const,
  /**
   * Step 10a: the four warrior lodges (Shieldbearer, Emberthrower, Truthsinger, Shade; BUILDING types 4-7): wood, its
   * split over the four stages (the Shade lodge digs first, so its footings take most), one Kin's work (about 60 s),
   * levelling (the Shade lodge's dig is a little more), and at most this many builders.
   */
  lodgeWood: [8, 10, 10, 8] as const,
  lodgeStageWood: [[2, 2, 2, 2], [2, 2, 4, 2], [2, 3, 3, 2], [3, 1, 2, 2]] as const,
  lodgeWorkTicks: [600, 600, 600, 600] as const,
  lodgeLevelWork: [240, 240, 240, 320] as const,
  lodgeMaxBuilders: 8,
  /**
   * Step 14d: the Watch Tower (BUILDING type 8, 2 x 2 cells): wood, its split over the four stages (footings, legs and
   * braces, the platform, the parapet and ladder), one Kin's work (about 45 s), levelling, and at most this many builders.
   */
  towerWood: 6,
  towerStageWood: [1, 2, 2, 1] as const,
  towerWorkTicks: 450,
  towerLevelWork: 160,
  towerMaxBuilders: 6,
  /** Step 10a: the Shade lodge's pit: its middle points sink this far (cm) below the plot, the ramp to its door half that. */
  shadeDigCm: 100,
  /** Builders sent when a plot is placed with none of your Kin selected (the nearest idle ones). */
  autoBuilders: 3,
  /** Levelling work (builder-ticks): about 8 s each for three builders. The ground moves in levelSteps steps. */
  levelWork: 240,
  levelSteps: 4,
  /** Kin a Hut houses, by size. */
  houses: [4, 7, 10] as const,
  /** A lived-in Hut adds a Kin every this many ticks, by size (40 s, 30 s, 20 s)... */
  birthTicks: [400, 300, 200] as const,
  /** ...while the tribe is below its housing total + this, and below popCap. */
  birthSlack: 2,
  popCap: 100,
  /** A Hut full for this long (ticks) grows to the next size when the woodpile has the wood (60 s, 90 s). */
  growFullTicks: [600, 900] as const,
  /** Residents who come out to build a growing Hut. */
  growBuilders: 3,
  /** Village area for placing: the friendly area plus this many grid steps (about 20 m). */
  areaSteps: 7,
  /** A newcomer stays inside its new Hut this long before coming back out (ticks). */
  moveInTicks: 40,
  /** Step 12b: idle Kin look over the village's work this often (ticks), each on its own tick slot (by id). */
  jobEvery: 20,
  /** Step 12b: repair: health a log mends (a building's health is out of 1000), and health per tick per builder rate unit (x100). */
  repairPerLog: 100,
  repairRate: 2,
  /** Step 12b: Kin chop for a site the nearest tree: first looked for within this of it (cm), then anywhere. */
  chopForSiteCm: 8000,
  /** Step 12b: a site's tree to chop for is looked up again this often (ticks) or once it has no room. Loose logs within looseLogCm are fetched. */
  treeEvery: 50,
  /** Step 12b: a Kin with no path left still over 3 m from its tree this long (ticks) gives it up; it is left alone this long. */
  stuckTicks: 100,
  badTreeTicks: 600,
  looseLogCm: 8000,
  /** Haulers (a cancelled site's wood back to the woodpile) pick up logs within this of the site (cm). */
  haulReachCm: 1500,
} as const;

/**
 * Step 10b: training warriors at the four lodges, warrior orders and practice on straw dummies. Integers only; times in
 * 10 Hz ticks, lengths in cm. Arrays by warrior (Shieldbearer, Emberthrower, Truthsinger, Shade: ROLE_* 1-4).
 */
export const WAR = {
  /** Training time inside the lodge: 12 s, 16 s, 16 s, 14 s. */
  trainTicks: [120, 160, 160, 140] as const,
  /**
   * Kin at a lodge at most, by lodge: one inside and one full ring waiting round it (13a-fix; was 5 a lodge). All four
   * stand on the same 3 x 3-cell plot, whose ring holds 33-38 (the grid's cells vary across a cube face): one ring
   * on the smallest plot. test/lodgeLine13aFix.test.ts checks one ring holds them.
   */
  queueMax: [34, 34, 34, 34] as readonly number[],
  /**
   * 13a-fix: the line rings the lodge (lodgeLine.ts): round its plot, ringOutCm outside the plot's edge (the plot is
   * solid to walking: as close to the walls as a Kin can stand, like a builder). Places every ringGapCm, the first
   * ringStartCm round from the front; a full ring starts another ringGapCm further out.
   */
  ringOutCm: 75,
  ringGapCm: 110,
  ringStartCm: 110,
  /** Within this of the door the Kin goes in (cm). */
  doorCm: 45,
  /** The lodges' doors across the plot (cm; the kit's door offsets; the door axis is the plot's facing). */
  doorXCm: [-95, -45, 0, 0] as const,
  /** Reach of each warrior's own attack (cm): spear, fireball, chant, club. */
  rangeCm: [170, 1400, 700, 140] as const,
  /** Ticks between attacks (the Truthsinger's chant is held, not repeated). */
  attackTicks: [16, 30, 0, 14] as const,
  /** A melee blow lands this many ticks after the swing starts; a fireball leaves the hand after fireLeave ticks and flies fireCmPerTick. */
  meleeLand: 5,
  fireLeave: 5,
  fireCmPerTick: 220,
  /** A chant seats Kin-dummies within this (cm). */
  chantCm: 900,
  /** Guard: stays within this of its spot (cm). */
  guardCm: 800,
  /** Attack-move looks for dummies this often (ticks). */
  scanEvery: 2,
  /** Formation: places across and rows apart (cm), the jitter on each. */
  colCm: 150,
  rowCm: 175,
  jitterCm: 15,
  /** Idle warriors: rest, then practise, for these many ticks ([min, max]). */
  restTicks: [80, 260] as [number, number],
  drillTicks: [100, 220] as [number, number],
  /** Practice blows (Shieldbearers and Shades) and fire flares (Emberthrowers) every so many ticks ([min, max]). */
  drillHit: [14, 26] as [number, number],
  /** Idle warriors walk back to their place when further than this (cm). */
  postSlackCm: 300,
  /** At night idle warriors gather by their lodge; one in sitOdds sits. */
  sitOdds: 3,
  /** A straw dummy's body blocks this radius (cm); a Kin-dummy's. */
  dummyCm: 25,
  kinDummyCm: 30,
  /** Most dummies at once (debug). */
  dummiesMax: 64,
  /** How charred a dummy gets (fireball hits). */
  charMax: 4,
  /** A seated Kin-dummy stays down this long after the chant stops (ticks). */
  sitTicks: 25,
} as const;
