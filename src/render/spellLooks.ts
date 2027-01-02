/**
 * Spell looks: every number and colour of how a spell looks, in one table per spell, read by the drawing code each
 * frame. Elliott reviews a spell in the Spell Workshop (?spellshop=1) and says how it should look; the change is made
 * here. Spirit Bolt is the first and the quality template: later spells get a table of the same shape (Release,
 * Flight, Impact). Graphics only: never read by the rules.
 */
import * as THREE from 'three/webgpu';
import { SPELL_BOLT, SPELL_BRIDGE, SPELL_HUNGER, SPELL_SICK, SPELL_CALL, SPELL_EMBERS, SPELL_FEVER, SPELL_GATHER, SPELL_HOST, SPELL_STEP, SPELL_LEVEL, SPELL_MOUNTAIN, SPELL_QUAKE, SPELL_DRAKE, SPELL_SPEAR, SPELL_SWARM, SPELL_TRANCE, SPELL_VEIL, SPELL_WARD, SPELL_WIND } from '../sim/spells';

export type LookValues = Record<string, number | string>;

/** Spirit Bolt (Elliott 2026-12-17): three cyan bolts leave her free hand, weave round each other on a low arc with
 *  line-shaped trails, and crash down together (drawn by src/render/boltFx.ts). */
export const BOLT_LOOK: LookValues = {
  // Release, at her free hand.
  releaseMotes: 24, // motes thrown toward the target
  releaseFlash: 0.7, // flash at the hand
  gatherRadius: 0.8, // m, how far out the threads wind in from
  // Colours.
  coreColour: '#d8fbff', // the hottest: heads, the roots of the spikes
  trailColour: '#00c3ee', // the cyan of the flames, sparks, cracks and light
  deepColour: '#0446c4', // the tails cool to this
  earthColour: '#4a3524', // clods thrown up
  dustColour: '#5b4e3c',
  grassColour: '#5d7a2c', // torn turf
  // Flight.
  strands: 3, // flames
  weaveTurns: 2.2, // turns round each other in a flight
  weaveRadius: 0.7, // m, widest apart (mid-flight)
  arc: 0.22, // arc height as a share of the distance
  arcMax: 7, // m, highest arc
  flameGlow: 0.85, // how bright the flames are
  ribbonWidth: 0.42, // m, half the width of a flame
  trailLife: 0.42, // s, trail length
  sparkRate: 45, // sparks a second per flame
  light: 40, // light it casts while flying
  lightRange: 12, // m
  // Impact.
  darkTime: 0.07, // s of dark before the burst
  spikes: 13, // spikes of spirit fire
  spikeLength: 4.2, // m, the tall one a third more
  flashSize: 1.3, // m
  flashGlow: 5,
  burst: 90, // spirit sparks
  burstSpeed: 9, // m/s
  clods: 64, // clods of earth and stones
  tufts: 34, // torn turf
  throwSpeed: 9.5, // m/s, clods and turf
  dust: 34, // wisps of dust
  dustSize: 1.7, // m
  shockRadius: 2.1, // x the blast radius
  shockTime: 0.5, // s
  airBend: 0.45, // m, how far the front bends the picture
  craterSize: 5.6, // m across
  craterTime: 10, // s till it is gone
  coolTime: 7, // s the cracks glow
  wisps: 14, // wisps a second off the hot crater
  impactLight: 38,
  impactTime: 0.8, // s the impact light fades over
  shake: 0.35, // m, the camera's thump (near)
};

/** Sky Spear (coordinator's design, Elliott 2026-12-17): she thrusts her staff to the sky, a dark storm knot gathers
 *  over the target and flickers, then a forked white-violet bolt cracks down 2-3 times, the screen flashes, arcs crawl
 *  over the ground and jump to people near, and a star-shaped burn scar glows and fades (src/render/spearFx.ts). */
export const SPEAR_LOOK: LookValues = {
  // Colours.
  coreColour: '#f4f0ff', // white-hot
  glowColour: '#a488ff', // violet glow: arcs, sparks, flashes in the cloud
  deepColour: '#4a2ce0', // its outer edge
  stormDark: '#08080f', // the cloud where no light reaches
  stormLight: '#5a5b64', // and where the sky lights it
  flashDeep: '#34324e', // the flashes where the cloud is thick
  emberLow: '#3a0500', // the scar as it cools, from cold to hot
  emberMid: '#a83000',
  emberTop: '#dc7c00',
  glassColour: '#c9d4e6', // earth melted to glass
  sparkColour: '#ffb84a',
  soilColour: '#2c1f14', dustColour: '#6b5a45', grassColour: '#4d5a22', woodColour: '#5a3a1e', strawColour: '#a5823f',
  // Her cast.
  tattooFlare: 1.6, // her staff bead flares
  stones: 22, // stones and tufts that float up round her
  // The storm, its arm, the spear.
  stormFlash: 0.9, // light of the flashes inside the cloud
  stormShade: 0.8, // how dark the land under it goes
  cloudLight: 34, // the flashes' light on the land
  armVeins: 2.2,
  handLight: 0.9, // the spear's light on the hand and arm
  spearGlow: 5,
  spearLight: 60,
  // The strike.
  blink: 0.4, // dark over the screen just before
  screenFlash: 0.42, // white over the screen (near)
  flickers: 4, // strokes, a new shape each
  mainWidth: 0.95, // m
  forks: 9, // branches off the great channel
  forkLength: 4, // m
  boltGlow: 2,
  light: 420, // its light on the land
  lightRange: 48, // m
  ballGlow: 3.5,
  sparks: 150,
  sparkSpeed: 10, // m/s
  bend: 0.5, // m the front bends the picture
  shake: 0.3, // m, sharp and short
  // The arcs over the ground and from one to the next.
  groundArcs: 8,
  groundArcLength: 5, // m
  arcTime: 1.05, // s
  jumpGlow: 1.15,
  bones: 2.6, // how bright their bones show
  smokeTime: 4, // s the one struck smokes
  // What is left.
  scarTime: 22, // s
  scarEmber: 1.5,
  scarFresh: 3,
  roofTime: 40, // s a roof stays torn open (or until the building falls)
  stumpTime: 16, // s a split tree's stump stands
};

/** Ember Rain (coordinator's design, approved by Elliott 2026-12-17): she whirls her staff overhead and slams it down;
 *  a red glow spreads in the sky, embers and blobs of fire rain on a circle 24 m across (3 close Huts; Elliott 2026-12-17) for 6 s, big clumps burst, small
 *  fires spring up, a smoke column rises lit from below, a smouldering patch fades (src/render/emberFx.ts). */
export const EMBER_LOOK: LookValues = {
  // Colours: an ember from its hottest to its cooling.
  hotColour: '#ffa024',
  flameColour: '#ff5000',
  deepColour: '#8a1200',
  // Cast (caller.ts: sparks a second whirling round her, embers thrown out along the ground when the staff strikes).
  castSparks: 60,
  slamRing: 48,
  streamRate: 420, // sparks a second that stream up from her staff into the sky
  // The sky.
  radius: 12, // m (the cast's; the storm uses the rules' radius)
  skyHeight: 15, // m over the place, at least
  skyOver: 3.5, // m over whoever looks, while that is no more than:
  skyMost: 24,
  lidGlow: 2.2, // its coals
  seeThrough: 0.93, // how thin it is for one who looks down through it at the place
  copper: 0.92, // how far the daylight under it is turned
  light: 150, // the coals' light on the land
  haze: 0.9, // heat haze strength
  // What falls.
  drops: 3800, // embers and streaks at once
  driftShare: 0.42, // of them, those that drift
  streakSpeed: 17, // m/s
  dropGlow: 1.3,
  flakes: 2000, // ash
  // Great coals.
  coalSize: 0.95, // m
  coalGlow: 1.5,
  flagLong: 6.5, // m of fire behind one
  flagGlow: 1.25,
  splash: 34, // sparks where one bursts
  splashSpeed: 6.5, // m/s
  burstLight: 90,
  // The ground.
  creepGlow: 1.05, // the burning line and the coals in the black
  creepFlames: 90, // how many places a second the line is looked for flames
  smokeRate: 11, // smoke puffs a second
};

/** Spell id -> its proposed look (Spell Workshop only). */
/** Call of Kin (step 28): her cast, the slow golden orb and its threads, the wave, the called kneeling in light. */
export const CALL_LOOK: LookValues = {
  // Colours.
  goldColour: '#ffa41f', // the light: feathers, signs, flowers, the ancestors
  warmColour: '#ffe2a0', // its heart: quills, edges, sparks
  deepColour: '#c2560a', // the feathers' edges, the threads' cooler ends
  nightGlow: 0.62, // how much of its brightness is left in the dark
  // Cast (caller.ts: the light at her feet).
  riseRate: 60, // golden motes rising round her feet a second
  ringRate: 40, // motes drifting out round her a second
  gather: 30, // feathers that wind in to her hand
  // The bird.
  span: 3.6, // m from tip to tip
  bird: 1.0, // how bright
  beat: 2.1, // wing beats a second
  shed: 20, // feathers left behind a second
  birdLight: 34,
  feather: 1, // how bright a loose feather is
  // Where it lands.
  burst: 260, // feathers thrown
  landLight: 70,
  waveTime: 1.1, // s for the wave to reach the edge
  wave: 1.15,
  marks: 0.85, // the ring of signs
  bow: 0.85, // how far the grass bows
  flowers: 630,
  flowerSize: 0.26, // m tall
  flowerStay: 7.5, // s
  // The ancestors.
  ringAt: 0.78, // of the call's radius
  ancestors: 13, // how many stand in the ring
  ancestor: 1.05,
  // The called.
  threadGlow: 1,
  threadWide: 0.085, // m, half its width
  signFade: 1.8, // s after joining
  turnFlash: 0.8, // m
  joinLight: 3,
  stride: 0.6, // m between footprints
  printSize: 0.5, // m
  printLife: 4, // s
};

/** Whirlwind: the storm of dust, the dancer in it and her mask, the ribbons of wind, the track (windWorld.ts). */
export const WIND_LOOK: LookValues = {
  // Colours. (The dust has the land's: landAt in windRun.ts.)
  cloudColour: '#8f969e',
  cloudDeep: '#2c3138',
  ribbonColour: '#dfeaf0',
  sparkColour: '#a9d4ff',
  glowColour: '#5fa8e6', // deep inside, at night
  rimColour: '#bcd8ff', // moonlight on its edge
  claySkin: '#cfc4ae', // the mask: white clay, dark wood, ochre
  woodColour: '#38200f',
  ochreColour: '#a8501c',
  // The storm.
  thick: 1.15,
  sunlit: 0.92, // the side toward the sun
  shaded: 0.3,
  dancer: 1,
  nightGlow: 0.9,
  nightRim: 1.3,
  spin: 0.62, // turns a second
  climb: 0.22,
  // The ribbons, what flies, the ground.
  ribbon: 0.75,
  ribbonNight: 0.3,
  leaves: 1,
  track: 0.85,
  sparks: 0.9,
  sparkLight: 9,
};

/** Spirit Ward: the beadwork ring, the tribe's guardian, the mantles it leaves and their shields (wardFx.ts). */
export const WARD_LOOK: LookValues = {
  // Colours: the threads' light, the deep of the spirits' bodies, and each tribe's own.
  paleColour: '#eefaff',
  deepColour: '#16364f',
  spiritColour: '#7cc4ea',
  eyeColour: '#ffc24a',
  bisonColour: '#ff8436',
  lionColour: '#6fa4ff',
  serpentColour: '#4fe39a',
  owlColour: '#ffd052',
  // The cast and the ring.
  castLight: 16,
  beads: 1.1, // how bright each bead is
  ringGlow: 1,
  ringLight: 16,
  // The guardian.
  spiritSize: 3.7, // times its own shape, which is about 2 m high
  spiritBack: 2.2, // m behind the middle of its people
  spiritLight: 90,
  threads: 22, // threads that leave it for each one
  // The mantle and shields.
  mantle: 1,
  facing: 0.42, // how much of the weave shows straight on (it is clearest at its edges)
  mantleLight: 5, // by night, on the grass and the face
  shieldSize: 0.15, // m, half across
  shieldOut: 0.82, // m from them
  circle: 0.75, // radians a second
  // A blow, and one who would have been thrown.
  hitSparks: 22,
  hitLight: 16,
  holdSize: 1.7,
  holdLight: 26,
};

/** Fire Mountain (step 31): src/render/mountainFx.ts, plus the cast's bead and cracks in caller.ts. */
export const MOUNTAIN_LOOK: LookValues = {
  // Colours.
  hotColour: '#ffc46a', // the hottest light: blast, bombs' cores, thrown rock
  lavaColour: '#ff5a10', // lava thrown up, bombs' skins, the lit underside of the ash column
  beadColour: '#ff2a08', // her bead burning deep red as she casts
  // The cast.
  beadGlow: 2.2,
  castWidth: 0.3, // m, half its width
  crackGlow: 1.7,
  castDusk: 0.55, // how far the daylight sinks round her as she calls
  castEmbers: 150, // embers a second drawn into her hand
  castDust: 40, // dust jumps a second at the target (at the end)
  castDustR: 9, // m round the target
  castShake: 0.12, // the rumble
  // The rising.
  riseDust: 30, // dust clouds a second rolling out from its foot
  riseLight: 26,
  splitGlow: 1.5, // the light between the slabs
  riseShake: 0.35,
  heaveShake: 0.9,
  // The eruption.
  blastShake: 1.4,
  eruptShake: 0.12, // the steady tremble while it pours
  blastLight: 160,
  craterLight: 30,
  fountainRate: 45, // lava blobs a second out of the crater
  ashRate: 45, // ash flakes a second falling round it
  ashRadius: 45, // m
  haze: 0.9,
  gloom: 0.18, // how much the light dims near it
  dusk: 0.42, // the copper day under its roof
  columnFire: 1.5, // the fire in the pillar's folds
  strokeGlow: 2.4, // its lightning
  // Lava bombs.
  bombSize: 1.05, // m
  bombFlag: 3.4, // m of fire behind it
  bombArc: 10, // m (plus a third of the distance)
  trailRate: 30, // smoke puffs a second behind each
  bombLight: 45,
  bombBurn: 7, // s the fire burns where one lands
  bombShake: 0.35,
};

/** Earthshake (step 32): src/render/quakeFx.ts, the buildings' rocking (buildings.ts), the cast's bead in caller.ts. */
export const QUAKE_LOOK: LookValues = {
  // Colours.
  amberColour: '#ffb040', // her bead as she raises the staff, and the grit at the slam
  riftColour: '#ff5410', // the heat far down in the rifts
  // The cast.
  beadGlow: 2,
  slamLight: 14, // the flash at her bead as the staff strikes
  slamAt: 1.4, // s into the cast the staff's foot strikes (the clip's cue)
  slamShake: 0.45,
  // The quake.
  rollShake: 0.5, // the rolling camera shake (fades with distance)
  reach: 1, // how far the land breaks into plates, of the rules' reach
  backHigh: 0.95, // m: the back that rolls through the land from her to the spot
  waveHigh: 0.55, // m: the shocks' crests
  whip: 0.75, // how far the trees whip
  lean: 0.17, // how far the plates lean (m a metre)
  dustRate: 44, // puffs a second along the crests
  stoneRate: 30, // hops a second
  shedBits: 10, // thatch/plank bits a building sheds each wave
  // The rifts (3 s in).
  riftWide: 1.5, // m from a rift's line: plates this near fall in
  riftShake: 1.1,
  riftGlow: 1.9,
  riftLight: 22,
  dustGlow: 0.35, // the glow on the dust from below
  plumeRate: 22, // puffs a second out of the rifts
};

/** Level Ground: src/render/levelFx.ts, the rolling ground in swell.ts, the cast's bead in caller.ts. Peaceful and heavy: no shake. */
export const LEVEL_LOOK: LookValues = {
  // Colours.
  beadColour: '#6ff5e0', // her bead: soft turquoise
  ringColour: '#00d8b4', // the light: along her staff, the roots, the seams in the turf, the pattern
  coreColour: '#d2fff4', // the hot middle of it
  deepColour: '#046a78', // its thin ends
  soilColour: '#2f2115', // fresh earth on the swells' crests
  earthColour: '#8f7a60', // the hanging stones and crumbs
  grassColour: '#5d7030',
  dustColour: '#7c6e57',
  // The cast.
  early: 0.35, // the turf at the spot stirs before she presses the staff down: so much of its light and trembling
  beadGlow: 1.6,
  glow: 0.62, // how bright the light burns
  nightGlow: 0.5, // the ground's light at night, of its light by day
  staffWidth: 0.085, // m: the light winding along her staff
  staffRound: 0.13, // m: how wide it winds
  sweep: 0.3, // s: the light its ends leave behind them as she sweeps it
  poolSize: 2.2, // m: the ring that opens round her feet as the light goes into the ground
  poolTime: 0.5, // s
  roots: 6, // roots of light that race under the grass to the spot
  rootWidth: 0.19, // m
  rootTime: 0.34, // s they take
  rootStay: 0.9, // s they glow on
  // The ground wakes.
  stones: 64, // stones and crumbs that rise and hang
  stoneHigh: 0.75, // m: about knee height
  seams: 1.5, // the light in the turf's seams
  shiver: 1, // how the grass trembles
  // The swells.
  swell: 0.7, // m high
  swellTime: 2.1, // s for one to run from the middle to the rim
  swellGap: 0.85, // s between them
  crumbs: 9, // bits of earth a swell tosses, a second and metre round (thinly)
  crestDust: 7, // puffs of dust a second along the crests
  moteRate: 26, // spirit motes a second
  moteGlow: 1.3,
  light: 3, // soft turquoise light over it while it flows
  // It settles.
  skirt: 64, // puffs of dust that roll out as everything drops
  skirtSpeed: 4.6, // m/s
  dustSize: 2.1, // m
  // After.
  markGlow: 1.9, // the pattern in the turf
  markDraw: 0.55, // s it takes to draw itself
  markTime: 5, // s until it has faded
};

/** Rising Path: src/render/riseFx.ts, its slabs and falling water in pathSlabs.ts, the stone in the ground and the sea round it in pathGround.ts, the cast's bead in caller.ts. */
export const RISE_LOOK: LookValues = {
  // Colours.
  beadColour: '#e0a640', // her bead: earthy gold
  goldColour: '#ffa20a', // the light: behind her staff, the crack, the seams, the signs
  coreColour: '#ffe08a', // the hot middle of it
  deepColour: '#c04c08', // its thin ends
  stoneColour: '#5b5147', // the slabs
  earthColour: '#7a6248', // soil and stones thrown up
  grassColour: '#5d7030',
  dustColour: '#85745a',
  waterColour: '#7fa9b4', // water pouring off
  foamColour: '#e6f0f0', // spray and foam
  // The cast.
  beadGlow: 1.7,
  glow: 0.62, // how bright the light in the ground, the rock and the sea burns
  fireGlow: 1.35, // and the ribbons of it: her staff's, the crack's
  nightGlow: 0.6, // the ground's and the sea's light at night, of its light by day
  staffWidth: 0.13, // m: the light along her staff
  sweep: 0.42, // s: the light it leaves behind it as she sweeps it
  gritRate: 60, // grit and sparks a second behind it
  splits: 7, // cracks that open round her feet as she heaves
  // The crack of light that runs ahead.
  crackTime: 0.75, // s it takes to the far end
  crackGlow: 1.8,
  strands: 3,
  crackWidth: 0.2, // m
  crackStay: 0.9, // s it burns on over the turf
  // The slabs.
  slabHigh: 1.35, // m they leap over their place
  slabThick: 1.5, // m
  slabStay: 2.5, // s they lie before the ground takes over
  embers: 2.2, // the light in the seams between them
  rocks: 7, // bits of rock and soil each throws up on land
  turf: 2, // and torn tufts
  burstDust: 3, // and puffs of dust
  dustSize: 1.5, // m
  motes: 4,
  moteGlow: 1.3,
  light: 5,
  // At sea.
  spray: 9, // puffs of spray as each breaks the surface
  footSpray: 9, // spray a second where the falling water lands
  fallTime: 3.2, // s the water goes on running off after the rock has come to rest
  // The last ones slam home.
  slamDust: 40,
  slamSpeed: 6.5, // m/s
  shake: 0.2,
  // After.
  signGlow: 1.9, // the carved signs
  signDraw: 1.1, // s for them to light from the far end back to her
  signTime: 6, // s until they have gone out
  signMotes: 16, // motes a second off them
  stoneTime: 16, // s until the stone has broken up and the ground shows again
};

/** Wasting Fever: src/render/feverFx.ts (the plague spirit, the withered ground, the sick), the cast in caller.ts. */
export const FEVER_LOOK: LookValues = {
  // Her cast.
  beadColour: '#b8c83a', // her bead: sickly yellow-green
  beadGlow: 1.2,
  sporeColour: '#d9cf8a', // a spore where the light falls on it; the pinch of dust in her palm
  sporeGlow: 0.9,
  // The dust and spores (feverDust.ts).
  sporeDark: '#4a4426', // a spore's shadowed side
  dustColour: '#7a7142', // soft wisps of dust, lit
  murkShade: '#1d1c0b', // and their shadow
  flyColour: '#0b0a08',
  glint: 0.7, // how a spore flashes as it turns
  sporeNight: 0.5, // its own faint light by night
  nightColour: '#62ffb0', // what glows by night: spores, threads of fungus, gills
  dustRate: 760, // grains a second off her palm
  dustSpread: 0.26, // m
  // The spirit (feverSpirit.ts).
  spiritSize: 2.7, // m; its head is about 1.3 of this
  spiritHigh: 4.6, // m over the ground, the middle of its head
  spiritBack: 2.1, // m behind the middle of the circle, as the player sees it
  spiritPale: '#d8cf9f',
  spiritColour: '#6a6a48',
  spiritShade: '#080a06',
  emberColour: '#ffb03a', // its eyes, and down its throat
  ember: 2.2,
  throat: 0.05,
  spiritLight: 5, // by night
  breathRate: 520, // grains a second out of its mouth
  // The low murk (mistBank.ts).
  shadeColour: '#17180c',
  mistColour: '#6f6c3e',
  rayColour: '#a59a55',
  ray: 0.35,
  bank: 0.95, // how thick
  murkSpores: 110, // turning in it, a second
  // The ground (feverGround.ts).
  deadColour: '#544a38',
  deadDark: '#1c1811',
  threadColour: '#a89f86',
  threadNight: 0.16,
  shroom: 0.54, // m, the largest
  capColour: '#b9ad92',
  capMiddle: '#6f5232',
  capSpot: '#8f7452',
  gillColour: '#7a6550',
  stemColour: '#b5ad98',
  shroomNight: 0.5,
  groundLight: 2.2, // by night
  // The sick (Step 178: to be told from the healthy at once).
  bodyColour: '#8f9a6c', // what their colour drains to
  body: 0.66, // how much of it their clothes take (0..1), and their skin
  flesh: 0.8,
  bodyGain: 0.8, // how bright that is, against their own brightness
  bodyLift: 0.03,
  fleshGain: 1.5, // and their skin: ashen
  fleshLift: 0.07,
  veinColour: '#120d16',
  veins: 0.92,
  rimColour: '#a3a85a', // the unwell light at their edges
  bodyRim: 0.34,
  bodyGlow: 0.01,
  hazeRate: 5, // wisps a second off each one's head and shoulders
  hazeSize: 0.42, // m
  hazeLife: 1.5, // s
  hazeMost: 200, // wisps a second for all the sick together
  flies: 2, // round each of them
  coughSize: 0.22, // m, a puff of it
  coughSpores: 14,
  passSpores: 90, // from one of the sick to the next
  lastSpores: 46, // with the breath in which it leaves them
};

/** Sea's Hunger: src/render/hungerWorld.ts (its times: hungerRun.ts; ground and sea: hungerGround.ts), the cast's bead in caller.ts. */
export const HUNGER_LOOK: LookValues = {
  // Colours.
  beadColour: '#3aa8e0', // her bead: sea blue
  glowColour: '#1fb4e8', // the light in the deep: cracks, the shape under the turf
  waterColour: '#3f9c98', // the waves where light comes through them
  deepColour: '#0c3440', // and where they are thick
  foamColour: '#e6efee',
  eyeColour: '#d8d66a', // its iris
  // The cast.
  beadGlow: 1.6,
  // The light.
  crackGlow: 2.4,
  nightGlow: 0.45, // of it by night: against the dark it would burn out
  waterGlow: 0.5, // in the waves by night
  dropGlow: 0.07,
  eyeGlow: 1.5,
  light: 5, // on the land round it by night
  // The water.
  spin: 1.5, // how fast the whirlpool turns
  crestSpray: 420, // drops a second torn off the jaws
  burstDrops: 1500, // thrown up where they meet
};

export const SPELL_DRAFTS: Record<number, LookValues> = {};

/** Spell id -> its look table (Spirit Bolt, Sky Spear, Ember Rain; the rest join one at a time). */
/** Stinging Swarm (step 61, to Elliott's rules): she whirls the staff overhead (a knot of insects gathers round the
 *  bead), then thrusts it: a dark, writhing ribbon of insects streams to the target and bursts into a restless swarm
 *  that flies about after crowds of her enemies; those it panics run with a little knot of insects round their heads
 *  (drawn by src/render/swarmFx.ts). */
export const SWARM_LOOK: LookValues = {
  // Colours.
  amberColour: '#c06a08', // a hornet's bright bands
  darkColour: '#17100a', // its dark ones, chest and legs
  faceColour: '#a8641c',
  eyeColour: '#2a0d08',
  wingColour: '#8d7a58',
  glowColour: '#ff8408', // the light in their stings, their flash, the comb
  honeyColour: '#8a4306', // the light standing in the cells
  dustColour: '#a08a68',
  beadColour: '#c9a640', // her bead while she stirs them up: dull amber
  // The hornets.
  hornets: 4200, // in one swarm, from the comb to the end
  size: 0.17, // m
  least: 0.0036, // m per metre of distance, the smallest one is drawn
  closeM: 48, // m, nearer than this they are drawn in full
  dart: 0.22, // m, how far each darts about
  sting: 1.5, // the light in their stings
  flash: 0.42, // the gold flash as a stream turns
  day: 0.6, // all of their own light by day
  night: 0.5, // and by night
  // The river.
  streamArc: 3.2, // m, how high it rises on the way
  writhe: 1.5, // m, how far it folds from side to side
  // The swarm.
  follow: 8, // how quickly the drawn swarm catches up with the rules' one (per second)
  shade: 0.42, // its shadow
  nightGround: 0.1, // the light of its embers on the ground
  lamp: 1.6, // and on everything near
  shiver: 1.7, // waves of its wind through the grass, per second
  shiverPush: 0.35, // how far they bend it
  comb: 0.72, // the comb's light
  // Those it chases.
  knotHornets: 26,
  spark: 2.4, // a sting's spark
};

/** Mist Veil (step 159): src/render/veilFx.ts (the gathering, the tongue of mist, the bank, each one's shroud), the cast
 *  in caller.ts, how far the veiled fade in kin.ts. */
export const VEIL_LOOK: LookValues = {
  // Colours.
  beadColour: '#dcecf2', // her bead: pale silver
  mistColour: '#e9f0f2', // the mist where the sky lights it
  shadeColour: '#48647c', // its cooler underside
  rayColour: '#fff1d2', // the sun's rays falling into it
  signColour: '#cfe8ff', // the signs that drift in it
  eyeColour: '#bfeaff', // the wolves' eyes
  dewColour: '#dff2ff',
  threadColour: '#d8edff', // the threads that wind up her arm
  dayLight: 0.72, // how bright it is by day
  night: 0.12, // and in full night
  groundFade: 0.45, // m above the ground over which it thins to nothing
  // The cast.
  beadGlow: 1.1,
  gather: 34, // wisps a second winding up to her palm
  threads: 9, // threads of mist up her arm
  thread: 0.8, // how bright they are
  // The wolves.
  wolves: 7,
  wolfSize: 1.3, // times a wolf's own size
  wolf: 1, // how thick they are
  eye: 2.6, // how their eyes shine
  dew: 0.62, // how the dew behind them shines
  shed: 26, // wisps a second off each
  // The bank where they run round.
  bank: 0.5, // how thick, for each metre looked through
  ray: 0.8, // how strong the rays in it are
  sign: 0.5, // how bright the signs are
  burst: 60, // wisps as it rolls out
  hang: 16, // wisps a second while it hangs
  // The veiled.
  ghostColour: '#5f86a3', // what the player's own wash out to
  ghost: 0.9, // how far, over the whole body
  ghostRim: 0.1, // and further at its edges
  clear: 0.6, // how far the player's own are seen through
  ghostGlow: 0.85, // the silver light along their edges and in the mist that turns inside them
  shroud: 0.26, // how thick the mist round each is
  shroudSize: 0.8, // m
  trail: 9, // wisps a second streaming off a runner
  step: 0.9, // how the dew in their footprints shines
  tear: 26, // wisps as a blow tears it
  lift: 8, // wisps as it runs out
};

/** Trance Song: src/render/tranceFx.ts (the moths, the great moth, the pattern in the grass, the masks), the cast in caller.ts. */
export const TRANCE_LOOK: LookValues = {
  // Colours.
  beadColour: '#b98cff', // her bead: violet
  glowColour: '#a060ff', // the light of it all
  silverColour: '#d8ccff', // moonlight: wing edges, bands, threads
  roseColour: '#ff1468', // the fire in the eyes on the wings,
  goldColour: '#ff9c24', // and the arms that turn in it
  rootColour: '#6a5a94', // the wings: by the body,
  velvetColour: '#170a38', // the dark middle and the hem,
  duskColour: '#46209a', // outward,
  wineColour: '#5c1650', // and the bands between
  darkColour: '#07030f', // pupils
  furColour: '#a898cc', // its body
  // The cast.
  beadGlow: 1.6,
  moths: 190, // notes of a song
  small: 0.24, // m, half across
  // The great moth.
  great: 6.2, // m, half across
  high: 5.2, behind: 2.6, // m, over them and beyond them
  tip: 0.62, // rad, turned to the player
  sheer: 0.93, // how solid its velvet is
  eyeGlow: 0.8, eyeDay: 0.75, // the eyes' light, by night and by day
  dust: 520, // motes a second on a beat
  greatLight: 34,
  // On the ground.
  across: 6.4, // m, half across the pattern (a song 6 m wide)
  print: 0.95,
  ring: 0.8,
  // The taken.
  mask: 0.36, // m, half across the moth over their eyes
  maskOut: 0.12, // m, before the middle of the head
  shut: -0.45, // rad, how far its wings close round the head
  maskLight: 7,
  thread: 2.2, // m, the thread toward her
  handDust: 16, footDust: 9, // motes a second
};

/** Night Drake (step 170): src/render/drakeFx.ts (the dragon, its flight, its fire, the bite), the cast in caller.ts. */
export const DRAKE_LOOK: LookValues = {
  // Colours.
  beadColour: '#8fb4ff', // her bead: cold moonlight
  darkColour: '#040409', // the dark air it comes out of
  nightBlue: '#10204a', // the deep behind the tear
  nightViolet: '#2c1440',
  hideColour: '#07060a', // its hide: black, scale over scale
  hideHigh: '#241c26', // and the edges of its scales
  skinColour: '#1c0c0d', // the skin of its wings
  skinLight: '#6e1605', // the light that comes through them
  scarColour: '#4a3a34',
  boneColour: '#6b5a40', // its mask, horns, claws, plates
  fleshColour: '#5a1210',
  lightColour: '#7fa6ff', // the cold light in the dark air
  emberColour: '#f03800', // the fire inside it: eyes, throat, between the scales of its chest
  fireCore: '#e8a000', // its breath, from the mouth outward (no brighter: the picture turns it salmon)
  fireColour: '#ac4a00',
  fireDeep: '#300500',
  beadGlow: 1.7,
  // The dragon.
  size: 1, // 1: about 15 m across the wings, 12 m long
  height: 9, // m above the ground when it roams
  heat: 0.3, // the glow between its scales at rest (it brightens before it breathes)
  eyeGlow: 0.8,
  paint: 0.75, // how strong its tribe's colour is on mask and wings
  light: 0.5, // what it throws on the ground
  through: 0.55, // how much light its wings let through
  furnace: 1.5, // the fire seen in its chest
  fire: 1.15, // how bright its breath is
  gust: 0.9, // how its wings beat the grass down
  dread: 0.45, // how dim the day is under it
  fireLight: 60,
  trail: 0.55, // seconds the dark hangs behind its wingtips
  sky: 25, // m across the torn night it comes out of
  stars: 1.6,
  stone: 1, // the black stone of her staff
  lip: 0.9, // the light along the tear
  drain: 0.78, // how much of the day is drained away round her as she calls
};

/** The Starwyrm (step 300), not a spell but the match for Night Drake: src/render/wyrmFx.ts, wyrmModel.ts. */
export const WYRM_LOOK: LookValues = {
  // Colours.
  hideColour: '#03040b', // its scales: the night sky, one over another
  hideHigh: '#0f1830', // and their edges
  deepBlue: '#123a86', // the clouds of light far inside it
  deepViolet: '#4a1f8c',
  deepTeal: '#0d6f7c',
  skinColour: '#070d22', // the skin of its wings
  skinLight: '#1f6fa8', // the day that comes through them
  boneColour: '#75705f', // its mask and teeth: pale old stone
  hornColour: '#2b3350', // antlers, rays and spines: dark star-iron, lighter at their tips
  fleshColour: '#16254e',
  starColour: '#5fb2ff', // the light in it
  starCore: '#c4e4ff', // where it is hottest
  starDeep: '#1236b8', // and where it cools
  // The serpent.
  height: 15, // m above the ground when it hunts
  climb: 9, // m higher before it falls on them
  head: 1.35, // its head's size
  stars: 1.3, // the stars inside it
  clouds: 0.6, // and the clouds of light
  seams: 0.3, // the light between its scales
  rim: 0.07,
  eyeGlow: 1.5,
  brow: 1.9, // the star in its brow
  paint: 0.7, // its tribe's colour on the mask and wings
  through: 0.45,
  fire: 1, // its breath, and the fire about it as it falls
  strand: 0.6, // the light of its mane
  light: 14,
  fireLight: 70,
  dread: 0.35, // how dim the day is under it
};

/** War Fever (step 164): src/render/warFx.ts (the beats, the cry, the fire up each one, the arcs), the glow of the
 *  fevered in people.ts, the cast in caller.ts. */
export const WAR_LOOK: LookValues = {
  // Colours. (Deep and full: the game's picture turns bright orange to salmon.)
  beadColour: '#ff5a2a', // her bead: hot coal
  coreColour: '#ffb84a',
  glowColour: '#f55a00',
  deepColour: '#9a1800',
  bodyColour: '#d02000', // the glow at the edges of the fevered
  paintColour: '#e83400', // their war paint while it burns
  ashColour: '#0d0907', // under it, and when it has cooled
  charColour: '#1a0d08', // the mask's crust
  boneColour: '#3a1c0c', // its horns and teeth
  flameColour: '#8c2c00', // the tongues of flame
  flameCore: '#c88000',
  emberLow: '#3a0500', // coals, from cold to hot
  emberMid: '#a83000',
  emberTop: '#dc7c00',
  beadGlow: 1.8,
  // The ground.
  drum: 1, // the light of the drum
  drumLight: 0.9, // it lies there after this long: how bright still
  // The mask.
  maskSize: 6.4, // m (a head; the horns stand above it)
  maskHigh: 6.1, // m, its middle over the ground
  // The fevered.
  body: 0.004, // glow over the whole of them
  bodyRim: 0.09, // and more at their edges
  paint: 0.85, // their paint
  eyes: 2.2,
  weapon: 1.1,
  burns: 5, // tongues of flame a second off each
  bladeBurns: 11, // and off each weapon
  sparks: 4, // a second, off each
  breath: 0.75, // breaths of smoke a second
  printLife: 3.2, // s
  stride: 0.75, // m
  lamp: 1.3, // their light on the ground by night
};

/** Shadow Host (steps 165, 245): src/render/hostFx.ts (what happens), hostGround.ts, hostShapes.ts, eclipse.ts, the
 *  shadows' own look in people.ts, the cast in caller.ts. When: hostRun.ts. */
export const HOST_LOOK: LookValues = {
  // Colours.
  beadColour: '#7f8cc4', // her bead: a cold dusk
  darkColour: '#06060c', // the dark
  lightColour: '#93a8ff', // the cold light in it
  smokeColour: '#14141f', // its smoke where it thins
  shadeColour: '#050509', // what their own side sees them as
  rimColour: '#5f78cf', // the cold light at their edges
  coreColour: '#eef4ff', // the white fire round the black moon, and their eyes
  beadGlow: 1.2,
  pool: 5.2, // how far out it reaches (m)
  brim: 0.75, // the cold fire round it
  // The black moon: how big (m), how high over the place and how far behind it as the player looks, its fire, the dusk under it.
  moon: 4.4,
  high: 5.5,
  behind: 5,
  corona: 1.05,
  dusk: 0.86,
  duskReach: 30, // m
  nightGlow: 0.5, // how bright its own light is by night
  // The shadows.
  shade: 0.998, // how far their colours sink into the dark
  shadeRim: 0.55, // the cold light at their edges
  within: 0.0035, // the cold smoke moving inside them
  eyes: 4, // their eyes
  trail: 7, // smoke a second off a runner
};

/** Spirit Step (step 166): src/render/stepFx.ts (the rings, the threads, the streaks), the light in their bodies in
 *  people.ts, the cast in caller.ts. */
export const STEP_LOOK: LookValues = {
  // Colours.
  beadColour: '#7ff0e4', // her bead
  lightColour: '#3fe0d2', // the light
  coreColour: '#e9fff8', // its middle
  deepColour: '#0f7f8f', // its edges
  beadGlow: 1.3,
  core: 1.6,
  glow: 1.1,
  // Their bodies while they are light.
  body: 0.008,
  bodyRim: 0.16,
  bodyStars: 1.4,
  // The water (stepPool.ts): the dark of it, clouds of light and their bright folds, stars, lanterns, the far light, its edge.
  deepColour2: '#01030a',
  cloudColour: '#0a2340',
  foldColour: '#3f8fb8',
  violetColour: '#1c1247',
  starColour: '#e6f2ff',
  coldColour: '#8fc4ff',
  warmColour: '#ffd9a8',
  lanternColour: '#ffc88a',
  mouthColour: '#7fd8ea',
  edgeColour: '#a9e6ff',
  skyColour: '#a9c4dc',
  glowColour: '#5fb0d8',
  fold: 0.42,
  mouth: 0.6,
  edge: 0.62,
  day: 1.25,
  night: 0.75,
  // The people in it, the crowns and drops they throw, and what runs off them (drops a second each).
  shade: 0.75,
  shadeRim: 1.2,
  shadeBody: 0.16,
  crown: 1,
  dropsIn: 26,
  dropsOut: 34,
  runs: 46,
  prints: 0.7,
  poolLight: 5,
};

/** Last Gathering (step 167): src/render/gatherFx.ts (the call, the stones, the curtain), stepFx.ts (everyone torn away),
 *  the cast in caller.ts. */
export const GATHER_LOOK: LookValues = {
  // Colours.
  beadColour: '#ffb45e', // her bead
  lightColour: '#b83c00', // the light
  coreColour: '#f09a1c', // its middle
  deepColour: '#5a0c00', // its edges
  bodyColour: '#a83200', // the light in those torn away to it
  wearColour: '#c01000', // the curtain once it wears them down
  beadGlow: 1.8,
  core: 1.1,
  glow: 0.6,
  curtain: 1.15,
  stoneGlow: 3.4,
  stoneSize: 1.32, // times a man-high stone and a half
  floorGlow: 1.5, // the signs burnt into the ground
  beam: 0.42, // the light that falls out of the eye
  embers: 40, // a second, off the curtain
  callShake: 0.05, // m
  slamShake: 0.42,
  stoneShake: 0.12,
  gloom: 0.5, // how far the day darkens
};

export const SPELL_LOOKS: Record<number, LookValues> = { [SPELL_BOLT]: BOLT_LOOK, [SPELL_SPEAR]: SPEAR_LOOK, [SPELL_EMBERS]: EMBER_LOOK, [SPELL_CALL]: CALL_LOOK, [SPELL_WIND]: WIND_LOOK, [SPELL_WARD]: WARD_LOOK, [SPELL_MOUNTAIN]: MOUNTAIN_LOOK, [SPELL_QUAKE]: QUAKE_LOOK, [SPELL_LEVEL]: LEVEL_LOOK, [SPELL_BRIDGE]: RISE_LOOK, [SPELL_SICK]: FEVER_LOOK, [SPELL_HUNGER]: HUNGER_LOOK, [SPELL_SWARM]: SWARM_LOOK, [SPELL_VEIL]: VEIL_LOOK, [SPELL_TRANCE]: TRANCE_LOOK, [SPELL_DRAKE]: DRAKE_LOOK, [SPELL_FEVER]: WAR_LOOK, [SPELL_HOST]: HOST_LOOK, [SPELL_STEP]: STEP_LOOK, [SPELL_GATHER]: GATHER_LOOK };

const colours = new Map<string, THREE.Color>();
/** A colour value as a (cached) THREE.Color. */
export const lookColour = (v: number | string): THREE.Color => {
  const k = String(v);
  let c = colours.get(k);
  if (!c) {
    c = new THREE.Color(k);
    colours.set(k, c);
  }
  return c;
};
export const lookNum = (t: LookValues, k: string): number => Number(t[k]);
