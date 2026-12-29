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
  /** After this many points (a walk of up to about 600 m) a search goes on as a long one, in what the others leave of
   * the budget, or at least longLeast points a tick, until it is there or the land is done (step 230). */
  maxPoints: 10000,
  longLeast: 600,
  /** Step 230: a goal shut in by walls or trees (a search that ends within this many points) is reached from the open
   * ground nearest it, at most this many points further out. */
  shutPoints: 64,
  shutRings: 6,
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
  /** Step 168 (Elliott: the fastest route, but not too close to deep water, where a fight throws people in): what a step
   * costs extra (% of a dry one) on a point beside deep water (0), and one point further off (1; points are 3 m apart).
   * So a walker goes up to about that much further round to keep clear, and never gives up a real short cut for it. */
  shoreCostPct: [70, 25] as const,
  /** Step 17a: paths are straightened: a walker aims at the furthest of this many path points ahead in a clear line. */
  lookAhead: 8,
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
  /** Step 57 (Elliott): a Campfire from the build bar (as many as you like, a small wood cost; 2 x 2 cells) and the
   *  Spirit Circle (one standing or being built at a time; 3 x 3 cells; its large area spreads from its own spot). */
  campfireWood: 2,
  campfireStageWood: [1, 1, 0, 0] as const,
  campfireWorkTicks: 150,
  campfireLevelWork: 80,
  campfireMaxBuilders: 3,
  circleWood: 10,
  circleStageWood: [2, 3, 3, 2] as const,
  circleWorkTicks: 600,
  circleLevelWork: 240,
  towerStageWood: [1, 2, 2, 1] as const,
  towerWorkTicks: 450,
  towerLevelWork: 160,
  towerMaxBuilders: 6,
  /**
   * Step 16a: the Dock (type 9, 2 x 4 cells) and the Balloon Hut (type 10, 3 x 3 cells): wood, its split over the four
   * stages, one Kin's work (about 50 s), levelling, and at most this many builders.
   */
  dockWood: 6,
  dockStageWood: [1, 2, 2, 1] as const,
  balloonWood: 8,
  balloonStageWood: [2, 2, 2, 2] as const,
  /** Step 144: the Storehouse (type 11, 3 x 3 cells): wood, its split over the four stages, one Kin's work (about 50 s), levelling, builders. */
  storeWood: 8,
  storeStageWood: [2, 2, 2, 2] as const,
  storeWorkTicks: 500,
  storeLevelWork: 200,
  storeMaxBuilders: 6,
  yardWorkTicks: 500,
  yardLevelWork: 200,
  yardMaxBuilders: 6,
  /** Step 10a: the Shade lodge's pit: its middle points sink this far (cm) below the plot, the ramp to its door half that. */
  shadeDigCm: 100,
  /** Builders sent when a plot is placed with none of your Kin selected (the nearest idle ones). */
  autoBuilders: 3,
  /** Levelling work (builder-ticks): about 8 s each for three builders. The ground moves in levelSteps steps. */
  levelWork: 240,
  levelSteps: 4,
  /** Step 196 (Elliott): how many people live in a home, by size: everyone but the Spiritcaller needs a place, warriors too. */
  houses: [5, 8, 12] as const,
  /** A home raises a child while at least this many people live there (inside or out) and a place is free: this many ticks a child, by size. */
  family: 2,
  childTicks: [600, 500, 400] as readonly number[],
  /** A Hut's birth bar when full (Building.birthT). It stands still, and is kept, while the home raises no child. */
  birthFull: 1000000,
  popCap: 100,
  /** A home grows bigger after this many ticks of good care (small to medium, medium to large): full, whole and thriving
   *  (below). Then it takes the wood, and its residents build it. */
  growTicks: [3600, 12000] as readonly number[],
  /**
   * Step 201 (Elliott): what a home needs: food (a Storehouse of its tribe with food in it) and spirit (a Spirit Circle or
   * a Campfire of its tribe, while the Spiritcaller lives), both within reachCm. With neither, one of them or both it is
   * struggling, getting by or thriving (HOME_*): per cent of the speed its children come at, and care gained a tick
   * (hundredths; only a full, whole home gains any). A home goes without food only this many ticks after its last.
   */
  homeReachCm: 4500,
  homePct: [25, 50, 100] as const,
  homeCare: [-25, 0, 100] as const,
  homeHungryTicks: 300,
  /** Step 216 (Elliott: a reason to settle): a home fed from a Storehouse, with a grove or a herd's grazing place within
   *  homeReachCm of it, has fresh food: per cent of the speed its children come at, and of the care it gains. */
  freshPct: 150,
  /** Step 201: per cent more mana from people who live in a small, medium and large home; per cent of a tribe's mana its
   *  fires take while they light a home; and how many times as fast people heal inside, by the home's size. */
  homeManaPct: [0, 10, 25] as const,
  lightPct: 5,
  homeHeal: [1, 1, 2] as const,
  /** Residents who come out to build a growing Hut. */
  growBuilders: 3,
  /** Village area for placing (step 16b): this many grid steps (about 20 m) round its Spirit Circle and each of its
   *  finished buildings, so a base grows as its buildings spread. */
  areaSteps: 7,
  /** Step 16b: round the Spirit Circle (the village centre) the area reaches this far to begin with (about 40 m). */
  circleSteps: 14,
  /** Step 16b: how far beyond its area (about 45 m) the rival looks for outpost spots (step 50: Towers may stand
   *  anywhere). */
  towerSteps: 15,
  /** Step 50 (Elliott): a finished Watch Tower's own area, a smaller Spirit Circle's (about 30 m). */
  towerAreaSteps: 10,
  /** Step 16a: a Dock may stand this many grid steps from the friendly area (about 120 m: the coast near most villages is cliff). */
  dockSteps: 40,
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

/** Step 204: the slopes round food are gently eased at the start of a match, where the land is too rough for homes. */
export const EASE = {
  /** The Hut plots this many grid cells each way count as the room beside a place. */
  roomCells: 13,
  /** Plots that would fit once the slopes are eased count this much (per cent): in full with up to the first height
   *  difference round them, half up to the second, not at all above it (hills and mountains stay). */
  countPct: 85,
  reliefCm: [2200, 3000] as readonly [number, number],
  /** Eased in full this far from the middle, less and less out to the second. */
  innerCm: 3000,
  outerCm: 5000,
  /** What is left of the height difference: about this much, but at least leastKeep thousandths of it. */
  toCm: 450,
  leastKeep: 220,
  /** Times the lumps are smoothed. */
  smooth: 4,
  /** Ground that keeps its shape: cliffs (a step this high between grid points), landmarks (markCells beyond their edge), old
   *  stones, bones and blowholes (thingCm round them), homes
   *  (homeCm round a village); the ground beside it is eased less, over keepSteps points. */
  cliffCm: 1400,
  markCells: 2,
  thingCm: 1400,
  homeCm: 4500,
  keepSteps: 4,
  /** Loose boulders this near are taken away, but for one in stoneKept. */
  stoneCm: 3200,
  stoneKept: 6,
} as const;

/**
 * Step 216 (Elliott: the start stays the main base, but a somewhat smaller one): as a match with food begins, low knolls
 * rise round each start, so less of the land there is flat enough for homes. One can still walk over them.
 */
export const KNOLLS = {
  /** Where they stand: from the first distance of a Spirit Circle rising to full height at the second, and sinking from
   *  the third to nothing at the fourth. */
  ringCm: [2600, 3200, 5200, 6400] as readonly number[],
  /** How far apart they lie, and how high they would get if no slope came out too steep (most are 1 to 4 m). */
  cellCm: 1300,
  highCm: 1000,
  /** Nothing moves within this of a building. */
  buildingCm: 700,
  /** No slope is made steeper than this (per mille; one can walk up 700). */
  maxGrade: 650,
} as const;

/**
 * Step 144 (Elliott): food. The plan: https://claude.ai/artifact/Lf4XbFoSCQB42iUPUNAi52. Integers only; times in 10 Hz
 * ticks, lengths in cm.
 */
export const FOOD = {
  /** A side's own grove: baskets it holds, ticks to grow one (8 a minute), and its plants (one picker each). */
  groveMax: 40,
  growTicks: 75,
  plants: 6,
  /** A shared grove is richer: 60 baskets, 12 a minute, 8 plants. */
  sharedMax: 60,
  sharedGrowTicks: 50,
  sharedPlants: 8,
  /** Picked bare, a grove grows at half speed until this full again (per cent). */
  bareUntilPct: 25,
  /** A side's own grove: this far from its Spirit Circle, and further from every other side by the third number (the
   *  first row that finds a place counts). */
  ownCm: [[7000, 9000, 4000], [6000, 10500, 2500], [5000, 12000, 0], [4000, 15000, 0]] as readonly (readonly [number, number, number])[],
  /** Shared groves in a match of 2, 3, 4 sides; at least so far from every Spirit Circle; the distances to the sides within
   *  spreadPct of each other; so far apart. */
  shared: [3, 3, 4] as readonly number[],
  sharedMinCm: 10000,
  /** Not further from a side than the nearest two sides lie apart (this per cent of it), while there is room. */
  sharedFarPct: 82,
  /** Where the sides cannot walk to each other: two more of their own, by distance as ownCm. */
  aloneCm: [[10000, 15000, 0], [9000, 20000, 0], [6000, 25000, 0]] as readonly (readonly [number, number, number])[],
  alone: 2,
  spreadPct: [10, 20, 35] as readonly number[],
  sharedApartCm: 5000,
  /** Any two groves at least this far apart; from buildings; and at least this far above the sea. */
  apartCm: 3000,
  buildingCm: 2000,
  minHeightCm: 60,
  /** Step 204 (Elliott: natural open ground near food, for outposts): food lies where at least this share of the Hut plots
   *  round it can be built on (per cent; EASE); the first that finds a place counts. */
  roomPct: [50, 44, 39, 34, 30, 26, 23, 20, 17, 14, 12, 10, 8, 6, 4, 2, 0] as readonly number[],
  /** But never further from equal for the sides than this (as spreadPct), unless there is no other place at all. */
  fairPct: 20,
  /** A Storehouse must have room to stand this near a grove (step 146: or a herd's first place), nearest to furthest. */
  siteCm: [1700, 1950, 2200, 2450, 2700] as readonly number[],
  /** Its plants: rings round the middle (cm), a try every ringStep sixtieths of a turn, plants apartPlantCm apart with
   *  plantRoomCm free round them; the picker stands standCm outside; a plant blocks walking within plantCm. */
  ringsCm: [420, 560, 700] as readonly number[],
  ringStep: 3,
  apartPlantCm: 380,
  plantRoomCm: 60,
  standCm: 105,
  plantCm: 40,
  /** Nothing is built within this many cells of a grove's middle. */
  blockCells: 3,
  /** Ticks to pick a basket. */
  pickTicks: 40,
  /** Baskets a Storehouse holds. */
  storeMax: 100,
  /** Logs lying this near a Storehouse as it is finished go into it (cm). */
  logsRoundCm: 900,
  /** Kin gather on their own from groves within this of one of their Storehouses. */
  autoCm: 4000,
  /** One gatherer's baskets a minute (what the number of hands is worked out from). */
  perHand: 3,
  /** What the Kin keep in store on their own while nobody needs more (baskets): at least this many, in 'enough' this many per 100
   *  who eat, in 'plenty' this many per 100 people. */
  keepMin: 10,
  enoughPct: 40,
  plentyPct: 60,
  /** One more Kin gathers for every so many people while the store is below that. */
  handsPer: 30,
  /** With nothing to pick, a Kin you sent waits this long (ticks) before it goes back to the village. */
  waitTicks: 600,
  /** Step 145: eating. The first freePct of the match's population limit feed themselves; a basket feeds everyone beyond
   *  that for basketTicks. A tribe that eats and has had no food for hungryTicks is hungry. */
  freePct: 30,
  basketTicks: 3000,
  hungryTicks: 600,
  /** Well fed from this many baskets per 100 people, until there are fewer than the second number. */
  wellPct: 50,
  wellEndPct: 25,
  /** How fast children come (per cent), and the mana made, hungry, content and well fed. (Step 201: each home's own food
   *  decides how much hunger slows its children: BUILD.homePct.) */
  birthPct: [100, 100, 130] as const,
  manaPct: [90, 100, 100] as const,
  /** Before anyone eats: the interface tells a tribe this many short of its first mouth that it will need food. */
  soonPeople: 5,
  /** A destroyed Storehouse: per cent of its wood that lies about as logs (at most spillMax), the rest is lost. */
  spillPct: 50,
  spillMax: 24,
  /** Step 148: goods lying on the ground (the same share of a destroyed Storehouse's food, or what a carrier dropped): how
   *  long they lie, goods dropped this near each other make one heap, the most heaps, and ticks to take a load off one. */
  heapTicks: 3000,
  heapCm: 250,
  heaps: 60,
  heapPick: 15,
  /** Baskets one Kin takes at a time from a heap or a Storehouse (from a plant or an animal: one). */
  load: 3,
  /** Step 148: carriers on a route at most. */
  carriers: 4,
  /** Step 201: trade by itself: a Storehouse sends food to another whose homes are short of at least this many baskets of
   *  their fair share, until fewer than the second number; looked at this often (ticks). */
  tradeFrom: 5,
  tradeUntil: 2,
  tradeEvery: 50,
  /** Step 203: the same for wood, in logs. A pair of Storehouses with no way between them is tried again after noWayTicks. */
  woodFrom: 8,
  woodUntil: 3,
  noWayTicks: 1200,
  /** Step 203: idle Kin fill a store up to this many logs (food: storeMax). */
  woodFull: 50,
  /** Step 203: the trail a trade route wears: what a load adds, the most, and what it loses a second. A point of it every
   *  so many ticks of the carrier's walk; at most so many trails a tribe. */
  trailLoad: 60,
  trailMax: 600,
  trailFade: 1,
  trailStep: 15,
} as const;

/** Step 146: herds to hunt (src/sim/herds.ts). Lengths in cm, times in ticks. */
export const HERD = {
  /** Herds in a match of 2, 3, 4 sides; their distances to the sides within spreadPct of each other; at least so far from
   *  every Spirit Circle, from groves and other herds, and above the sea. */
  herds: [2, 3, 3] as readonly number[],
  spreadPct: [12, 18, 24, 30, 36, 60] as readonly number[],
  minCm: 6000,
  /** Nor further from a side than this per cent of what the nearest two sides lie apart. */
  farPct: 82,
  /** Where the sides cannot walk to each other: a herd each, at most this far off. */
  aloneCm: 20000,
  apartCm: 4000,
  minHeightCm: 60,
  /** Step 216 (Elliott: contested places worth settling): one herd grazes beside each shared grove first, this near it
   *  (nearest, furthest), where there is most room. */
  besideCm: [2500, 4500] as const,
  /** Its grazing places: how many, the nearest and furthest two of them lie apart, how much more uneven the others may lie,
   *  and how far they keep from groves. */
  places: 3,
  legCm: [1400, 2600] as const,
  placePct: 20,
  groveCm: 1500,
  /** The most grid points looked at for a way between two places; ground lower than this is no way for it. */
  routePoints: 30000,
  wadeCm: 5,
  /** Grid points of its way a herd remembers; an animal further than this from the middle takes the straight way. */
  trail: 16,
  farCm: 1500,
  /** Ticks an animal can swim (one left behind by the herd, or one whose land was sunk). */
  swimTicks: 300,
  /** Animals in a full herd and in a new one; ticks to a young one (two or more left) and to a new herd once hunted out. */
  max: 8,
  newSize: 4,
  breedTicks: 800,
  newTicks: 3000,
  /** It grazes at least this long at a place, up to twice that; within roamCm of its middle, a few steps every strayTicks. */
  grazeTicks: 700,
  roamCm: 650,
  strayTicks: 130,
  /** Speeds a tick: straying, walking on, running (Kin run 33). */
  strayCm: 7,
  walkCm: 11,
  runCm: 60,
  /** Hunters a herd at most; how near they come to strike; ticks of blows one animal takes, together; and after how long
   *  without a blow it is let go. */
  hunters: 4,
  reachCm: 190,
  killWork: 60,
  loseTicks: 100,
  /** Baskets on a fallen animal, ticks to cut one off it, and how long it lies before it is no good. */
  baskets: 8,
  cutTicks: 30,
  rotTicks: 3000,
  /** Kin hunting on their own leave this many alive. */
  keep: 3,
} as const;

/**
 * Step 10b: training warriors at the four lodges, warrior orders and practice on straw dummies. Integers only; times in
 * 10 Hz ticks, lengths in cm. Arrays by warrior (Shieldbearer, Emberthrower, Truthsinger, Shade: ROLE_* 1-4).
 */
export const WAR = {
  /** Step 54: a Watch Tower's platform height (cm; the view's TW.deck), the drop for someone knocked off it. */
  towerDeckCm: 460,
  /**
   * Step 135 (Elliott): training runs on mana, not time: what one warrior takes, by lodge. However much there is,
   * a Kin is inside at least trainMinTicks.
   */
  // Step 208: a tribe makes less mana than it did, so a warrior takes less: armies grow at about the pace they had.
  trainMana: [35, 40, 35, 40] as const,
  trainMinTicks: 40,
  /**
   * Kin at a lodge at most, by lodge: one inside and one full ring waiting round it (13a-fix; was 5 a lodge). All four
   * stand on the same 3 x 3-cell plot, whose ring holds 33-38 (the grid's cells vary across a cube face): one ring
   * on the smallest plot. test/lodgeLine13aFix.test.ts checks one ring holds them.
   */
  queueMax: [34, 34, 34, 34] as readonly number[],
  /** Step 102, a lodge on repeat: it keeps this many in its line, and leaves a village its last few Kin. */
  repeatLine: 2,
  repeatLeave: 4,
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
  doorXCm: [-127, -60, 0, 0] as const, // step 50: the big lodges drawn 4/3 wider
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
  /** Step 152: guards of the Spiritcaller stand this far apart round her, and move once she is guardStepCm on. */
  guardHerCm: 220,
  guardStepCm: 120,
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
  /** At night one idle warrior in sitOdds sits (step 185: at its own place). */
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

/** Step 205 (Elliott): warriors guard homes, Kin shelter in them, enemies storm them. Lengths in cm, times in ticks. */
export const HOME_WAR = {
  /** Kin at work or idle see attackers within fearCm and run home when its door is within shelterCm. */
  fearCm: 1200,
  shelterCm: 3000,
  /** They come out once no enemy has been within calmCm of the door for calmTicks; guards go back in after guardCalm. */
  calmCm: 2000,
  calmTicks: 60,
  guardCalm: 30,
  /** Shieldbearers charge at attackers within chargeCm of the door (chargeHitCm when the home is being hit); Truthsingers
   *  come out for those within singCm. */
  chargeCm: 1200,
  chargeHitCm: 2000,
  singCm: 1100,
  /** With a Shade on guard the home sees sightM metres and unmasks enemy Shades within spotCm. */
  sightM: 45,
  spotCm: 2500,
  /** Storming: whoever comes within doorCm of the door goes in and drives one out every stormTicks, thrown throwCm; the
   *  others wait within waitCm. Up to setOn of those within fightCm turn on whoever comes out. Nobody goes back in for
   *  unsafeTicks. */
  doorCm: 130,
  waitCm: 450,
  stormTicks: 30,
  throwCm: 250,
  fightCm: 900,
  setOn: 2,
  unsafeTicks: 200,
} as const;

/**
 * Step 11a: fighting. Starting numbers (Elliott tunes them in play). Per role: Kin, Shieldbearer, Emberthrower,
 * Truthsinger, Shade, Wanderer; the Spiritcaller has her own.
 */
export const COMBAT = {
  hp: [60, 160, 90, 100, 80, 60] as readonly number[],
  callerHp: 300,
  /** Melee: a blow's damage, ticks between blows, reach (cm, centre to centre). Kin: fists; Shieldbearer: flint sword;
   *  Emberthrower: a fire swipe; Truthsinger: a push; Shade: dagger; the Spiritcaller: her staff. */
  meleeDmg: [5, 14, 6, 4, 8, 5] as readonly number[],
  meleeTicks: [12, 14, 12, 12, 12, 12] as readonly number[],
  meleeCm: [140, 180, 140, 140, 140, 140] as readonly number[],
  callerDmg: 20,
  callerTicks: 16,
  callerCm: 170,
  /** Step 211: standing her ground: a little over the longest melee reach, as she never steps in. */
  callerStillCm: 185,
  /** Step 207 (Elliott: fights should be easy to read): those fighting on the spot keep roomCm from everyone but the
   *  enemy they fight, easing apart by up to roomStepCm a tick, never in the middle of a swing. */
  roomCm: 200,
  roomStepCm: 8,
  /** Those running in to a fight steer this far clear of each other. */
  runInCm: 160,
  /** Whoever comes into a fight goes, from roundCm away, to a side of its enemy with clearCm free round it. */
  roundCm: 450,
  clearCm: 125,
  /** This many strike one enemy at a time; the others wait turnCm from it. */
  strikersMax: 4,
  turnCm: 260,
  /** A blow lands this many ticks after the swing starts (the punch's and the sword's strike frames). */
  meleeLand: 4,
  /** Shoves (Kin and Shieldbearers): at most one every shoveTicks; one swing in shoveOdds is a shove (when ready);
   *  it does shoveDmg and throws the target shoveCm[0]..shoveCm[1] away (a Kin's shove: the low end; step 149: was 150..300). */
  shoveTicks: 60,
  shoveOdds: 3,
  shoveDmg: [2, 6] as readonly number[],
  shoveCm: [225, 450] as readonly number[],
  /** Emberthrower: two fireballs (one from each palm) every fireTicks, leaving fireLeave ticks into the push; each does
   *  ballDmg to a body within directCm of where it lands and ballSplash (falling off) within splashCm, which also
   *  knocks bodies back knockCm[0]..knockCm[1] (Step 149: was 150..340). Flight at fireCmPerTick (step 149: was 170, then 120; step 151: 145); reach
   *  fireRangeCm. Buildings take ballBuildingPct per cent (Step 136: was 300) and catch fire from fireballs only at or
   *  under ballBurnPct per cent of their health (was: at the first hit). */
  /** Step 149 (Elliott): slower fire (was 22), so that Shieldbearers beat Emberthrowers. Step 151: 40 to 43, which makes
   *  up for the faster ball. */
  fireTicks: 43,
  fireLeave: 5,
  fireCmPerTick: 145,
  /** Step 49 (Elliott): at or under this per cent of full health a unit is nearly dead: fireballs knock a Shieldbearer
   *  back only then, and dizzy stars circle its head. */
  reelPct: 20,
  fireRangeCm: 1800,
  /** Step 179 (Elliott: 12 of them should kill a few of 12 Shieldbearers): was 20. */
  ballDmg: 24,
  ballSplash: 6,
  directCm: 80,
  /** (Step 207: was 200; people in a fight stand further apart.) */
  splashCm: 220,
  knockCm: [225, 500] as readonly number[],
  ballBuildingPct: 50,
  ballBurnPct: 50,
  /** The two balls fly this far apart (cm, each side of the line). */
  twinCm: 30,
  /** The Shieldbearer's shield takes this per cent off fireballs from the front (step 149: 50 to 70; step 179: 40, step 183: 30, as
   *  their own side's fireballs no longer hurt them; step 207: 24, as a spread-out line is hit by fewer at once). */
  shieldPct: 24,
  /** Emberthrowers step back from melee enemies closer than kiteCm, to kiteToCm away. */
  kiteCm: 400,
  kiteToCm: 700,
  /** Step 183: with Shieldbearers of their own within lineCm, Emberthrowers run behind them, behindCm further back, from a
   *  melee enemy closer than wardCm (alone they still back off at a walk). */
  lineCm: 1600,
  behindCm: 500,
  wardCm: 600,
  /** Step 183: a Shieldbearer busy with a melee enemy within pinCm can't turn its shield to fireballs: they do pinnedPct per cent. */
  pinCm: 250,
  pinnedPct: 175,
  /** Step 152: an Emberthrower strikes an enemy within its melee reach + swipeCm; it runs from an enemy Truthsinger
   *  closer than singerCm, to singerToCm away. */
  swipeCm: 40,
  singerCm: 900,
  singerToCm: 1250,
  /** Step 152: one that struck at an enemy within blowsCm in the last blowsTicks is too busy to hear a chant. */
  blowsCm: 500,
  blowsTicks: 40,
  /** Step 152: how near a Shade that isn't disguised unmasks enemy Shades, on foot and from a Watch Tower. */
  spotCm: 1000,
  spotTowerCm: 2500,
  /** Step 152: people come out of a Hut that is hit for enemies within defendCm; calmTicks after the last trouble they go back in. */
  defendCm: 1500,
  calmTicks: 100,
  /** Step 152: a fire this strong (of 1000) brings the nearest `dousers` idle Kin within douseCm, unasked. */
  douseAt: 400,
  dousers: 2,
  douseCm: 3000,
  /** Step 152: whoever hurt a Spiritcaller within plunderTicks of her death takes plunderPct per cent of her tribe's mana. */
  plunderPct: 25,
  plunderTicks: 100,
  /** Height: +1 m of range per 2 m of height advantage, at most +4 m (ranged only). */
  heightMaxCm: 400,
  /** Warriors on guard, attack-move or idle take on enemies within scanCm (scanned every scanTicks); an enemy they
   *  chose themselves is let go past leashCm. */
  scanCm: 1000,
  scanTicks: 5,
  leashCm: 1600,
  /** Kin take on enemy warriors within fleeCm (unless ordered; step 149: they fled before). */
  fleeCm: 800,
  /** Healing: 1 health a second after healAfter ticks without being hurt. */
  healAfter: 100,
  /** The chant: reach, the most listeners, ticks to convert a Kin / a warrior, the cooldown after an interruption. */
  chantCm: 700,
  listenMax: 6,
  convertKin: 80,
  convertWarrior: 140,
  chantCool: 40,
  /** Knock-downs: ticks in the air and on the ground (one roll; two rolls take rollExtra more in the air).
   *  Step 176 (Elliott): they lie there a beat before getting up: knockDown ticks, up to knockDownMore longer (a group
   *  thrown together doesn't rise as one); the getting up is the last of it. */
  knockFly: 7,
  rollExtra: 4,
  knockDown: 20,
  knockDownMore: 5,
  /** Step 176: nobody is shoved over again until steadyTicks after getting up (a crowd can't keep one man on the ground). */
  steadyTicks: 60,
  /** Step 136: flung by a spell: ticks in the air = flingTicks + one more each flingCmPerTick thrown. */
  flingTicks: 7,
  flingCmPerTick: 220,
  /** Over 2 rolls from this far (cm; the renderer's knocked-down-2). */
  twoRollsCm: 350,
  /** Falls: a drop of over fallCm (a cliff) does fallPerM health per metre fallen. */
  fallCm: 400,
  fallPerM: 10,
  /** Step 54 (Elliott): fireballs a Watch Tower soaks before the one on it is hurt (each climb up), and how far a melee enemy pulls them out at its door (cm). */
  towerSoak: 3,
  pullOutCm: 150,
  /** The Spiritcaller comes back at her Spirit Circle this long after her first death (while it stands); step 16b:
   *  each later death doubles it (callerBack x 2^deaths), up to callerBackMax (20 s, 40 s, 80 s ... 10 min 40 s). */
  callerBack: 200,
  callerBackMax: 6400,
  /** Buildings' health by type (Hut, Campfire, Spirit Circle, woodpile (never hurt), four lodges, Watch Tower (step 16b: 900,
   *  so an outpost can be taken down),
   *  step 16a: Dock, Balloon Hut); melee does
   *  meleeBuildingPct per cent of its damage to them (step 233: was 25; Elliott: 10 Shieldbearers fell an empty home in
   *  about 10 s). */
  buildingHp: [600, 400, 2000, 0, 1000, 1000, 1000, 1000, 900, 800, 700, 800] as readonly number[],
  meleeBuildingPct: 80,
  /** Fire spreads to buildings within spreadCm (edge to edge): one chance in spreadOdds a second each. */
  spreadCm: 300,
  spreadOdds: 8,
  /** A burning building's fire: lowered this much a tick per Kin putting it out (it grows 8 a tick). */
  douse: 12,
  /** A Shade kneels this long setting a fire. */
  setFireTicks: 60,
  /** A dead body stays this long. */
  bodyTicks: 200,
} as const;

/**
 * Step 25: the combat overhaul's proposed rules (the combat design page's defaults, 2026-12-17). On only in the
 * Combat Arena (?arena=1, the 'combatRules' command) until Elliott approves them for the real game.
 */
export const COMBAT2 = {
  /** Faster fights: a melee blow's damage by role (Kin, Shieldbearer, Emberthrower, Truthsinger, Shade, Wanderer). */
  meleeDmg: [10, 26, 8, 5, 18, 6] as readonly number[],
  /** Step 25c (smooth fights): where each melee fighter stands from its enemy, centre to centre, so the blow meets the
   *  body (fists and dagger close, the flint sword further), by role; the Spiritcaller's staff. A fighter in place
   *  only steps again when pushed more than slackCm off it (no shuffling), and swings only when facing its enemy
   *  within faceCos (per 1024: about 30 degrees). */
  standCm: [85, 125, 90, 90, 80, 90] as readonly number[],
  callerStandCm: 135,
  slackCm: 60,
  arriveCm: 45,
  /** A fifth attacker waits this far from the enemy for a free side. */
  waitCm: 280,
  faceCos: 887,
  /** Fireballs: a direct hit and the splash's most (even faster fights, Elliott). */
  ballDmg: 26,
  ballSplash: 8,
  /** The shield takes this per cent off fireballs from the front. */
  shieldPct: 70,
  /** Pairing (Elliott 2026-12-17: chaotic battles): up to pairMax melee attackers on one enemy, one on each side (front,
   *  right, back, left); the rest find another, enemies nobody is fighting yet first. */
  pairMax: 4,
  /** A blow from the side (more than 60 degrees off the target's facing) and from behind (more than 120). */
  sidePct: 150,
  backPct: 200,
  /** A Shieldbearer blocks one front blow (not a shove) in blockOdds. */
  blockOdds: 3,
  /** A Shade's first blow out of its disguise. */
  shadeFirstPct: 300,
  /** Fighting while wading (melee and fireballs). */
  wadePct: 50,
  /** No high-ground bonus in melee (Elliott). Nerve and routs are off too (units fight to the death; only spells make
   *  them run); the nerve numbers below stay for a later look (nerveOn). */
  nerveOn: false,
  uphillPct: 100,
  uphillCm: 100,
  /** Nerve (0..100). Losses: a friend dying within friendCm, outnumbered 2 to 1 within nearCm (a second), hit from
   *  behind, its own Spiritcaller dying. Gains a second: no enemy within nearCm, its Spiritcaller within callerCm, on
   *  its own village's land. Breaks at 0 (runs), rallies at rallyAt. */
  friendDies: 25,
  friendCm: 1000,
  nearCm: 1000,
  outnumbered: 8,
  backHit: 5,
  callerDies: 30,
  calm: 3,
  callerNear: 3,
  callerCm: 1500,
  home: 2,
  rallyAt: 50,
  /** How hard losses hit by role (per cent): Kin break first, Shieldbearers last; units sent to attack hold longer. */
  dropPct: [150, 70, 100, 100, 100, 100] as readonly number[],
  orderedPct: 75,
} as const;

/** Step 17a: group moves. */
export const FORMATION = {
  /** A group whose people all stand within this many metres of its middle keeps its shape when sent further. */
  keepM: 12,
} as const;
