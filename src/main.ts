import { named, OUR_NAMES } from './ui/names';
import { GroveView } from './render/groveView';
import { HerdView } from './render/herdView';
import { ShoalView } from './render/shoals';
import { sourceFrame, type SourceFrame } from './render/sourceFrame';
import { NomadCamps } from './render/nomads';
import { showCasters, warmPipelines } from './render/warmup';
import { EmptyMeshes } from './render/emptyMeshes';
import './ui/style.css';
import './ui/look.css';
import { World, TICK_MS, DEFAULT_SEED, type Command } from './sim';
import { ASHLANDS, EMBERLEAF, CLASSIC, GREENWOOD, MIREFEN, parsePlanetCode, SALTSHORE, STONECROWN } from './sim/planetSettings';
import { isElder, ASHFIG, BOGCYPRESS, CHARRED, CINDERPINE, COPPERBEECH, CRAGBERRY, DROWNED, DRUMLEAF, EMBERWOOD, GOLDENOAK, KNOTWOOD, SALTPALM, SIGHWOOD, WEEPWILLOW, WINDPINE } from './sim/trees';
import { createRenderer, probeChip } from './render/gpu';
import { PRESETS, PRESET_NAMES, SlowCheck, pixelRatioFor, presetOf, startPreset, stepDown, type Graphics, type Preset } from './ui/graphics';
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { aimLight, buildScene } from './render/scene';
import { Atmosphere, mistU } from './render/atmosphereGpu';
import { Sea, bakeHeightCube, lakeField, rebakeHeightCube } from './render/sea';
import { spellSight } from './render/spellSight';
import { SpellView } from './render/spellView';
import { SpellGhost } from './render/spellGhost';
import { SeeThrough } from './render/seeThrough';
import { TribeRings } from './render/tribeRings';
import { MatchRecorder, MatchReplay } from './sim/record';
import { controlsOpen, openControls } from './ui/controlsPage';
import { dropMatch, loadMatch, saveMatch } from './ui/saveSlot';
import { SpellInput } from './input/spells';
import { spellSpots } from './render/spellSpots';
import { isGreat, LAND, SPELL_NAMES, SPELLS } from './sim/spells';
import { SpellTestRange } from './ui/spellTest';
import { SpellShop } from './ui/spellShop';
import { Arena } from './ui/arena';
import { Duel } from './ui/duel';
import { WeatherTest } from './ui/weatherTest';
import { ASH_DUST, DRY_TINT, DUST, GREY_TINT, setFronts, setSoot, setWallLight, SOOT_TINT, WHITE_TINT, uDust, uSquall, uGreySky, uGreyTint, uHere, uHighCloud, uMood, uOvercast, WALL_TINT } from './render/weather';
import { setSandWall, wallOf } from './render/sandWall';
import { northOf, setAurora } from './render/aurora';
import { setCurtain } from './render/rainCurtain';
import { setGhostFog } from './render/ghostFog';
import { setLeafGale } from './render/leafGale';
import { HailView } from './render/hailFx';
import { uHailLies } from './render/weatherKinds';
import { PourView } from './render/pourOff';
import { StormView } from './render/stormFx';
import { depthIn, coverAt, dryAt, fallAt, frontAt, galeAt, ghostAt, hailAt, pourAt, squallAt, skyState, sootAt, stormAt as thunderAt, wallAt, wetAt, whiteAt, type FrontNow, type SkyState } from './render/weatherLook';
import { cloudFade, cloudU, setWheel } from './render/clouds';
import { ghosts, gradeSun } from './render/mistLight';
import { shadeNow } from './render/hostRun';
import { duskOver } from './render/eclipse';
import { RainView } from './render/rainFx';
import { LeafView, PeakCloudView, PuffView, SandView, SnowView, SparkView } from './render/airFx';
import { shareOf, weightsAt, type Share } from './render/weatherKinds';
import { LEVEL_WRATH } from './sim/matchOptions';
import { WEATHER_CALM, WEATHER_OFF } from './sim/weather';
import { TideWater } from './render/tideWater';
import { BlessView } from './render/blessView';
import { GreatBanner } from './ui/greatBanner';
import { atHome, type Glow, hintFacts, type HintFacts, HintGuide, openLand, type Stand } from './ui/hints';
import { HintView } from './ui/hintView';
import { scaleShadowBias, setupSunShadows, useAtmosphere } from './render/lighting';
import { FireLights, FireShadow, type FireSource } from './render/fireLight';
import { TorchPostView } from './render/torchPosts';
import { CombatFx } from './render/combatFx';
import { RazeFx } from './render/razeFx';
import { BirthFx, newBirths } from './render/birthFx';
import { DizzyFx } from './render/dizzyFx';
import { TerritoryBorder } from './render/territoryBorder';
import { CombatOverlay } from './ui/combatOverlay';
import { MapMarkers, MARK_CAMP, MARK_FOOD, MARK_GOODS, MARK_SKY, MARK_SPRING, TRIBE_MARK } from './ui/mapMarkers';
import { campsSeen, HerdMemory } from './ui/herdMemory';
import { findText, ScoutFinds, type Foe, type Thing } from './ui/scoutFinds';
import { HoverShape, logsTarget, treeTarget, type HoverTarget } from './render/hoverShape';
import { AlertFeed } from './ui/alerts';
import { sound } from './ui/sound';
import { Happenings, strokeOf } from './render/happenings';
import { Hearing } from './render/hearing';
import { Farewell } from './ui/farewell';
import { Passings } from './render/passing';
import { type EffectName, EFFECTS, ORDER_SOUNDS, orderSound, type OrderSound, reach } from './ui/effects';
import { NamedWork } from './render/namedWork';
import { Answers, NAMES_HERE, orderSaid, type Said, type Speaker } from './ui/voices';
import { CampfireFx, type CampfireSpot } from './render/campfireFx';
import { hideInFog, offDepth } from './render/fogTint';
import { fogU, heatU, jungleMistU, outlineU, PostChain, rainMistU, gradeAt, gradeU, shimmerU, type Effects } from './render/post';
import { GATHER_LOOK, MOUNTAIN_LOOK, lookNum } from './render/spellLooks';
import { CLOCK, DAY_S, RATE_DAY, RATE_EVENING } from './sim/dayClock';
import { dayPart, frameMoon, frameSun, localHour, matchHour, matchSkyFrame, moonDirection, poleAxis, starAngle, sunDirection, wrapHour, type SkyFrame, type V3 } from './render/timeOfDay';
import { GameCamera, type ViewSpec } from './render/camera';
import { settings, saveSettings } from './ui/settings';
import { KinView, loadKin } from './render/kin';
import { shapesReady } from './render/shapesAhead';
import { loadPeople, nomadFur, PeopleView, staffTextures } from './render/people';
import { preload, tribeFiles } from './render/preload';
import { SpiritStaffs } from './render/staff';
import { CallerView, loadCaller } from './render/caller';
import { kinLook } from './render/kinLook';
import { UnitPanel, type UnitViewState } from './ui/unitPanel';
import { SPHERE_UNITS, cubePos, pointIndex } from './sim/cube';
import { Minimap, type MapDot } from './ui/minimap';
import { LastSeen } from './render/lastSeen';
import { FogMap } from './render/fogMap';
import { nearestSide, Rival } from './ai/rival';
import { characterOf } from './ai/nature';
import { FoodSigns, type FoodSource } from './render/foodSigns';
import { wearTribe } from './ui/banners';
import { applyFit } from './ui/fit';
import { dayText, MapPanel } from './ui/mapPanel';
import { homesLost, homesState, personMark } from './ui/markInfo';
import { hasHeart, nearestFree, openRegions } from './ui/settling';
import { RegionGlow } from './render/regionGlow';
import { HomeCall } from './ui/homeCall';
import { TradeWatch } from './ui/tradeWatch';
import { ICON_NO_FOOD } from './ui/icons';
import { DisguiseUi } from './ui/disguise';
import { StockSigns, WorldMarks, type MarkWant, type StockSign } from './ui/marks';
import { loading } from './ui/loading';
import { clockOf, MatchScreens } from './ui/matchScreens';
import { OnlineMatch } from './ui/onlineMatch';
import { lobbyUrl } from './ui/lobby';
import { OnlineGame } from './net/onlineGame';
import { online } from './net/session';
import { levelOf, newLuck, POP_LIMITS, readSetup, rivalsOf, rivalStart, startOf, START_SIZES } from './ui/matchSetup';
import { TRIBE_DYES, TRIBE_NAMES } from './render/buildings';
import { setVillages, villageCount, villageDir } from './render/villages';
import { PLANET_RADIUS, setCanopyHeight, setGroundHeight } from './render/planet';
import { GroundPhoto } from './render/groundPhoto';
import { plateAt } from './render/quakeGround';
import { swellAt } from './render/swell';
import { CUTOUT_LAYER, TreeView, uWind, WIND } from './render/trees';
import { FellView } from './render/felling';
import { OrderMarkers } from './render/orderMarkers';
import { OrderInput, PLAYER_VILLAGE, onBody, setPlayerVillage, type OrderMode } from './input/orders';
import { BuildInput, kinDoing, siteName } from './input/buildMode';
import { SettingsMenu, switchHints } from './ui/settingsMenu';
import { GraphicsMenu, graphicsNote } from './ui/graphicsMenu';
import { NEAR_MAX, SPIRIT_SCALE } from './render/people';
import { MAX_CLOSE, KIN_LOD_DIST } from './render/kin';
import { MID_END } from './render/trees';
import { DummyView } from './render/dummies';
import { T_FALLEN, T_FULL } from './sim/wood';
import { CAMPFIRE, DOCK, BALLOON_HUT, DESTROYED, STOREHOUSE } from './sim/buildings';
import { isLookout, isStore, HUT, LODGE_SHIELD, LODGE_EMBER, LODGE_TRUTH, LODGE_SHADE, PROGRESS_FULL, TOWER, isKinBuilt, isKinMade, isLodge } from './sim/buildings';
import { Groundcover, loadPlantTextures, setBareAt, setDesertAt, setJungleAt, setSavannaAt, setTundraAt, setMireAt, setAshAt, setEmberAt, setStoneAt, setSaltAt, setHillLakeShift } from './render/groundcover';
import { RockView } from './render/rocks';
import { WatcherHeadView } from './render/watcherHeads';
import { SpiritSpringsView } from './render/spiritSprings';
import { SPRING_ID } from './sim/springs';
import { HallView } from './render/hallView';
import { onScreen, shakeGate } from './render/shakeGate';
import { skyNote } from './ui/skyText';
import { SkyStoneView } from './render/skyStoneView';
import { BeastBonesView } from './render/beastBones';
import { SkyArchView } from './render/skyArch';
import { OldGiantView } from './render/oldGiant';
import { BlowholeView } from './render/blowholes';
import { NeedleStacksView } from './render/needleStacks';
import { LakeWaterView } from './render/lakeWater';
import { WaterfallView } from './render/waterfalls';
import { ReedBedView } from './render/reedBeds';
import { SpringView } from './render/springs';
import { HotSpringsView } from './render/hotSprings';
import { DesertLandmarksView } from './render/desertLandmarks';
import { JungleLandmarksView } from './render/jungleLandmarks';
import { PlainsLandmarksView } from './render/plainsLandmarks';
import { AshVentsView } from './render/ashVents';
import { AshLandmarksView } from './render/ashLandmarks';
import { LeafFallView } from './render/leafFall';
import { EmberLandmarksView } from './render/emberLandmarks';
import { StoneLandmarksView } from './render/stoneLandmarks';
import { ShoreLandmarksView } from './render/shoreLandmarks';
import { MireLandmarksView } from './render/mireLandmarks';
import { KIND_BOGOAK, KIND_CARVED, KIND_OBSIDIAN, KIND_STACK, KIND_TUBE } from './sim/boulders';
import { WildlifeView } from './render/wildlife';
import type { Species } from './render/wildlifeBrain';
import { InlandWaterMap, setInlandWater } from './render/lakeGround';
import { spellGlyph } from './ui/spellBar';
import { SPELLS as HEAD_SPELLS } from './sim/spells';
import { HeightField, R, cubeToDir, dirToFace } from './render/terrainMath';
import { MAT, forestMask, materialWeights, numOps, villageMask, buildingSites, earthMask, SITE_STRIDE } from './render/groundRules';
import { GRID_N } from './sim/planetConstants';
import { TerrainView } from './render/terrain';
import { loadTerrainTextures, setHalfTextures } from './render/terrainTextures';
import { fenMistU, setTerrainKinds, TerrainKindMap } from './render/terrainKinds';
import { budget } from './ui/budget';
import { PerfStats } from './ui/perfStats';
import { Overlay } from './ui/overlay';
import { showGpuBadge } from './ui/gpuBadge';
import { showVersion } from './ui/version';
import { BuildingView, SHADOW_LAYER, CANOE_T, BALLOON_T, type HutTarget } from './render/buildings';
import { VesselView } from './render/vesselView';
import { VesselRings } from './render/vesselRings';
/** Step 16a: vessels drawn for the preview only (their rules come later). */
const vesselPreview: HutTarget[] = [];
import { BUILD, EASE, START } from './sim/economy';
import { SecretCards } from './ui/secrets';
import { ALIVE, DEAD, DOWN, inFight, ROLE_WANDERER, CALLER, DO_BUILD, DO_CHOP, DO_DANCE, DO_FIGHT, DO_FLEE, DO_LEVEL, DO_PRAY, ROLE_SHADE, ORDER_TRAIN, DUMMY_KIN, DUMMY_STRAW, unitsFromCm, onSphere, type Unit } from './sim/units';
import { TrailGround } from './render/trails';
import { FoodWorkers, TradeBoats } from './render/foodWork';
import { RouteMarkView } from './render/routeMarks';
import { WILD_NORMAL } from './sim/wild';
import type { Building } from './sim/buildings';
import type { Grove } from './sim/food';
import { PlacementGhost, findHutSpot, hutFrame, hutNear, hutSites, hutSpots, hutTargets, setHutClock, spawnHuts, toNextStage } from './render/hutGame';
import { BuildingPanel, type HutViewState } from './ui/buildingPanel';
import { STAGE_STARTS } from './sim/buildings';

/** Frames drawn behind the loading screen before it goes. */
const LOADED_FRAMES = 4;
const MAX_TICKS_PER_FRAME = 5; // avoid a spiral of death after a long stall

async function boot(): Promise<void> {
  const params = new URLSearchParams(location.search);
  // Step 6b: ?view=building is the Hut viewer (one Hut, sliders); step 7b: ?view=unit is the unit viewer (one Kin).
  // Viewers have no crowd unless asked for.
  const viewMode = params.get('view') === 'building';
  const unitView = params.get('view') === 'unit';
  // The animation viewer stands its person in a lived-in village (Huts, Kin about) unless ?scene=empty.
  const viewerScene = unitView && params.get('scene') !== 'empty' ? 'village' : 'empty';
  // Step 7b: ?standins=N spawns N Kin wandering round village 0 (they replace step 0's capsules).
  const standInCount = Math.max(0, Math.min(4000, Number(params.get('standins') ?? (viewMode ? 0 : unitView ? (viewerScene === 'village' ? 30 : 0) : 400)) | 0));
  // Step 40 (four tribes): ?tribe=0..3 is the village (and tribe) you play: 0 Bison, 1 Lion, 2 Serpent, 3 Owl.
  const tribeParam = Number(params.get('tribe') ?? 0) | 0;
  if (tribeParam >= 1 && tribeParam <= 3) setPlayerVillage(tribeParam);
  const app = document.getElementById('app') as HTMLElement;
  // Step 160: an online match: the title made the connection and has the match's start (src/ui/lobby.ts); its settings
  // are in the address like any match's. From here on ticks run as their turns arrive (src/net/lockstep.ts).
  const netMatch = params.get('online') && online.session?.net ? new OnlineMatch(online.session) : null;
  if (params.get('online') && !netMatch) { location.replace(lobbyUrl(location.href, params.get('online'))); return; }
  const net = netMatch?.net ?? null;
  let netGame: OnlineGame | null = null;

  // Step 18: graphics settings. ?gfx=low|medium|high|ultra sets them for this visit only. The speed and screenshot
  // tools (a driven browser) keep Ultra, as before. A first start picks from the graphics chip; until the player picks
  // settings themselves, a slow start steps them down (SlowCheck below).
  const gfxParam = params.get('gfx');
  const tooling = (navigator as Navigator & { webdriver?: boolean }).webdriver === true;
  let gfx: Graphics;
  let gfxNote = '';
  if (params.has('studio')) gfx = { ...PRESETS.medium, renderScale: 1, antialias: gfxParam === 'fine', ambientShadows: gfxParam === 'fine', shadows: 'high' };
  else if (gfxParam && gfxParam in PRESETS) gfx = { ...PRESETS[gfxParam as Preset] };
  else if (tooling) gfx = { ...PRESETS.ultra };
  else if (settings.graphics) gfx = { ...PRESETS.ultra, ...settings.graphics };
  else {
    const first = startPreset(await probeChip());
    gfx = { ...PRESETS[first] };
    settings.graphics = { ...gfx };
    saveSettings();
    if (first !== 'ultra') gfxNote = `Graphics set to ${PRESET_NAMES[first]} for this computer's graphics chip. Change it in Settings (Esc).`;
  }
  const gfxAuto = !(gfxParam && gfxParam in PRESETS) && !tooling && !settings.graphicsChosen;
  // Step 77: Lowest downloads the texture arrays from half size down (about a quarter of the bytes; at the next start after
  // picking it).
  setHalfTextures(!!gfx.simple);
  const { renderer, gpuInfo } = await createRenderer(app, { antialias: gfx.antialias, pixelRatio: pixelRatioFor(gfx.renderScale, window.devicePixelRatio) });
  ghosts.smooth = gfx.antialias;
  console.info('[gpu]', gpuInfo);
  showGpuBadge(gpuInfo);
  showVersion();

  // Deterministic game rules on a fixed 10 Hz clock. The world generates the planet's height grid from the seed.
  const seedParam = params.get('seed');
  // Terrain types update (P1): ?land= holds the Planet panel's settings (a planet code; Classic when left out).
  const planetSettings = parsePlanetCode(params.get('land') ?? '')?.settings ?? CLASSIC;
  await loading.stage('world');
  const world = new World(seedParam === null ? DEFAULT_SEED : Number(seedParam) | 0, planetSettings);
  // Step 102: the match is written down from the first command, for Save and Continue.
  const recorder = new MatchRecorder(world);
  // Step 14c: the fog of war (matches only, not the test ranges; ?fog=0 turns it off).
  const fogOn = !viewMode && !unitView && params.get('start') !== 'showcase' && params.get('fog') !== '0' && !['spelltest', 'spellshop', 'arena', 'weathertest'].some((k) => params.get(k) === '1');
  // Step 219: under the fog the world is drawn as the player's tribe last saw it: `shown` is that world (without fog the
  // rules' own). For drawing, the maps and the mouse; orders and rules always use `world`.
  const lastSeen = fogOn ? new LastSeen(world, PLAYER_VILLAGE % 4) : null;
  const shown = lastSeen?.world ?? world;
  budget.register('What was last seen', 0.2);
  const heightField = new HeightField(shown.terrain);
  setGroundHeight((x, y, z) => heightField.groundDir(x, y, z));
  setVillages(world.terrain);
  // Step 79: the terrain types' map for the ground shader, water and ground cover (only on a planet with more than Greenwood);
  // the desert's texture layers are downloaded only when the planet has Sunscar.
  const kindMap = world.terrain.map.kind.some((f) => f.some((k) => k !== GREENWOOD)) ? new TerrainKindMap(world.terrain.map, world.terrain.shore) : null;
  setTerrainKinds(kindMap);
  if (kindMap) setDesertAt((f, s, t) => kindMap.desertAt(f, s, t));
  // Step 87: nothing grows on a salt pan.
  {
    const pans = (world.terrain.desert?.saltPans ?? []).map((p) => { const v = [0, 0, 0]; cubeToDir(p.face, p.ci, p.cj, v); return { v, c: Math.cos(((p.rCells + 0.6) * Math.PI) / 2 / GRID_N) }; });
    // (Step 91: the Lily Lagoon and the Drowned Hollow in the fen: open water, no reeds.)
    const lg = world.terrain.mire?.lagoon, ho = world.terrain.mire ? world.terrain.hollow : null;
    for (const p of [lg, ho]) if (p) { const v = [0, 0, 0]; cubeToDir(p.face, p.ci, p.cj, v); pans.push({ v, c: Math.cos(((p.rCells + 0.3) * Math.PI) / 2 / GRID_N) }); }
    // (Step 92: nor on the Ashlands' hot vents.)
    for (const p of world.terrain.ash?.vents ?? []) { const v = [0, 0, 0]; cubeToDir(p.face, p.i, p.j, v); pans.push({ v, c: Math.cos((0.8 * Math.PI) / 2 / GRID_N) }); }
    // (Step 93: nor in the Ember Caldera's crater.)
    const cal = world.terrain.ash?.caldera;
    if (cal) { const v = [0, 0, 0]; cubeToDir(cal.face, cal.ci, cal.cj, v); pans.push({ v, c: Math.cos(((cal.craterCells + 1.5) * Math.PI) / 2 / GRID_N) }); }
    // (Step 95: nor in Emberleaf's leaf-filled hollows, nor where a mushroom ring stands.)
    for (const p of [...(world.terrain.ember?.hollows ?? []), ...(world.terrain.ember?.rings ?? [])]) { const v = [0, 0, 0]; cubeToDir(p.face, p.ci, p.cj, v); pans.push({ v, c: Math.cos(((p.rCells - 0.5) * Math.PI) / 2 / GRID_N) }); }
    if (pans.length) setBareAt((d) => pans.some((p) => d[0] * p.v[0] + d[1] * p.v[1] + d[2] * p.v[2] > p.c));
  }
  if (kindMap) setJungleAt((f, s, t) => kindMap.jungleAt(f, s, t));
  if (kindMap) setSavannaAt((f, s, t) => kindMap.savannaAt(f, s, t));
  if (kindMap) setTundraAt((f, s, t) => kindMap.tundraAt(f, s, t));
  if (kindMap?.hasMire) setMireAt((f, s, t) => kindMap.mireAt(f, s, t));
  if (kindMap?.hasAsh) setAshAt((f, s, t) => kindMap.ashAt(f, s, t));
  if (kindMap?.hasEmber) setEmberAt((f, s, t) => kindMap.emberAt(f, s, t));
  if (kindMap?.hasStone) setStoneAt((f, s, t) => kindMap.stoneAt(f, s, t));
  if (kindMap?.hasSalt) setSaltAt((f, s, t) => kindMap.saltAt(f, s, t), (f, s, t) => kindMap.saltBackAt(f, s, t));

  const { scene, sun, moon, sky } = buildScene();
  // Sky, haze and sun colour: one atmosphere model (step 3).
  const atmosphere = new Atmosphere();
  useAtmosphere(atmosphere);
  scene.backgroundNode = atmosphere.backgroundNode;
  scene.fogNode = atmosphere.fogNode;
  // The sea (step 4): waves, depth colour, sky reflection, foam. Its depth map is baked from the height grid.
  // Ground height and broad slope in every direction (sea depth, surf, and where rock may go).
  // Blue: enclosed lakes (flood fill from the open ocean in the rules' height grid; no swell or surf there).
  const groundCube = bakeHeightCube((x, y, z) => heightField.groundDir(x, y, z), lakeField(shown.terrain.heights));
  const sea = new Sea(groundCube, atmosphere);
  scene.add(sea.mesh);
  // Step 65: the hill lakes' water (each at its own level; rebuilt when one rises or drains).
  const lakeView = new LakeWaterView(shown.terrain.lakes, shown.terrain.heights, atmosphere, (x, y, z) => heightField.groundDir(x, y, z), world.terrain.rivers, world.terrain.ice);
  scene.add(lakeView.group);
  // Step 86: people and animals stand on the Frostmoor's frozen water (at its level) wherever it is still frozen.
  const iceSt = { face: 0, s: 0, t: 0 };
  const iceRules = world.terrain.ice;
  const firmGround = iceRules
    ? (x: number, y: number, z: number): number => {
        const g = heightField.groundDir(x, y, z);
        const q = dirToFace(x, y, z, iceSt);
        const k = Math.round(q.t) * (GRID_N + 1) + Math.round(q.s);
        const l = world.terrain.lakes.level[q.face][k] ?? 0;
        return l > 0 && iceRules.frozen(q.face, k) ? Math.max(g, l / 100) : g;
      }
    : (x: number, y: number, z: number): number => heightField.groundDir(x, y, z);
  // (Level Ground's swells carry people up and down.)
  const standGround = (x: number, y: number, z: number): number => { const g = firmGround(x, y, z), p = plateAt(x, y, z, R + g); return p > R + g ? p - R : g + swellAt(x, y, z, R + g); }; // (and an Earthshake's plates)
  // Steps 65-66: the inland water's level for the ground shader (lake and river beds drawn like the sea bed).
  const inlandMap = new InlandWaterMap(shown.terrain.lakes, shown.terrain.heights, world.terrain.rivers);
  setInlandWater(inlandMap);
  setHillLakeShift((f, i, j) => {
    const lv = shown.terrain.lakes.level[f], k = j * (GRID_N + 1) + i;
    return Math.max(lv[k] ?? 0, lv[k + 1] ?? 0, lv[k + GRID_N + 1] ?? 0, lv[k + GRID_N + 2] ?? 0) / 100;
  });
  budget.register('Lakes', 0.4);
  // Step 68: the waterfalls (sheets, foam on the plunge pools, mist).
  const waterfallView = new WaterfallView(world.terrain.rivers, (x, y, z) => heightField.groundDir(x, y, z));
  scene.add(waterfallView.group);
  budget.register('Waterfalls', 0.3);
  // Step 69: the reed beds (static instanced cards; their sway is in the shader).
  const reedView = new ReedBedView(world.reeds, world.terrain.lakes, (x, y, z) => heightField.groundDir(x, y, z), (f, s, t) => kindMap?.tundraAt(f, s, t) ?? 0);
  scene.add(reedView.group);
  // Springs: stones and welling rings where each river rises (look only).
  const springView = new SpringView(world.terrain.rivers, (x, y, z) => heightField.groundDir(x, y, z));
  scene.add(springView.group);
  budget.register('Reeds and springs', 0.2);
  // Step 72: the Steaming Springs (crust, pools, steam; geyser spray placed each frame from the rules' beat).
  const hotView = new HotSpringsView(world.terrain.hotSprings, (x, y, z) => heightField.groundDir(x, y, z));
  scene.add(hotView.group);
  budget.register('Hot springs', 0.2);
  // Step 87: the desert's landmarks (salt pans, sand off the Singing Dune's crest).
  const desertMarks = new DesertLandmarksView(world.terrain.desert, (x, y, z) => heightField.groundDir(x, y, z));
  scene.add(desertMarks.group);
  budget.register('Desert landmarks', 0.1);
  // Step 88, tools: one direction per group of boulders of a kind (termite towers, ice boulders, ice spike clusters).
  const marksOf = (kind: number): { dir: number[] }[] => {
    const out: { dir: number[] }[] = [];
    const b = world.boulders;
    for (let k = 0; k < b.count; k++) {
      if (b.kind[k] !== kind) continue;
      const d = [b.pos[k * 3], b.pos[k * 3 + 1], b.pos[k * 3 + 2]];
      const l = Math.hypot(d[0], d[1], d[2]);
      const u = d.map((x) => x / l);
      if (out.some((o) => (o.dir[0] - u[0]) ** 2 + (o.dir[1] - u[1]) ** 2 + (o.dir[2] - u[2]) ** 2 < 0.003)) continue;
      out.push({ dir: u });
    }
    return out;
  };
  // Step 87: the jungle's landmarks (Strangler Fig, the Green Spires' falls, mossy trunks, root arches, stinking flowers).
  const jungleMarks = new JungleLandmarksView(world.terrain.jungle, (x, y, z) => heightField.groundDir(x, y, z));
  scene.add(jungleMarks.group);
  budget.register('Jungle landmarks', 0.1);
  // Step 88: the savanna's and tundra's landmarks (termite towers, ice, the Frozen Falls, the glacier's ice, tusks).
  const plainsMarks = new PlainsLandmarksView(world.boulders, world.terrain.tundra, (x, y, z) => heightField.groundDir(x, y, z));
  scene.add(plainsMarks.group);
  budget.register('Plains landmarks', 0.02);
  // Step 91: the swamp's landmarks (bog-oak stumps, the Lily Lagoon's pads, bubbling mud, ghost lights at night).
  const mireMarks = new MireLandmarksView(world.boulders, world.terrain.mire, (x, y, z) => heightField.groundDir(x, y, z));
  scene.add(mireMarks.group);
  budget.register('Mire landmarks', 0.1);
  // Step 92: the Ashlands' hot vents (sulphur crust, glowing crack, steam).
  const ashVents = new AshVentsView(world.terrain.ash, (x, y, z) => heightField.groundDir(x, y, z));
  scene.add(ashVents.group);
  budget.register('Ash vents', 0.1);
  // Step 93: the Ashlands' landmarks (the Ember Caldera's lava and smoke, steam jets, obsidian spires, lava tubes).
  const ashMarks = new AshLandmarksView(world.boulders, world.terrain.ash, (x, y, z) => heightField.groundDir(x, y, z));
  scene.add(ashMarks.group);
  budget.register('Ash landmarks', 0.1);
  // Step 94: Emberleaf's loose leaves: falling from its trees, floating down its streams and on its pools.
  const leafFall = new LeafFallView(world.trees, world.terrain, (x, y, z) => heightField.groundDir(x, y, z), (t) => shown.woods.state[t] === T_FULL && !lastSeen?.unknownTree[t], !!kindMap?.hasEmber, (f, i, j) => world.terrain.terrainAt(f, Math.round(j) * (GRID_N + 1) + Math.round(i)) === EMBERLEAF);
  scene.add(leafFall.group);
  /** Greenwild's monsoon: water pouring off the leaves. */
  const pourView = kindMap?.hasJungle ? new PourView(world.trees, (x, y, z) => heightField.groundDir(x, y, z), (t) => shown.woods.state[t] === T_FULL && !lastSeen?.unknownTree[t]) : null;
  if (pourView) scene.add(pourView.mesh);
  // Step 95: Emberleaf's leaf-filled hollows and mushroom rings (static meshes, built once; the Crimson Elder is in the trees).
  const emberMarks = new EmberLandmarksView(world.terrain.ember, (x, y, z) => heightField.groundDir(x, y, z));
  scene.add(emberMarks.group);
  budget.register('Ember landmarks', 0.05);
  // Step 97: Stonecrown's rock stacks, wind-carved boulders and the fang and nest on Eagle's Perch (static meshes, built once).
  const stoneMarks = new StoneLandmarksView(world.boulders, (x, y, z) => heightField.groundDir(x, y, z));
  scene.add(stoneMarks.group);
  budget.register('Stone landmarks', 0.05);
  // Step 99: Saltshore's landmarks (Leviathan's Rest, Great Shells, tide pools, coral gardens; static but for the fish, in the shader).
  const shoreMarks = new ShoreLandmarksView(world.terrain.shoreMarks, (x, y, z) => heightField.groundDir(x, y, z));
  scene.add(shoreMarks.group);
  budget.register('Shore landmarks', 0.15);
  budget.register('Falling leaves', 0.1);
  // Terrain types P2 (step 78): wildlife near the camera (look only; ?wildlife=0 leaves the land empty).
  await shapesReady('animals');
  if (world.terrain.map.kind.some((f) => f.includes(SALTSHORE))) await shapesReady('shore');
  const wildView = new WildlifeView(world.terrain, world.trees, standGround);
  const wildOn = params.get('wildlife') !== '0';
  scene.add(wildView.group);
  budget.register('Wildlife', 0.3);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  // Step 18: two smaller cascades on the Low shadow setting (Off still builds them: shadows can come back without a reload).
  const csm = setupSunShadows(sun, gfx.shadows === 'low' ? 'low' : 'high');
  const home = villageDir(PLAYER_VILLAGE).toArray() as V3;
  const timeParam = params.get('time');
  // Step 8: the time of day is the rules' clock (World.clock); the renderer follows it (between ticks too). Setting it
  // goes through a command; until that runs, the hour asked for is shown.
  const day = { hour: timeParam === null ? CLOCK.start / 3600 : wrapHour(Number(timeParam)), evening: false, pending: 0 };
  // Step 19: in a match the sky runs on its own day (10 minutes at 1x, from the rules' tick): the sun and moon circle the
  // planet about an axis that puts every village near the equator. The rules' clock (village evenings) stays put,
  // so the Kin keep working through the night. The time keys and tools shift or hold this sky instead.
  const skyRun = { frame: null as SkyFrame | null, on: true, shift: 0 };
  const setClock = (hours: number, rateIn?: number): void => {
    day.hour = wrapHour(hours);
    if (skyRun.frame) {
      skyRun.shift = day.hour - matchHour(world.tick);
      if (rateIn !== undefined) skyRun.on = rateIn !== 0;
      return;
    }
    const rate = rateIn ?? world.clock.rate;
    world.issue({ kind: 'clock', s: Math.round(day.hour * 3600) % DAY_S, rate });
    day.pending = world.tick + 1;
  };
  if (timeParam !== null) setClock(day.hour, 0);
  const sunV = new THREE.Vector3();
  const moonV = new THREE.Vector3();
  const pole = new THREE.Vector3(...poleAxis(home));
  const starQ = new THREE.Quaternion();
  const starM = new THREE.Matrix4();
  let exposure = 1;
  const upV = new THREE.Vector3();
  const heatFace = { face: 0, s: 0, t: 0 };
  // Software rendering (cloud tools only): cheaper texture filtering and faster chunk uploads, so screenshots finish.
  const software = /swiftshader|llvmpipe/i.test(`${gpuInfo.vendor} ${gpuInfo.architecture} ${gpuInfo.description}`);
  await loading.stage('land');
  const textures = await loadTerrainTextures(renderer, software, 'terrain', [...(kindMap?.hasDesert ? ['desert' as const] : []), ...(kindMap?.hasJungle ? ['jungle' as const] : []), ...(kindMap?.hasSavanna ? ['savanna' as const] : []), ...(kindMap?.hasTundra ? ['tundra' as const] : []), ...(kindMap?.hasMire ? ['mire' as const] : []), ...(kindMap?.hasAsh ? ['ash' as const] : []), ...(kindMap?.hasEmber ? ['ember' as const] : []), ...(kindMap?.hasStone ? ['stone' as const] : []), ...(kindMap?.hasSalt ? ['salt' as const] : [])]);
  console.info('[textures]', textures.compressed ? 'BC compressed' : 'decoded RGBA8 (no BC support)');
  // Step 9b: the match start (default): village 0 has its Spirit Circle, Campfire, woodpile, 3 small Huts, 12 Kin and
  // 5 wood; the other stand-ins live in the other villages. ?start=showcase keeps the old full village 0.
  const startMode = viewMode || unitView ? 'showcase' : params.get('start') === 'showcase' ? 'showcase' : 'match';
  // Spell book, batch 0: ?spelltest=1 is the Spell Test Range (a match; unlimited spells, no fog, a rival to hit).
  // The Spell Workshop (?spellshop=1) is built on the Spell Test Range: same setup, its own panels.
  const spellShopOn = startMode === 'match' && params.get('spellshop') === '1';
  // Step 25: the Combat Arena (?arena=1), built on the Spell Test Range too (no fog, no rival AI, no title screen).
  const arenaOn = startMode === 'match' && params.get('arena') === '1' && !spellShopOn;
  // Step 100: the weather test page (?weathertest=1), built on the Spell Test Range too: plays any weather on demand.
  const weatherTestOn = startMode === 'match' && params.get('weathertest') === '1' && !spellShopOn && !arenaOn;
  const spellTestOn = startMode === 'match' && (params.get('spelltest') === '1' || spellShopOn || arenaOn || weatherTestOn);
  // Step 15a: a computer rival in matches (the Spell Test Range: none unless ?rival= is given; ?rival=off: none; ?rival=2: in village 2; ?ai=easy|normal|hard).
  const rivalParam = params.get('rival');
  const me = PLAYER_VILLAGE;
  const others = Array.from({ length: world.terrain.villages.length }, (_, v) => v).filter((v) => v !== me);
  const rivalsOn = !(startMode !== 'match' || rivalParam === 'off' || (spellTestOn && rivalParam === null && params.get('rivals') === null) || standInCount === 0);
  // Step 40: ?rivals=1,2,3 puts a computer rival in each of those villages (a free-for-all); ?rival=N one rival (as
  // before; with ?tribe, ?rival=0 is the Bison village). Without either: one rival in the next village after yours.
  // Step 43 (the setup screen): ?ais=2|3 puts that many rivals in the sites nearest yours (a free-for-all).
  const aisParam = Number(params.get('ais')) | 0;
  const siteDirs = world.terrain.villages.map((v) => { const d = [0, 0, 0]; cubeToDir(v.face, v.i, v.j, d); return d; });
  const rivalVillages = !rivalsOn ? [] : params.get('rivals') !== null
    ? [...new Set(params.get('rivals')!.split(',').map((x) => Number(x) | 0))].filter((v) => others.includes(v))
    : aisParam > 1 ? rivalsOf(siteDirs, { tribe: me, ais: aisParam, rival: -1 })
    : rivalParam === null ? [others[0]] : rivalParam === '0' && me === 0 ? [] : [Number(rivalParam) | 0].filter((v) => others.includes(v));
  /** Step 193: a real match (not a test range): only the tribes playing have people, a Spiritcaller, buildings and trodden earth. */
  const inMatch = startMode === 'match' && !spellTestOn && rivalVillages.length > 0;
  const plays = (v: number): boolean => !inMatch || v === me || rivalVillages.includes(v);
  const villageDirs = Array.from({ length: villageCount() }, (_, i) => villageDir(i).toArray()).flat();
  const homeDirs = villageDirs.map((c, k) => (plays(Math.trunc(k / 3)) ? c : 0));
  const terrain = new TerrainView(shown.terrain, heightField, textures, villageDirs, homeDirs, groundCube);
  terrain.rampsFrom = { spells: shown.units.spells, graph: world.units.graph, heights: shown.terrain.heights, tick: () => world.tick };
  if (software) terrain.uploadsPerFrame = 8;
  scene.add(terrain.group);
  // Trees (step 5a): the rules' tree list, drawn as meshes near the camera and impostors further out.
  budget.register('Trees', 0.4);
  await loading.stage('forest');
  const tTrees = performance.now();
  const trees = await TreeView.create(renderer, world.trees, (x, y, z) => heightField.groundDir(x, y, z), software, !!kindMap?.hasDesert, !!kindMap?.hasJungle, !!kindMap?.hasSavanna, !!kindMap?.hasTundra, !!kindMap?.hasMire, !!kindMap?.hasAsh, !!kindMap?.hasEmber, !!kindMap?.hasStone, !!kindMap?.hasSalt, world.terrain.shore?.coastCm ?? null);
  scene.add(trees.group);
  // Step 219: trees where nobody of yours has been are not drawn.
  if (lastSeen) for (let k = 0; k < world.trees.count; k++) if (lastSeen.unknownTree[k]) trees.setUnknown(k, true);
  setCanopyHeight((x, y, z) => trees.canopyHeight(x, y, z));
  console.info('[trees]', world.trees.count, 'trees', trees.counts, `${(performance.now() - tTrees).toFixed(0)} ms (shapes, atlas)`);
  const sunColour = new THREE.Color();
  // Grass, small plants and thin blades (step 5b, render only), and rocks: boulders from the rules, stones for show.
  budget.register('Grass', 1.5);
  budget.register('Plants', 0.4);
  budget.register('Rocks', 0.4);
  budget.register('Cliffs', 0.3);
  const lake = lakeField(world.terrain.heights);
  const grassAvg = textures.manifest.materials[0].avgLinear;
  const plantTextures = await loadPlantTextures(renderer, software);
  const ground = new Groundcover(plantTextures, grassAvg, heightField, villageDirs, homeDirs, lake);
  const grassParam = params.get('grass');
  ground.setDensity(grassParam === null ? Math.max(0.25, gfx.grass) : Number(grassParam));
  scene.add(ground.group);
  const rocks = new RockView(world.boulders, textures, heightField, villageDirs, lake);
  scene.add(rocks.group);
  console.info('[rocks]', world.boulders.count, 'boulders from the rules');
  // Step 144: the food groves (the rules place them as the match starts).
  // Step 270: fruit trees, a herd or shoals at each source; a Storehouse (as last seen) stands in the clearing.
  /** Where someone keeping watch on a tower stands. */
  const onPlatform = (b: Building): { dir: THREE.Vector3; groundM: number } => {
    const { c, deckCm } = world.units.platform(b);
    return { dir: new THREE.Vector3(c[0], c[1], c[2]).normalize(), groundM: (b.levelCm + deckCm) / 100 };
  };
  const frameOfSource = (g: Grove): SourceFrame => sourceFrame(world.units.graph, g);
  const storeOn = (g: Grove): Building | undefined => shown.buildings.list.find((b) => b.type === STOREHOUSE && b.state !== DESTROYED && b.face === g.face && b.i === g.i && b.j === g.j);
  const groveView = new GroveView(shown.units.food, plantTextures, (x, y, z) => heightField.groundDir(x, y, z), frameOfSource, (g) => !!storeOn(g), world.trees);
  scene.add(groveView.group);
  // Step 146: the herds, drawn where the player sees them now.
  const herdView = new HerdView(world.units.food.herds, (x, y, z) => heightField.groundDir(x, y, z), (point) => !fogMap || world.vision.sees(playerTribe, point));
  scene.add(herdView.group);
  const shoalView = new ShoalView(world.units.food, (x, y, z) => heightField.groundDir(x, y, z), frameOfSource, (point) => !fogMap || world.vision.knows(playerTribe, point));
  scene.add(shoalView.group);
  // Step 148: goods lying on the ground, as the player last saw them.
  // The Wanderers' camps (only a look) and their smoke, where the player sees them now.
  const nomadCamps = new NomadCamps({
    bands: () => world.wild.bands,
    people: (b) => b.ids.flatMap((id) => { const u = world.units.byId(id); return u ? [u.p] : []; }),
    ground: (x, y, z) => heightField.groundDir(x, y, z),
    point: (p) => { const G = world.units.graph; return G.nearest(p, G.locate(p)); },
    sees: (point) => !fogMap || world.vision.sees(playerTribe, point),
  }, await nomadFur());
  scene.add(nomadCamps.group);
  budget.register('Food groves', 0.1);
  budget.register('Herds', 0.1);
  budget.register('Shoals', 0.1);
  budget.register('Nomad camps', 0.05);
  // Step 62: the Watcher Heads (ancient sites from the rules).
  budget.register('Watcher Heads', 0.1);
  budget.register('Sky Stone', 0.15);
  const headView = new WatcherHeadView(world.units.heads, textures, (a, b, c) => heightField.groundDir(a, b, c), (s) => (HEAD_SPELLS[s] ? { d: spellGlyph(HEAD_SPELLS[s].name), name: named(HEAD_SPELLS[s].name) } : null));
  scene.add(headView.group);
  // Step 219: a Watcher Head out of sight stays as it was last seen.
  if (fogOn) headView.sees = (point) => world.vision.sees(PLAYER_VILLAGE % 4, point);
  // Step 280: the Spirit Springs (laid out as the match begins; one out of sight stays as it was last seen).
  budget.register('Spirit Springs', 0.1);
  const spiritSprings = new SpiritSpringsView(world.units.springs, textures, (a, b, c) => heightField.groundDir(a, b, c));
  scene.add(spiritSprings.group);
  if (fogOn) spiritSprings.sees = (point) => world.vision.sees(PLAYER_VILLAGE % 4, point);
  // Step 64f: giant beast bones (look only): one static mesh, built once; no per-frame work.
  const bonesView = new BeastBonesView(world.bones, (a, b, c) => heightField.groundDir(a, b, c));
  scene.add(bonesView.group);
  budget.register('Beast bones', 0.02);
  // Step 64h: the Sky Arch (static mesh, built once).
  const archView = new SkyArchView(world.boulders, textures, (a, b, c) => heightField.groundDir(a, b, c));
  scene.add(archView.group);
  budget.register('Sky Arch', 0.02);
  // Step 64h: the Old Giant's buttress roots (static mesh; the tree is in the tree batches).
  const oldGiantView = new OldGiantView(world.trees, (a, b, c) => heightField.groundDir(a, b, c));
  scene.add(oldGiantView.group);
  budget.register('Old Giant', 0.02);
  // Step 64i: blowhole rocks (static rock; spray puffs placed each frame from the rules' beat).
  const blowholeView = new BlowholeView(world.blowholes, textures, (a, b, c) => heightField.groundDir(a, b, c));
  scene.add(blowholeView.group);
  budget.register('Blowholes', 0.1);
  // Step 64j: the Needle Stacks (static mesh, built once).
  const needleView = new NeedleStacksView(world.boulders, textures, (a, b, c) => heightField.groundDir(a, b, c));
  scene.add(needleView.group);
  budget.register('Needle Stacks', 0.02);
  console.info('[heads]', world.units.heads.list.length, 'Watcher Heads');
  // Buildings (step 6b): the rules' building list drawn with the code-built kit; trampled ground round each plot.
  // Step 10a: 1.5 ms for about 80 buildings (the lodges with them).
  budget.register('Buildings', 1.5);
  budget.register('Ground redo', 1.0);
  await loading.stage('village');
  const kitTextures = await loadTerrainTextures(renderer, software, 'kit');
  await shapesReady('huts');
  const huts = new BuildingView(kitTextures);
  const vesselView = new VesselView();
  scene.add(huts.group);
  const ghost = new PlacementGhost(heightField);
  scene.add(ghost.mesh);
  const villageList = Array.from({ length: villageCount() }, (_, i) => villageDir(i).toArray());
  let layoutSeen = 0;
  // Step 9b: plots levelled step by step by their builders: the ground is redone at most every 1.5 s, round those plots.
  let editsSeen = 0, groundAt = 0, birthSeen = 0, groundBooted = false;
  /** Step 203: trade trails worn into the ground: when last looked at, and whether they have to be drawn anew. */
  const trails = new TrailGround();
  /** The Food web: what stands along the trade routes, the people at work in the Storehouses' courts, the traders' canoes. */
  const routeMarks = new RouteMarkView((x, y, z) => heightField.groundDir(x, y, z), (d) => {
    for (let k = 0, s = yards; k < s.length; k += SITE_STRIDE) if (Math.hypot(s[k] - d[0], s[k + 1] - d[1], s[k + 2] - d[2]) * R < Math.max(s[k + 6], s[k + 7]) + 2.5) return true;
    return false;
  });
  let yards: Float32Array = new Float32Array(0);
  scene.add(routeMarks.group);
  const foodWorkers = new FoodWorkers(), tradeBoats = new TradeBoats();
  let trailsAt = 0, trailsNew = false;
  const birthAt = new THREE.Vector3(), birthMid = new THREE.Vector3(), birthFrom = new THREE.Vector3();
  const spotById = new Map<number, { x: number; y: number; z: number; r: number }>();
  const groundRedoLog: { ms: number; region: boolean; layout: boolean; spots?: number; t: number }[] = [];
  const hutsParam = params.get('huts');
  if (hutsParam !== null || viewerScene === 'village') console.info('[huts] spawned', spawnHuts(world, hutsParam !== null ? Number(hutsParam) | 0 : 40));
  const edgeParam = params.get('edge');
  const cam = new GameCamera(renderer.domElement, edgeParam === null ? settings.edgeScroll : edgeParam !== '0', PLAYER_VILLAGE);
  // Leaf cards and impostors are on their own layer (kept out of the ambient-occlusion depth); the view sees both.
  cam.camera.layers.enable(CUTOUT_LAYER);

  /** Step 147: the tribes whose warriors are loaded: the ones in this match (every tribe outside a match and in the test ranges). */
  const dressed = inMatch ? [me, ...rivalVillages].map((v) => v % 4) : [0, 1, 2, 3];
  if (params.get('preload') !== '0') preload.add(tribeFiles(dressed));

  // Step 7b: the Kin. The rules move them (src/sim/units.ts); here they are drawn and animated.
  budget.register('Units', 2.0);
  await loading.stage('people');
  const kinAssets = await loadKin(renderer, software);
  const kin = new KinView(kinAssets, standGround);
  scene.add(kin.group);
  // Step 13a: the new people (MetaHuman Kin and the first three warriors), from the private people data.
  budget.register('Ragdolls', 0.6);
  budget.register('people-crowd', 0.8);
  budget.register('people-near', 0.2);
  budget.register('people-props', 0.5);
  const people = new PeopleView(await loadPeople(dressed));
  kin.group.add(people.group);
  kin.setPeople(people);
  // Step 43: each tribe's population limit (?pop=50|100|150|200; 100 by default).
  const popLimit = (POP_LIMITS as readonly number[]).includes(Number(params.get('pop'))) ? Number(params.get('pop')) : BUILD.popCap;
  // Step 80: wild men (?wild=0|1|3: None, Few, Many; Normal by default).
  const wildLevel = ['0', '1', '2', '3'].includes(params.get('wild') ?? '') ? Number(params.get('wild')) : WILD_NORMAL;
  // Step 100: the weather (?weather=0|2: Off, Wild; Calm by default).
  const weatherLevel = ['0', '1', '2'].includes(params.get('weather') ?? '') ? Number(params.get('weather')) : WEATHER_CALM;
  const aiLevel = levelOf(params.get('ai'));
  let rival: Rival | null = null;
  let rivals: Rival[] = [];
  budget.register('Rival', 0.3 * Math.max(1, rivalVillages.length));
  // Step 80: the wild men's bands (their thinking runs inside the rules' tick, every 10th tick).
  budget.register('Wild men', 0.1);
  world.wild.measure = (fn) => budget.measure('Wild men', fn);
  // Step 15b: the match's screens (pause, end, the chip).
  const matchMode = startMode === 'match' && !viewMode && !unitView;
  if (matchMode && timeParam === null) {
    skyRun.frame = matchSkyFrame(world.terrain.villages.map((v) => { const d = [0, 0, 0]; cubeToDir(v.face, v.i, v.j, d); return d; }), world.night.axis);
    pole.fromArray(skyRun.frame.pole);
    const F = skyRun.frame;
    const sunNow = [0, 0, 0];
    setHutClock((dir) => localHour(F, sunV.toArray(sunNow), dir) * 3600);
  }
  // Step 102: Continue on the title loads the page with ?resume=1.
  const savedGame = matchMode && params.get('resume') === '1' ? loadMatch() : null;
  if (params.has('resume')) {
    const u = new URL(location.href);
    u.searchParams.delete('resume');
    history.replaceState(null, '', u.toString());
  }
  // Step 103: the title and the match setup come before this file is loaded (src/ui/front.ts); the choices are in the
  // address (?seed, ?ai, ?rival, ?fog, ?village, ?speed ...), so Restart and Leave keep them.
  const setup = readSetup(params);
  // (Step 221: the test ranges keep a village with homes.)
  const start = spellTestOn && !params.has('village') ? 1 : setup.start, startSize = START_SIZES[start];
  /** Step 102: the difficulty being played; true while a saved match is played forward. */
  let levelNow = aiLevel, resuming = false;
  /**
   * Step 102: keeps the match for Continue on the title: every minute, on pause and when the page is left. Not the test
   * ranges, nor a match over or under half a minute old (it would take the place of a longer one).
   */
  const keepMatch = (mark: boolean): boolean => {
    if (!screens || spellTestOn || resuming || recorder.begin < 0 || !world.match.on || endShown || world.tick - recorder.begin < 300) return false;
    if (mark) recorder.mark();
    const ok = saveMatch(
      { seed: world.terrain.seed, ticks: world.tick, tribe: me, rivals: rivalVillages.length, level: levelNow, at: Date.now() },
      { search: location.search, level: levelNow, speed: screens.speedX, groups: orders.groups.map((g) => g ?? []), view: { dir: cam.rig.focus.clone().normalize().toArray(), altitude: cam.rig.targetAltitude } },
      recorder.json(),
    );
    screens.setSaveNote(ok ? 'Your match is saved. Continue on the title picks it up.' : 'This browser has no room to save the match.');
    return ok;
  };
  let endShown = false, netEnded = false;
  /** Steps 275, 276: how each tribe stood when last told of, and what it is called in the news. */
  const standings = new Map<number, string>();
  const tribeName = (v: number): string => (netMatch ? netMatch.nameOf(v) : `The ${TRIBE_NAMES[v % 4]} tribe`);
  const beginMatch = (level: number, pop = popLimit, wild = wildLevel, weather = weatherLevel): void => {
    // Step 40: every rival first goes for the nearest other side (ties: the lower village); when that side is out it
    // turns on the next nearest (Rival.retarget).
    const sides = [me, ...rivalVillages];
    recorder.begin = world.tick;
    levelNow = level;
    recorder.rivals(() => (rivals = rivalVillages.map((v) => new Rival(world, v, level, nearestSide(world, v, sides), characterOf(world.terrain.seed, setup.luck, v, setup.ways === 1)))));
    rival = rivals[0] ?? null;
    // (Step 102: a saved match brings its own start command.)
    if (rivals.length && !world.locked && !resuming) world.issue({ kind: 'startMatch', villages: sides, popCap: pop, wild: spellTestOn ? 0 : wild, weather: spellTestOn ? WEATHER_OFF : weather, food: spellTestOn || params.get('food') === '0' ? 0 : 1, night: spellTestOn || params.get('night') === '0' ? 0 : 1, ...(level === LEVEL_WRATH && !spellTestOn ? { gifted: rivalVillages } : {}) });
    if (rivals.length && !spellTestOn && weather !== WEATHER_OFF && !gfx.simple) post.addClouds(atmosphere, seeThrough.over, groundCube);
    mapPanel.el.classList.add('live');
  };
  const leaveUrl = (): string => {
    const u = new URL(location.href);
    u.searchParams.delete('start');
    u.searchParams.delete('title');
    return u.toString();
  };
  const screens = matchMode ? new MatchScreens({
    pause: (on) => { if (on) keepMatch(true); },
    speed: () => {},
    // (A new number: the rivals may take other plans this time.)
    restart: () => {
      const u = new URL(location.href);
      if (u.searchParams.has('luck')) u.searchParams.set('luck', String(newLuck()));
      history.replaceState(null, '', u);
      location.reload();
    },
    leave: () => { if (netMatch) { netMatch.leave(); return; } keepMatch(true); location.href = leaveUrl(); },
    concede: () => { world.issue({ kind: 'concede', village: me }); },
    canConcede: () => world.match.on && world.match.outAt[world.match.sides.indexOf(me)] === -1,
  }, netMatch && { pauseAll: () => netMatch.net.pause(true), pausesLeft: () => netMatch.pausesLeft, lobby: () => netMatch.toLobby() }) : null;
  /** One rules tick, the rival thinking first (its commands go in like a player's). */
  const stepWorld = (): void => {
    if (rivals.length) budget.measure('Rival', () => recorder.rivals(() => { for (const r of rivals) r.step(); }));
    world.step();
  };
  if (net) { /* (Step 160: OnlineGame sets the villages up, the same in every player's game.) */ }
  else if (startMode === 'match') {
    const own = Math.min(startSize.kin, standInCount);
    world.issue(startOf(me, start, own));
    // Step 15a: each computer rival's village starts like yours. Outside a real match (and for tools that ask for a
    // crowd with ?standins=) the rest of the stand-ins live in the villages not playing.
    for (const v of rivalVillages) world.issue(spellTestOn ? startOf(v, start) : rivalStart(v, start, aiLevel));
    const rest = inMatch && params.get('standins') === null ? 0 : standInCount - own - rivalVillages.length * startSize.kin;
    const homes = others.filter((v) => !rivalVillages.includes(v));
    for (let k = 0; k < homes.length && rest > 0; k++) {
      const n = Math.trunc(rest / homes.length) + (k < rest % homes.length ? 1 : 0);
      if (n > 0) world.issue({ kind: 'spawnKin', village: homes[k], count: n, wander: true });
    }
  } else if (standInCount > 0) world.issue({ kind: 'spawnKin', village: me, count: standInCount, wander: true });
  // Step 9a: felled trees (the fall, the trunk lying and cut log by log, stumps, saplings), from the rules' wood state.
  budget.register('Felling', 0.3);
  budget.register('Orders', 0.15);
  const fell = new FellView(trees, kin.fx, (x, y, z) => heightField.groundDir(x, y, z));
  // Step 10b: straw practice dummies (debug U), shaken by blows and charred by fireballs.
  budget.register('Dummies', 0.1);
  const dummies = new DummyView(kin.fire, kin.fx, (x, y, z) => heightField.groundDir(x, y, z));
  scene.add(dummies.mesh);
  scene.add(fell.group);
  // Step 9a: order markers (an ordered tree's ring, the queued orders while Shift is held).
  const orderMarkers = new OrderMarkers(trees, (x, y, z) => heightField.groundDir(x, y, z));
  scene.add(orderMarkers.group);
  kin.atPost = (u) => {
    const b = u.lodge ? world.buildings.list.find((x) => x.id === u.lodge) : undefined;
    if (!b || !isLodge(b.type)) return false;
    const at = world.units.lodgePlaces(b).posts[u.id & 1];
    return Math.hypot(at[0] - u.p[0], at[1] - u.p[1], at[2] - u.p[2]) < (1.5 / PLANET_RADIUS) * SPHERE_UNITS;
  };
  kin.treeFallen = (t) => world.woods.state[t] === T_FALLEN;
  // Step 7d: the Spiritcallers, one per tribe (?callers=N, 0 hides; by default four with any Kin).
  budget.register('Spiritcaller', 0.5);
  budget.register('Spirit light', 0.3);
  // Step 7e: fire (palm flames, fireballs, ground fires; CPU), inside the Units time too.
  budget.register('Fire', 0.3);
  // Step 8: the shared fire light (every campfire, Hut door, flame and spirit light in one list) and real shadows
  // from the nearest campfire.
  budget.register('Fire light', 1.0);
  budget.register('Fire shadow', 1.0);
  const fireLights = new FireLights();
  const fireShadow = new FireShadow(Number(params.get('fireshadow') ?? 512) || 512);
  scene.add(fireLights, fireShadow.light);
  const fireSrc: FireSource[] = [];
  /** Step 219: put in the place of a fire the player cannot see. */
  const NO_FIRE: FireSource = { x: 0, y: 0, z: 1e7, r: 0, g: 0, b: 0, range: 0.01, flicker: 0, seed: 0 };
  const fireIdx: number[] = [];
  // Step 21: torch posts by the doors and braziers on the paths (the rules' Torches), flames and ground glow at night.
  budget.register('Torches', 0.2);
  const torchPosts = new TorchPostView((x, y, z) => heightField.groundDir(x, y, z));
  scene.add(torchPosts.group);
  const fireOn = { light: params.get('firelight') !== '0', shadow: params.get('fireshadow') !== '0', mist: params.get('mist') !== '0', shimmer: true };
  /** Each campfire's fuel (render only): 1 = a good fire; logs (the L key) push it up, it burns down to embers. */
  const fuel = new Map<number, number>();
  const fuelOf = (key: number): number => fuel.get(key) ?? 1;
  // Step 8: flames, sparks, smoke and spirit motes over the campfires and the Spirit Circles.
  budget.register('Effects', 0.6);
  const campFx = new CampfireFx();
  scene.add(campFx.group);
  // Step 11a: fireballs in flight and their blasts (one instanced draw), and the under-attack ping.
  budget.register('Fight fire', 0.3);
  budget.register('Attack pings', 0.1);
  const combatFx = new CombatFx(kin.fire, (x, y, z) => heightField.groundDir(x, y, z));
  scene.add(combatFx.mesh);
  // Step 233: splinters, dust and falling pieces of buildings under attack (only what the player can see).
  budget.register('Broken buildings', 0.2);
  let placeSeen: (x: number, y: number, z: number) => boolean = () => true;
  const razeFx = new RazeFx(kin.fire, huts, (x, y, z) => heightField.groundDir(x, y, z), (x, y, z) => placeSeen(x, y, z));
  scene.add(razeFx.mesh);
  // A child is born: the hearth flares in the doorway and embers wind up round the newborn (birthFx.ts).
  budget.register('Births', 0.05);
  const birthFx = new BirthFx();
  scene.add(birthFx.mesh);
  // Step 49 (Elliott): dizzy stars over the nearly dead.
  const dizzyFx = new DizzyFx();
  scene.add(dizzyFx.mesh);
  budget.register('Dizzy stars', 0.1);
  budget.register('Territory border', 0.2);
  // Step 50 (Elliott), new in step 194: a living border of light in your tribe's colour round your land while placing a building.
  const territoryBorder = new TerritoryBorder((x, y, z) => heightField.groundDir(x, y, z));
  scene.add(territoryBorder.group);
  budget.register('Territory border', 0.2);
  {
    // Fireflies: by trees on low ground with water within a few metres (the shore, lakes), spread out, nearest the
    // villages first.
    const spots: { x: number; y: number; z: number; v: number }[] = [];
    const t = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), q = new THREE.Vector3();
    for (let k = 0; k < trees.total; k += 3) {
      const p = trees.treeAt(k).pos;
      t.set(p[0], p[1], p[2]);
      const d = t.clone().normalize();
      const h = heightField.groundDir(d.x, d.y, d.z);
      if (h < 0.3 || h > 4) continue;
      a.set(1, 0, 0).cross(d).normalize();
      b.crossVectors(d, a);
      let wet = false;
      for (let s = 0; s < 8 && !wet; s++) {
        const ang = (s / 8) * Math.PI * 2;
        q.copy(d).addScaledVector(a, (Math.cos(ang) * 7) / R).addScaledVector(b, (Math.sin(ang) * 7) / R).normalize();
        if (heightField.groundDir(q.x, q.y, q.z) < -0.2) wet = true;
      }
      if (!wet) continue;
      let v = -2;
      for (const vd of villageList) v = Math.max(v, vd[0] * d.x + vd[1] * d.y + vd[2] * d.z);
      spots.push({ x: d.x * (R + h), y: d.y * (R + h), z: d.z * (R + h), v });
    }
    spots.sort((x, y) => y.v - x.v);
    const keep: typeof spots = [];
    for (const s of spots) if (keep.length < 24 && keep.every((o) => Math.hypot(o.x - s.x, o.y - s.y, o.z - s.z) > 25)) keep.push(s);
    campFx.setFireflySpots(keep);
  }
  /** Step 13b, tools: the new Spiritcallers' draws on or off (to measure them). */
  const spiritShow: { people: boolean; staffs: THREE.Object3D | null } = { people: true, staffs: null };
  await loading.stage('callers');
  const callers = new CallerView(await loadCaller(renderer, kinAssets, software), standGround, params.get('spiritlights') === '0' ? 0 : undefined);
  // Step 64: the Hall of the First Ones (its auras follow the blessed Spiritcallers).
  const hallView = new HallView(world.units.hall, textures, (a, b, c) => heightField.groundDir(a, b, c), () => world.units.list, (id) => callers.feetOf(id));
  hallView.addTo(scene);
  const skyView = new SkyStoneView(world.units.sky, textures, kin.fire, (a, b, c) => heightField.groundDir(a, b, c), () => world.units.list);
  skyView.addTo(scene);
  scene.add(callers.group, callers.lightGroup, callers.aura.group);
  // Step 13b: the new Spiritcaller (the KinWoman in her tribe's mask and headdress, her spirit staff), drawn with the people.
  {
    const staffs = new SpiritStaffs(await staffTextures());
    scene.add(staffs.group);
    callers.setPeople(people, staffs);
    callers.foes = kin;
    kin.shamans = callers;
    kin.morePeople = (v) => { if (spiritShow.people) callers.drawPeople(v); };
    spiritShow.staffs = staffs.group;
    budget.register('spiritcaller-people', 0.2);
  }
  const callerParam = params.get('callers');
  const callerCount = callerParam === null ? (standInCount > 0 && !unitView ? 4 : 0) : Math.max(0, Number(callerParam) | 0);
  if (!net) for (let v = 0; v < Math.min(4, callerCount); v++) if (callerParam !== null || plays(v)) world.issue({ kind: 'spawnCaller', village: v });
  const kinUnits: Unit[] = [], callerUnits: Unit[] = [];
  let camOverride: { pos: number[]; target: number[]; up: number[] } | null = null;
  const callerSelected = (): number[] => [...kin.selected].filter((id) => callers.callers.has(id));
  /** Step 7e: a role's action; a chant also stops the listeners' village life (they sit facing the singer). */
  const roleAct = (id: number, name: string, at: THREE.Vector3 | null): boolean => {
    const ok = kin.roleAct(id, name, at);
    const sit = kin.sittersOf(id);
    if (ok && name === 'chant' && sit.length) world.issue({ kind: 'wander', ids: sit, on: false });
    return ok;
  };
  /** Step 7e: the selected trained Kin (warriors and Wanderers). */
  const warriorSelected = (): Unit[] => world.units.list.filter((u) => u.role > 0 && kin.selected.has(u.id));
  // CPU time of the rules' steering (inside the tick) and of the animation, for the speed check.
  const unitTimes = { steerMs: 0, steerTicks: 0, animMs: 0, steerWorstMs: 0, pathMs: 0, pathWorstMs: 0 };
  /** Step 9b: the whole rules tick (CPU), for the perf tools: total, count and worst. */
  const ruleTimes = { ms: 0, n: 0, worst: 0 };
  {
    // Step 9a: the pathfinding's share of the tick (its searches, within their per-tick budget).
    const paths = world.units.paths;
    const pstep = paths.step.bind(paths);
    paths.step = () => {
      const t = performance.now();
      pstep();
      const ms = performance.now() - t;
      unitTimes.pathMs += ms;
      if (ms > unitTimes.pathWorstMs) unitTimes.pathWorstMs = ms;
    };
    const step = world.units.step.bind(world.units);
    world.units.step = () => {
      const t = performance.now();
      step();
      const ms = performance.now() - t;
      unitTimes.steerMs += ms;
      unitTimes.steerTicks++;
      if (ms > unitTimes.steerWorstMs) unitTimes.steerWorstMs = ms;
    };
  }
  const post = new PostChain(renderer, scene, cam.camera);
  // Step 14c: the fog of war. The rules see for every tribe; the player sees their own.
  budget.register('Fog', 0.4);
  const fogMap = fogOn ? new FogMap(world.units.graph, SPHERE_UNITS) : null;
  if (fogMap) wildView.inSight = (x, y, z) => fogMap.at(x, y, z) > 0.62;
  if (fogMap) {
    post.setFog(fogMap.cube, groundCube);
    fogU.on.value = 1;
  }
  // Draw counts split by pass: the main view (the scene pass and the canvas) against shadow cascades, the depth
  // prepass and the small effect and table passes. The limits apply to the main view.
  const passCounts = { draws: 0, tris: 0 };
  {
    const info = renderer.info as unknown as { update: (o: THREE.Object3D, count: number, inst: number) => void };
    const base = info.update.bind(info);
    info.update = (o, count, inst) => {
      const rt = renderer.getRenderTarget();
      if (rt === null || rt === post.mainTarget) {
        passCounts.draws++;
        if ((o as THREE.Mesh).isMesh) passCounts.tris += inst * (count / 3);
      }
      base(o, count, inst);
    };
  }
  // Debug building tools: B shows the placement ghost at the cursor (click places, R turns it); over a Hut,
  // N = next stage, G = grow, H = damage, J = set on fire.
  let placing = false;
  const pointer = { x: -1, y: -1, downX: 0, downY: 0 };
  const help = document.createElement('div');
  help.className = 'hut-help';
  help.textContent = 'Placing a Hut: click to place, R to turn, B to stop. Over a Hut: N next stage, G grow, H damage, J burn.';
  help.style.display = 'none';
  document.body.appendChild(help);
  renderer.domElement.addEventListener('pointermove', (e) => {
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    pointerIn = true;
  });
  // Step 22: the pointer is over the panels (or off the page): nothing is hovered.
  let pointerIn = false;
  renderer.domElement.addEventListener('pointerleave', () => (pointerIn = false));
  renderer.domElement.addEventListener('pointerdown', (e) => {
    pointer.downX = e.clientX;
    pointer.downY = e.clientY;
  });
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!placing || e.button !== 0 || Math.hypot(e.clientX - pointer.downX, e.clientY - pointer.downY) > 5) return;
    const g = ghost.last;
    if (g && g.result === 'ok') world.issue({ kind: 'place', face: g.face, i: g.i, j: g.j, facing: ghost.facing });
  });
  const hutUnderCursor = () => {
    const p = cam.screenToGround(pointer.x, pointer.y);
    return p ? hutNear(world, p) : null;
  };
  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    if (!debugKeys()) return; // step 9a: the debug keys wait behind ` (H, C, S and the digits are the orders now)
    if (e.code === 'KeyB' && !viewMode) {
      placing = !placing;
      help.style.display = placing ? '' : 'none';
      if (!placing) ghost.update(world, null);
    } else if (e.code === 'KeyR' && placing) ghost.facing = (ghost.facing + 1) % 8;
    else if (e.code === 'KeyN' || e.code === 'KeyG' || e.code === 'KeyH' || e.code === 'KeyJ') {
      const b = hutUnderCursor();
      if (!b) return;
      if (e.code === 'KeyN') world.issue({ kind: 'advance', id: b.id, amount: Math.max(1, toNextStage(b)) });
      else if (e.code === 'KeyG') world.issue({ kind: 'grow', id: b.id });
      else if (e.code === 'KeyH') world.issue({ kind: 'damage', id: b.id });
      else world.issue({ kind: 'burn', id: b.id });
    }
  });
  // Step 7b / 9a, commanding Kin: left-click or left-drag selects (a box), double-click selects all your Kin on screen,
  // right-click a tree = Chop, the ground = Move (Shift queues); the order input (src/input/orders.ts) does the rest.
  // In debug mode (` toggles, or ?debug=1) any unit can be selected and the 7b-8 debug keys work (C carry, R task run,
  // digits actions, B/N/G/H/J huts, X blast, the Spiritcaller's and warriors' keys).
  if (!viewMode && !unitView) cam.leftGrabs = false;
  const debugLabel = document.createElement('div');
  debugLabel.className = 'debug-keys';
  debugLabel.textContent = 'debug keys on (` to turn off)';
  document.body.appendChild(debugLabel);
  applyFit();
  wearTribe(PLAYER_VILLAGE % 4);
  // Step 213: told of every order the player gives with the mouse or keys (never a rival's or another player's): push a listener.
  const handGave: ((cmd: Command) => void)[] = [];
  const byHand: World = Object.create(world, { issue: { value: (cmd: Command) => {
    // (Step 276: out of the match, there is nothing left to order.)
    if (world.match.isOut(PLAYER_VILLAGE)) return { tick: world.tick + 1, cmd };
    for (const f of handGave) f(cmd);
    return world.issue(cmd);
  } } });
  const orders = new OrderInput(byHand, kin, cam, trees, orderMarkers, renderer.domElement, params.get('debug') === '1' || viewMode || unitView, (on) => {
    debugLabel.style.display = on ? '' : 'none';
  });
  debugLabel.style.display = orders.debug && !viewMode && !unitView ? '' : 'none';
  if (viewMode || unitView) orders.hud.root.style.display = 'none';
  // Step 9b: building with the Kin (build bar, plot ghost, the selected Hut's ring and panel) and the settings menu.
  const hutRing = new PlacementGhost(heightField, 0.85);
  scene.add(hutRing.mesh);
  // 13a-fix: the faint ring round the building under the cursor.
  const hoverRing = new PlacementGhost(heightField, 0.35);
  scene.add(hoverRing.mesh);
  const settingsMenu = new SettingsMenu({
    busy: (on) => world.issue({ kind: 'setBusy', village: PLAYER_VILLAGE, on }),
    edge: (on) => (cam.edgeScroll = on),
    seeThrough: (on) => (seeThrough.enabled = on),
    tribeRings: (on) => (tribeRings.enabled = on),
    size: () => applyFit(),
    controls: () => openControls(),
    fullscreen: () => {
      // Full screen with the keyboard held: Chrome then passes Ctrl+1-9 to the page (in a window it keeps them).
      const kb = (navigator as unknown as { keyboard?: { lock?: (codes?: string[]) => Promise<void> } }).keyboard;
      const codes = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'KeyW', 'KeyN', 'KeyT'];
      if (document.fullscreenElement) void document.exitFullscreen();
      else void document.documentElement.requestFullscreen().then(() => kb?.lock?.(codes)).catch(() => {});
    },
  }, cam.edgeScroll);
  // Step 102: a line round people behind trees and other cover; a Watch Tower's reach.
  const seeThrough = new SeeThrough();
  seeThrough.enabled = settings.seeThrough;
  scene.add(seeThrough.mesh);
  budget.register('Units through cover', 0.1);
  // Step 108: a thin ring in the tribe's colour under everyone (settings, off by default).
  const tribeRings = new TribeRings();
  tribeRings.enabled = settings.tribeRings;
  scene.add(tribeRings.mesh);
  // Step 212: round the canoes and balloons that are chosen, or that people of yours are on the way to.
  const vesselRings = new VesselRings((x, y, z) => heightField.groundDir(x, y, z));
  scene.add(vesselRings.mesh);
  budget.register('Vessel rings', 0.05);
  budget.register('Tribe rings', 0.1);
  const towerRings = new SpellGhost((x, y, z) => heightField.groundDir(x, y, z));
  scene.add(towerRings.mesh);
  const build = new BuildInput(byHand, kin, cam, orders, ghost, hutRing, hoverRing, renderer.domElement, settingsMenu);
  build.reach = towerRings;
  // Step 196: a figure on a home: the camera goes to that person, chosen when it is yours.
  build.flyToPerson = (u) => {
    kin.selected.clear();
    if (!u.onTower) kin.selected.add(u.id); // (step 241: up on a Watch Tower only the tower chooses them)
    cam.rig.flyTo(new THREE.Vector3(u.p[0], u.p[1], u.p[2]).normalize());
  };
  // Step 133: other tribes' buildings once found; what the mouse says over the Sky Stone; the card of what was clicked.
  build.asSeen = orders.shown = shown;
  build.known = (b) => !lastSeen || !!shown.buildings.byId(b.id);
  build.siteNote = (x, y) => {
    const S = world.units.sky;
    if (!S || !skyView.over(x, y, cam.camera) || (fogMap && fogMap.at(S.p[0], S.p[1], S.p[2]) <= 0)) return '';
    return skyNote(S, PLAYER_VILLAGE, TRIBE_NAMES);
  };
  // Step 194: what a clicked person of another tribe is, floating over them (buildMode.ts marks the buildings).
  const headAt = new THREE.Vector3();
  build.seen = (b) => !lastSeen || lastSeen.isNow(b.id);
  build.extra = () => {
    const id = kin.selected.size === 1 ? [...kin.selected][0] : -1;
    const u = id >= 0 ? world.units.byId(id) : undefined;
    if (!u || u.village === PLAYER_VILLAGE || !(kin.headOf(id, headAt) ?? callers.headOf(id, headAt))) return [];
    const top = headAt.clone(), up = top.clone().normalize();
    const want: MarkWant = { key: `u${id}`, spec: personMark(u), top: top.addScaledVector(up, 0.5), base: foodSigns.foot([up.x, up.y, up.z]), r: 0.9, pinned: false };
    return [want];
  };
  // Step 194: the food a Storehouse would reach, while one is placed.
  budget.register('Food signs', 0.1);
  const foodSigns = new FoodSigns((x, y, z) => heightField.groundDir(x, y, z));
  scene.add(foodSigns.group);
  let sources: FoodSource[] | null = null;
  /** Every Food Source the player has found. */
  build.knownSources = () => world.units.food.groves.filter((g) => !fogMap || world.vision.knows(playerTribe, g.point)).map((g) => g.id);
  // The regions of the player's Storehouses, lit while a Hut or a Campfire is placed (Elliott).
  budget.register('Region glow', 0.2);
  const regionGlow = new RegionGlow(world.units.graph, (x, y, z) => heightField.groundDir(x, y, z));
  scene.add(regionGlow.mesh);
  const lightRegions = (dt: number): void => {
    const F = world.units.food, open = build.placing && F.on ? openRegions(world, PLAYER_VILLAGE, build.placeType) : [];
    regionGlow.update(open, F.region, world.terrain.version, (p) => (!fogMap || world.vision.knows(playerTribe, p)) && world.units.paths.isDry(p), dt);
  };
  /** The land a building of this type may go on, for the living border: the regions of the player's Storehouses, for lodges their area too. */
  const placingMask = new Uint8Array(world.units.graph.count);
  let placingKey = '';
  const drawBorder = (now: number): void => {
    const U = world.units, F = U.food, type = build.placeType;
    // (A Storehouse stands on Food Sources and a Watch Tower anywhere: no border.)
    const on = build.placing && !(F.on && (type === STOREHOUSE || type === TOWER));
    let key = U.zoneKey;
    if (F.on && type !== DOCK) {
      if (on) {
        const home = type === HUT || type === CAMPFIRE, kept = F.groves.filter((g) => U.keeps(PLAYER_VILLAGE, g.id)).map((g) => g.id);
        key = `${home ? 'home' : U.zoneKey}/${kept.join()}/${world.terrain.version}`;
        if (key !== placingKey) for (let p = 0; p < placingMask.length; p++) placingMask[p] = U.paths.isDry(p) && (kept.includes(F.region[p]) || (!home && U.zone[p] & (1 << PLAYER_VILLAGE))) ? 1 << PLAYER_VILLAGE : 0;
        placingKey = key;
      } else key = placingKey;
    }
    territoryBorder.update(on, U.graph, F.on && type !== DOCK ? placingMask : U.zone, PLAYER_VILLAGE, PLAYER_VILLAGE % 4, key, now);
  };
  /** Step 254: the first step of a match: with no Storehouse the nearest Food source glows until it is clicked. */
  const firstSource = (): number => (!viewMode && !unitView && world.units.food.on && world.units.population[PLAYER_VILLAGE] > 0 && !hasHeart(world, PLAYER_VILLAGE) ? nearestFree(world, build.knownSources(), world.units.villagePos(PLAYER_VILLAGE)) : 0);
  let hutAt = -1e9, hutNext = false;
  /** Step 296: what the hint for new players makes shine. */
  let hintGlow: Glow = {};
  const hutHint = (): boolean => {
    const now = performance.now();
    if (now - hutAt < 300) return hutNext;
    hutAt = now;
    const own = world.buildings.list.filter((b) => b.state !== DESTROYED && world.units.villageOfSite(b) === PLAYER_VILLAGE);
    return (hutNext = !build.placing && world.units.food.on && own.some((b) => b.type === STOREHOUSE && b.progress >= PROGRESS_FULL) && !own.some((b) => b.type === HUT));
  };
  let foodAt = 0, foodKey = '';
  const lookForFood = (): void => {
    const F = world.units.food, placing = build.placing && isStore(build.placeType) && F.on, taking = build.taking;
    // (Four times a second is enough while nothing changes under the mouse.)
    const now = performance.now(), key = `${placing}:${taking}:${build.source}`;
    if (key === foodKey && now - foodAt < 250) return;
    foodKey = key;
    foodAt = now;
    const first = placing || build.source || build.placing ? 0 : firstSource();
    if (!placing && !first) {
      sources = null;
      return;
    }
    sources = [];
    for (const id of placing ? build.knownSources() : [first]) {
      if (world.units.holder(id)) continue;
      const g = F.grove(id);
      if (g) sources.push({ id: `g${id}`, p: g.p, food: -1, herd: false, near: id === taking || id === first });
    }
  };
  // Steps 296, 297: hints for new players, in the world (ui/hints.ts), anew in every match. ?hints=1: also when switched off, and for the tools; 0: none.
  budget.register('Hints', 0.05);
  const askHints = params.get('hints'), hintsOn = matchMode && !spellTestOn && askHints !== '0' && (askHints === '1' || !navigator.webdriver);
  const hintsKnown = new Set<string>();
  const guide = new HintGuide((id) => hintsKnown.has(id), (id) => hintsKnown.add(id));
  let hintsOff = false;
  const hintView = new HintView({
    close: () => { guide.dismiss(); hintAt = 0; },
    off: () => { hintsOff = true; hintAt = 0; switchHints(false); alerts.tell('Hints are off. Settings (Esc) brings them back', world.units.villagePos(PLAYER_VILLAGE), performance.now() / 1000); },
    fly: (p) => cam.rig.flyTo(p.clone().normalize()),
  });
  if (hintsOn) handGave.push((cmd) => guide.gave(cmd));
  let hintAt = 0, hintSeen: HintFacts | null = null, viewWas: { up: THREE.Vector3; alt: number; ahead: THREE.Vector3 } | null = null, viewMoved = false;
  let hintUp = '', hintStand: Stand | null = null;
  const updateHints = (now: number): void => {
    const dt = (now - hintAt) / 1000;
    if (!hintsOn || dt < 0.5) return;
    hintAt = now;
    if (settings.hints) hintsOff = false;
    const M = world.match, on = (settings.hints || (askHints === '1' && !hintsOff)) && M.on && !M.isOut(PLAYER_VILLAGE) && !loading.shown && !net?.replaying;
    if (on && matchRate() > 0) {
      viewWas ??= { up: cam.rig.up.clone(), alt: cam.rig.altitude, ahead: cam.rig.forward.clone() };
      viewMoved ||= viewWas.up.angleTo(cam.rig.up) * PLANET_RADIUS > 8 || Math.abs(cam.rig.altitude / viewWas.alt - 1) > 0.15 || viewWas.ahead.angleTo(cam.rig.forward) > 0.3;
      hintSeen = hintFacts(world, PLAYER_VILLAGE, {
        moved: viewMoved, knows: (p) => !fogMap || world.vision.knows(PLAYER_VILLAGE % 4, p), buildings: shown.buildings.list, wants: (id) => !hintsKnown.has(id),
        near: cam.rig.up.toArray(), stays: hintStand && 'who' in hintStand ? hintStand.who : 0,
      });
      guide.update(hintSeen, Math.min(dt, 1));
    }
    const h = on ? guide.now : null, f = hintSeen;
    // (One just followed stays where it was while it goes. Open land is looked for once, when its hint comes.)
    if (h && f && !(guide.followed && hintUp === h.id)) {
      let s = h.stands(f);
      if (s && 'room' in s) {
        if (hintUp !== h.id) {
          const p = openLand(world, PLAYER_VILLAGE, s.room, cam.rig.up.toArray());
          s = p && { p, up: 5 };
        } else s = hintStand;
      }
      hintStand = s ?? atHome(f);
      hintUp = h.id;
    } else if (!h) {
      hintStand = null;
      hintUp = '';
    }
    hintGlow = (h && f && !guide.followed && h.glow?.(f)) || {};
    spellInput.bar.lead(hintGlow.spell ?? -1);
    hintView.set(h, guide.followed);
  };
  /** Per frame: where the hint floats now. */
  const hintPoint = new THREE.Vector3(), hintUpDir = new THREE.Vector3();
  const placeHint = (): void => {
    const s = hintStand;
    let at: THREE.Vector3 | null = null;
    if (s && 'who' in s) {
      at = kin.headOf(s.who, hintPoint) ?? callers.headOf(s.who, hintPoint);
      at?.addScaledVector(hintUpDir.copy(at).normalize(), 1.3);
    } else if (s && 'p' in s) at = foodSigns.foot(s.p, hintPoint).addScaledVector(hintUpDir.copy(hintPoint).normalize(), s.up);
    // It steps back while a building under it is read, or while the player aims at the land.
    const near = !!at && !(s && 'who' in s) && build.wants.some((w) => w.base.distanceTo(at) < 16);
    hintView.place(at, cam.camera, cam.rig.up, near, build.placing || orders.mode !== null);
  };
  const secretCards = new SecretCards(world, TRIBE_MARK);
  if (viewMode || unitView) secretCards.el.style.display = 'none';
  const updateInspect = (): void => {
    secretCards.update(PLAYER_VILLAGE % 4);
    const id = kin.selected.size === 1 ? [...kin.selected][0] : -1;
    const u = id >= 0 ? world.units.byId(id) : undefined;
    if (orders.debug || viewMode || unitView || !u || u.village === PLAYER_VILLAGE) return;
    // Dead, gone indoors or into the fog: it is let go.
    if (u.state === DEAD || u.state === DROWNED || u.inside || kin.hidden.has(id) || callers.hidden.has(id)) kin.selected.delete(id);
  };
  /** Step 219: a place the player's tribe has seen. */
  const found = (o: { readonly point: number } | null | undefined): boolean => !!o && (!fogMap || world.vision.knows(playerTribe, o.point));
  /** Step 219: what is lit, burns or moves shows only where the tribe sees now. */
  const inSight = (o: { x: number; y: number; z: number }): boolean => !fogMap || fogMap.at(o.x, o.y, o.z) > 0.9;
  spellSight.sees = inSight;
  const inFront = (x: number, y: number, t: number): boolean => {
    if (build.buildingAt(x, y) && build.hitT < t) return false;
    const g = cam.screenToGround(x, y);
    return !g || g.distanceTo(cam.camera.position) > t - 4;
  };
  /** Step 217: those of these people who stand in front of the Watcher Head under a screen point (all of them, with none there). */
  const beforeHead = <T extends { id: number }>(pts: T[], x: number, y: number): T[] => {
    const t = build.hoverPlace.startsWith('w') ? headView.stoneAt(x, y, cam.camera) : null;
    if (t === null) return pts;
    return pts.filter((p) => { const u = world.units.byId(p.id); return !u || foodSigns.foot(u.p).distanceTo(cam.camera.position) < t; });
  };
  orders.hooks = {
    hut: () => (build.placing && build.placeType === HUT ? build.stop() : build.startHut()),
    lodge: (t: number) => (build.placing && build.placeType === t ? build.stop() : build.startHut(t)),
    placeType: () => build.placeType,
    // Step 254: the next step of a new settlement: once a Storehouse stands and the tribe has no home at all, the Hut's stone glows.
    hint: () => (hutHint() ? HUT : -1),
    lead: () => hintGlow,
    settings: () => settingsMenu.show(!settingsMenu.open),
    siteAt: build.siteAt,
    placing: () => build.placing,
    barOpen: () => build.barOpen,
    doing: (u: Unit) => {
      // Step 16a: sitting in a vessel; making one.
      if (u.vessel) {
        const v = world.units.vessels.byId(u.vessel);
        const kind = v?.kind === 1 ? 'balloon' : 'canoe';
        return v && v.kind === 1 && !v.grounded ? `In a balloon, ${Math.round(world.units.altOf(u) / 100)} m up` : `In a ${kind}`;
      }
      if (u.craft) {
        const b = world.units.building(u.craft);
        return u.craftT > 0 ? `Making a ${b?.type === 10 ? 'balloon' : 'canoe'}` : `Going to make a ${b?.type === 10 ? 'balloon' : 'canoe'}`;
      }
      if (u.board) return 'Going to climb in';
      const b = world.units.building(u.order === ORDER_TRAIN ? u.lodge : u.site);
      return kinDoing(u, siteName(b?.type ?? HUT), !!b && !world.units.siteOpen(b) && world.units.repairable(b), world.units.staff.has(u.id));
    },
    lodgeAt: (x: number, y: number) => build.lodgeAt(x, y),
    towerAt: (x: number, y: number) => build.towerAt(x, y),
    homeAt: (x: number, y: number) => {
      const b = build.homeAt(x, y);
      return b && { id: b.id, beds: world.units.capOf(b) };
    },
    lodgeName: (type: number) => siteName(type).replace(/^the/, 'The'),
    circleAt: (x: number, y: number) => build.circleAt(x, y),
    fireAt: (x: number, y: number) => build.fireAt(x, y),
    hoverOrder: () => build.hoverOrder,
    store: () => build.store(),
    treeKnown: (k: number) => !lastSeen?.unknownTree[k],
    explored: (point: number) => !fogMap || world.vision.knows(PLAYER_VILLAGE % 4, point),
    seen: (point: number) => !fogMap || world.vision.sees(PLAYER_VILLAGE % 4, point),
    hoverOwn: () => build.hoverVessel > 0 || !!build.hoverPlace || (!!build.hover && world.units.villageOfSite(build.hover) === PLAYER_VILLAGE && isKinMade(build.hover)),
    // Step 11a.
    anyBuildingAt: (x: number, y: number) => build.buildingAt(x, y),
    points: () => [...kin.screenPositions(cam.camera, innerWidth, innerHeight), ...callers.screenPositions(cam.camera, innerWidth, innerHeight)],
    // Step 212: one the player sees now, with no building or hill in front of it.
    vesselAt: (x: number, y: number) => {
      const hit = vesselView.vesselAt(x, y, cam.camera, (id) => {
        const v = world.units.vessels.byId(id);
        return !!v && v.gone < 0 && (!fogMap || v.village === PLAYER_VILLAGE || world.vision.sees(PLAYER_VILLAGE % 4, v.point));
      });
      if (!hit) return 0;
      if (build.buildingAt(x, y) && build.hitT < hit.t) return 0;
      const g = cam.screenToGround(x, y);
      return g && g.distanceTo(cam.camera.position) < hit.t - 3 ? 0 : hit.id;
    },
    yardAt: (x: number, y: number) => build.yardAt(x, y),
    // Step 217: once the player has found them, with no building or hill in front.
    headAt: (x: number, y: number) => {
      const pool = spiritSprings.springAt(x, y, cam.camera);
      if (pool && found(world.units.springs.list[pool.id]) && inFront(x, y, pool.t)) return SPRING_ID + pool.id;
      const hit = headView.headAt(x, y, cam.camera);
      return hit && found(world.units.heads.list[hit.id]) && inFront(x, y, hit.t) ? hit.id : -1;
    },
    hallAt: (x: number, y: number) => {
      const H = world.units.hall, t = hallView.hallAt(x, y, cam.camera);
      return t !== null && found(H) && inFront(x, y, t);
    },
    skyAt: (x: number, y: number) => !!skyView?.stoneAt(x, y, cam.camera) && found(world.units.sky),
  };
  // Step 194: what floats over the world: words over what the mouse rests on, food and wood over every Storehouse.
  budget.register('World marks', 0.4);
  const marks = new WorldMarks((_key, id) => build.act(id));
  const stock = new StockSigns();
  const signs: StockSign[] = [];
  // Step 216: what the trade routes carry, and which homes lack a fire or a Storehouse (looked at twice a second).
  const trade = (build.trade = new TradeWatch());
  let needs: { id: string; dir: readonly number[]; icons: string[] }[] = [], needsAt = -1e9;
  const signAt = new Map<string, THREE.Vector3>();
  const signPos = (id: string, p: readonly number[], up: number): THREE.Vector3 => {
    const v = signAt.get(id) ?? new THREE.Vector3();
    signAt.set(id, v);
    foodSigns.foot(p, v);
    return v.addScaledVector(headAt.copy(v).normalize(), up);
  };
  // Step 234: the faces over a chosen Shade, and the masks over the player's own disguised ones.
  orders.rivalTribes = () => {
    const M = world.match, sides = M.sides.length ? M.sides.filter((_, k) => M.outAt[k] < 0) : others.filter(plays);
    return [...new Set(sides.filter((v) => v !== PLAYER_VILLAGE).map((v) => v % 4))].filter((t) => t !== PLAYER_VILLAGE % 4).sort();
  };
  const disguiseUi = new DisguiseUi({
    units: () => world.units.list, chosen: () => kin.selected, get me() { return PLAYER_VILLAGE; }, may: (u) => world.units.mayDisguise(u),
    rivals: () => orders.rivalTribes(), headOf: (id, out) => kin.headOf(id, out), wear: (us, tribe) => orders.wear(us, tribe), scout: (us, on) => orders.autoScout(us, on),
  }, TRIBE_DYES);
  const homeCall = new HomeCall({
    units: () => world.units.list, chosen: () => kin.selected, get me() { return PLAYER_VILLAGE; }, idle: (u) => world.units.idles(u),
    headOf: (id, out) => kin.headOf(id, out), send: () => orders.life(),
  });
  const updateMarks = (dt: number): void => {
    marks.update(build.wants, dt, cam.camera);
    disguiseUi.update(cam.camera, build.placing || orders.debug || orders.mode !== null);
    homeCall.update(cam.camera, build.placing || orders.debug || orders.mode !== null);
    headView.told = (id) => marks.shows(`w${id}`);
    signs.length = 0;
    const F = world.units.food;
    // Only what wants something: homes whose region was lost, traders under attack, a route that is cut.
    trade.update(world, PLAYER_VILLAGE);
    for (const r of F.routes.values()) {
      if (r.village !== PLAYER_VILLAGE) continue;
      const g = F.grove(r.from), raided = trade.raided(world, r), by = world.units.holder(r.from);
      if (g && by && (raided || r.cut)) signs.push({ id: `t${r.id}`, at: signPos(`t${r.id}`, g.p, 9), food: null, wood: null, off: marks.shows(`b${by.id}`), kind: 'raid', note: raided ? 'Traders under attack' : 'Trade route cut' });
    }
    const nowS = performance.now() / 1000;
    if (nowS - needsAt > 0.5) {
      needsAt = nowS;
      needs = homesLost(world, PLAYER_VILLAGE).map((b) => ({ id: `b${b.id}`, dir: hutFrame(b).dir, icons: [ICON_NO_FOOD] }));
    }
    for (const q of needs) signs.push({ id: `n${q.id}`, at: signPos(`n${q.id}`, q.dir, 5), food: null, wood: null, off: marks.shows(q.id), kind: 'need', icons: q.icons });
    for (const q of sources ?? []) signs.push({ id: q.id, at: signPos(q.id, q.p, q.herd ? 4 : 5.2), food: null, wood: null, off: marks.shows(`g${firstSource()}`), kind: q.near ? 'near' : 'far', note: build.placing ? 'Food Source' : 'Click this Food Source' });
    stock.update(signs, cam.camera);
    if (hintsOn) placeHint();
  };
  // Step 11a: the under-attack ping at the screen's edge.
  const combatUi = new CombatOverlay({
    units: () => world.units.list,
    buildings: () => world.buildings.list,
    headOf: (id, out) => kin.headOf(id, out) ?? callers.headOf(id, out),
    buildingTop: (b, out) => {
      const d = hutFrame(b).dir;
      out.set(d[0], d[1], d[2]).normalize();
      return out.multiplyScalar(R + heightField.groundDir(out.x, out.y, out.z) + (b.type === HUT ? 4.2 : 5.5));
    },
    villageOf: (b) => world.units.villageOfSite(b),
    player: () => PLAYER_VILLAGE,
    tick: () => world.tick,
    buildingHurt: () => world.units.buildingHurt,
  });
  if (viewMode || unitView) combatUi.canvas.style.display = 'none';
  // Step 17b: unit markers and building badges for reading the map at any zoom; the enemy Spiritcaller always marked.
  budget.register('Map markers', 0.5);
  // Step 22 (Elliott): what the mouse is over gets a line round its own shape: a person (body under the cursor) or else
  // a building (its pick box). White for your own and for neutral things, the tribe's dye for another tribe's (a
  // disguised Shade: the tribe it poses as). Enemy buildings in the fog are not outlined. Picked every other frame.
  budget.register('Hover outline', 0.15);
  // Step 182 (Elliott): and what can be gathered: trees, food groves, herds, goods on the ground, with a golden line.
  const hoverShape = new HoverShape();
  scene.add(hoverShape.group);
  /** Trees further off than this get none: a line would run after the mouse through the woods (m). */
  const TREE_LINE_M = 160;
  const treeAtM = new THREE.Vector3();
  const dyeLin = TRIBE_DYES.map((h) => new THREE.Color(h));
  let hoverFrame = 0;
  const hoverOutline = (): void => {
    if (hoverFrame++ % 2) return;
    let unitId = -1, isCaller = false, bId = -1, tribe = -1, vId = 0;
    if (pointerIn && pointer.x >= 0 && !placing && !build.placing) {
      const x = pointer.x, y = pointer.y;
      let bd = Infinity;
      for (const [list, caller] of [[kin.screenPositions(cam.camera, innerWidth, innerHeight), false], [callers.screenPositions(cam.camera, innerWidth, innerHeight), true]] as const)
        for (const p of beforeHead(list.filter((q) => onBody(q, x, y)), x, y)) {
          const d = (p.x - x) ** 2 + (p.y - y) ** 2;
          if (d < bd) { bd = d; unitId = p.id; isCaller = caller; }
        }
      // Step 212: a canoe or balloon, with whoever sits in it.
      vId = build.hoverVessel;
      const vs = vId ? world.units.vessels.byId(vId) : undefined;
      if (vs && unitId >= 0 && world.units.byId(unitId)?.vessel !== vId) vId = 0;
      if (vs && vId) {
        unitId = -1;
        isCaller = false;
        tribe = vs.village % 4;
      } else if (unitId >= 0) {
        const u = world.units.byId(unitId);
        if (!u || u.role === ROLE_WANDERER) tribe = -1;
        else if (isCaller) tribe = u.tribe;
        else { const t = kin.drawnTribe(unitId); tribe = t >= 0 ? t : u.tribe; }
        if (u && u.village === PLAYER_VILLAGE) tribe = playerTribe;
      } else {
        const b = build.hover ?? build.buildingAt(x, y);
        if (b && b.state !== DESTROYED) {
          const v = world.units.villageOfSite(b);
          bId = b.id;
          tribe = v < 0 ? -1 : v === PLAYER_VILLAGE ? playerTribe : v % 4;
        }
      }
    }
    kin.hoverId = isCaller ? -1 : unitId;
    callers.hoverId = isCaller ? unitId : -1;
    huts.hoverKey = vId ? -1000000 - vId : bId;
    const T = unitId < 0 && bId < 0 && !vId && pointerIn && pointer.x >= 0 && !placing && !build.placing ? build.hoverThing : null;
    let shape: HoverTarget | null = groveView.hover(T?.grove ?? null);
    if (!shape && T && T.tree >= 0) {
      const t = treeTarget(trees, T.tree);
      if (t && treeAtM.setFromMatrixPosition(t.m).distanceTo(cam.camera.position) < TREE_LINE_M) shape = t;
    }
    // Step 217: a Watcher Head or the Hall.
    if (!shape && unitId < 0 && build.hoverPlace) {
      const no = Number(build.hoverPlace.slice(1));
      shape = build.hoverPlace === 'hall' ? hallView.target() : no >= SPRING_ID ? spiritSprings.target(no - SPRING_ID) : headView.target(no);
    }
    if (!shape && T?.heap) shape = logsTarget(T.heap, world.woods.ground, (x, y, z) => heightField.groundDir(x, y, z));
    hoverShape.show(shape);
    herdView.hoverId = T?.grove?.id ?? -1;
    const thing = !!shape || !!T?.heap || !!T?.grove;
    const on = unitId >= 0 || bId >= 0 || vId > 0 || thing;
    outlineU.on.value = on ? 1 : 0;
    if (on) {
      // Linear colour before the tone curve: divided by the exposure so the line reads the same by day and night.
      const k = 1 / Math.max(0.5, renderer.toneMappingExposure);
      if (thing || (vId && build.canBoard)) outlineU.color.value.set(2.6 * k, 1.15 * k, 0.06 * k);
      else if (tribe < 0 || tribe === playerTribe) outlineU.color.value.set(1.9 * k, 1.85 * k, 1.75 * k);
      else { const c = dyeLin[tribe % dyeLin.length]; outlineU.color.value.set(c.r * 3 * k, c.g * 3 * k, c.b * 3 * k); }
      outlineU.width.value = Math.max(1.5, Math.min(3, renderer.getPixelRatio() * 1.6));
    }
  };
  const markerTop = new THREE.Vector3();
  // Step 209: the Wanderers' camps, where the player has seen them.
  const campMemory = new HerdMemory();
  let campTick = -1;
  const lookForCamps = (): void => {
    if (campTick === world.tick || !world.wild.level) return;
    campTick = world.tick;
    campsSeen(campMemory, world.wild.bands, quickUnit, (p) => !fogMap || world.vision.sees(playerTribe, p));
  };
  /** The Sky Stone, while it lies there whole and once its ground has been seen. */
  const skyFound = (): readonly number[] | null => {
    const S = world.units.sky;
    return S && S.hatchedAt < 0 && (!fogMap || world.vision.knows(playerTribe, S.point)) ? S.p : null;
  };
  // Step 246: what the player's scouting Shades come across: enemies stay marked where they were last seen, and finds are told.
  const scoutFinds = new ScoutFinds();
  const lookForFinds = (now: number): void => {
    const t = PLAYER_VILLAGE % 4, U = world.units, sees = (p: number): boolean => !fogMap || world.vision.sees(t, p), knows = (p: number): boolean => !fogMap || world.vision.knows(t, p);
    const foes: Foe[] = [], scouts: (readonly number[])[] = [];
    for (const u of U.list) {
      if (u.state !== ALIVE) continue;
      if (u.village === PLAYER_VILLAGE) {
        if (u.scout) scouts.push(u.p);
        continue;
      }
      // (A Shade disguised as one of the player's own is taken for one, any other for the Kin it plays.)
      if (u.role === ROLE_WANDERER || u.inside || u.disguisedAs === t || !sees(u.point) || U.hiddenFrom(u, t)) continue;
      const masked = u.disguisedAs >= 0;
      foes.push({ id: u.id, p: u.p, point: u.point, tribe: masked ? u.disguisedAs : u.tribe, role: masked || u.type === CALLER ? 0 : u.role, caller: u.type === CALLER });
    }
    const things: Thing[] = [];
    for (const o of U.food.groves) if (knows(o.point)) things.push({ key: `g${o.id}`, p: o.p, what: 'food' });
    lookForCamps();
    for (const [id, c] of campMemory.sights) things.push({ key: `c${id}`, p: c.p, what: 'camp' });
    const stone = skyFound();
    if (stone) things.push({ key: 'sky', p: stone, what: 'sky' });
    for (const s of U.springs.list) if (knows(s.point)) things.push({ key: `s${s.id}`, p: s.p, what: 'spring' });
    const met = new Set<number>();
    for (const b of shown.buildings.list) {
      const v = U.villageOfSite(b);
      if (v < 0 || v === PLAYER_VILLAGE || b.destroyedTick >= 0) continue;
      const g = U.graph, k = g.idOf[b.face][pointIndex(b.i, b.j)] * 3, p = [g.pos[k], g.pos[k + 1], g.pos[k + 2]];
      met.add(v);
      things.push({ key: `b${b.id}`, p, what: rivalsMet.has(v) ? 'building' : `village:${v % 4}` });
    }
    const far = (a: readonly number[], b: readonly number[]): number => (Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / unitsFromCm(10000)) * 100;
    for (const n of scoutFinds.update(world.tick, scouts, foes, things, sees, far)) alerts.tell(findText(n.what, TRIBE_NAMES), n.p, now);
    for (const v of met) rivalsMet.add(v);
  };
  /** Rival villages of which some building is known. */
  const rivalsMet = new Set<number>();
  let findsTick = -1;
  const markedIds = (): Set<number> => new Set(world.units.marks.flatMap((m) => (m.tribe === PLAYER_VILLAGE % 4 ? m.ids : [])));
  // (Everyone by id, made once a tick: the markers ask for each person every frame, and byId walks the whole list.)
  const unitOf = new Map<number, (typeof world.units.list)[number]>();
  let unitOfTick = -1;
  const quickUnit = (id: number): (typeof world.units.list)[number] | undefined => {
    if (unitOfTick !== world.tick || unitOf.size !== world.units.list.length) {
      unitOfTick = world.tick;
      unitOf.clear();
      for (const u of world.units.list) unitOf.set(u.id, u);
    }
    return unitOf.get(id);
  };
  const mapMarkers = new MapMarkers({
    people: () => kin.screenPositions(cam.camera, innerWidth, innerHeight),
    callers: () => callers.screenPositions(cam.camera, innerWidth, innerHeight),
    look: (id) => {
      const u = quickUnit(id);
      // (Step 258: the dead bear no mark: her crest hung over the spot for as long as she was away.)
      if (!u || (u.state !== ALIVE && u.state !== DOWN)) return null;
      const mine = u.village === PLAYER_VILLAGE;
      if (u.role === ROLE_WANDERER) return { tribe: -1, role: 0, mine: false, caller: false };
      // A disguised enemy Shade shows as a Kin of the tribe it imitates (until selected).
      if (u.role === ROLE_SHADE && u.disguisedAs >= 0 && !mine && !kin.selected.has(u.id)) return { tribe: u.disguisedAs, role: 0, mine: u.disguisedAs === PLAYER_VILLAGE % 4, caller: false };
      return { tribe: u.tribe, role: u.type === CALLER ? 0 : u.role, mine, caller: u.type === CALLER };
    },
    selected: () => kin.selected,
    marked: (each) => {
      for (const id of markedIds()) {
        const u = world.units.byId(id);
        if (!u || (u.state !== ALIVE && u.state !== DOWN)) continue;
        markerTop.set(u.p[0], u.p[1], u.p[2]).normalize();
        markerTop.multiplyScalar(R + heightField.groundDir(markerTop.x, markerTop.y, markerTop.z) + 0.9);
        each(id, markerTop, !kin.hidden.has(id) && !callers.hidden.has(id));
      }
    },
    sightings: (each) => {
      for (const s of scoutFinds.sightings) {
        markerTop.set(s.p[0], s.p[1], s.p[2]).normalize();
        markerTop.multiplyScalar(R + heightField.groundDir(markerTop.x, markerTop.y, markerTop.z) + 0.9);
        each(markerTop, s);
      }
    },
    buildings: (each) => {
      const tribe = PLAYER_VILLAGE % 4;
      for (const b of shown.buildings.list) {
        if (b.state === 4 || b.progress <= 0) continue;
        const v = world.units.villageOfSite(b);
        const d = hutFrame(b).dir;
        markerTop.set(d[0], d[1], d[2]).normalize();
        markerTop.multiplyScalar(R + heightField.groundDir(markerTop.x, markerTop.y, markerTop.z) + (b.type === HUT ? 4.6 : isLookout(b.type) ? 9 : 6));
        each(markerTop, v < 0 ? -1 : v % 4, b.type, b.progress >= PROGRESS_FULL, v === PLAYER_VILLAGE);
      }
      // Step 144: the groves found (the mark after the buildings').
      const thing = (p: readonly number[], up: number, type: number, lost = false, of = -1): void => {
        markerTop.set(p[0], p[1], p[2]).normalize();
        markerTop.multiplyScalar(R + heightField.groundDir(markerTop.x, markerTop.y, markerTop.z) + up);
        each(markerTop, of < 0 ? -1 : of % 4, type, true, true, lost);
      };
      for (const o of world.units.food.groves) if (!fogMap || world.vision.knows(tribe, o.point)) { if (!storeOn(o)) thing(o.p, 4.5, MARK_FOOD + o.kind); };
      // Step 182: goods on the ground, herds where they were last seen, the Sky Stone.
      for (const o of shown.units.food.heaps) thing(o.p, 1.5, MARK_GOODS, !!fogMap && !world.vision.sees(tribe, o.point));
      lookForCamps();
      for (const c of campMemory.sights.values()) thing(c.p, 4, MARK_CAMP, !c.now);
      const stone = skyFound();
      if (stone) thing(stone, 5, MARK_SKY);
      // Step 280: the Spirit Springs, in the colour of whoever held them when last seen.
      for (const s of world.units.springs.list) if (!fogMap || world.vision.knows(tribe, s.point)) thing(s.p, 5, MARK_SPRING, false, spiritSprings.holderShown(s.id));
    },
  });
  if (viewMode || unitView) mapMarkers.canvas.style.display = 'none';
  // Step 12a: casting (the spell bar, aiming, the ghosts) and how the spells look.
  const spellGhost = new SpellGhost((x, y, z) => heightField.groundDir(x, y, z));
  scene.add(spellGhost.mesh);
  scene.add(spellGhost.land.group);
  const spellInput = new SpellInput(world, cam, kin.selected, spellGhost, orders.hud, () => orders.debug, (x, y) => orders.enemyAt(x, y));
  if (viewMode || unitView) for (const e of [orders.hud.column, orders.banners.el, marks.el, stock.el]) e.style.display = 'none';
  // Spell book, batch 0: the Spell Test Range panel and its setup (?spelltest=1).
  const spellTest = spellTestOn
    ? new SpellTestRange({
        world,
        villageDir: (v) => villageDir(v).toArray() as V3,
        centreGround: () => cam.screenToGround(innerWidth / 2, innerHeight / 2),
        setView: (dir, toward, altitude) => cam.setView({ dir, toward, altitude }),
        select: (ids) => {
          kin.selected.clear();
          for (const id of ids) kin.selected.add(id);
        },
        setSpeed: (n) => {
          simSpeed = n;
        },
        placeLodges: (v, types) => {
          // Finished lodges round the village (plots ring by ring, 9 cells apart from each other and its buildings).
          const c = world.terrain.villages[v];
          const taken = world.buildings.list.map((b) => ({ i: b.i, j: b.j }));
          for (const type of types) {
            let done = false;
            for (let ring = 6; ring <= 30 && !done; ring++)
              for (let a = 0; a < 8 * ring && !done; a++) {
                const side = Math.trunc(a / (2 * ring)), k = a % (2 * ring);
                const [di, dj] = side === 0 ? [ring, -ring + k] : side === 1 ? [ring - k, ring] : side === 2 ? [-ring, ring - k] : [-ring + k, -ring];
                const pi = c.i + di, pj = c.j + dj;
                if (taken.some((p) => Math.max(Math.abs(p.i - pi), Math.abs(p.j - pj)) < 7)) continue;
                const facing = (((Math.round(Math.atan2(-dj, -di) / (Math.PI / 4)) % 8) + 8) % 8);
                if (world.units.canPlaceHut(v, c.face, pi, pj, facing, type) !== 'ok') continue;
                if (world.buildings.check(c.face, pi, pj, facing, false, type).result !== 'ok') continue;
                world.issue({ kind: 'place', face: c.face, i: pi, j: pj, facing, progress: 1000, type });
                taken.push({ i: pi, j: pj });
                done = true;
              }
          }
        },
        aim: (s) => spellInput.aim(s),
        openPageOf: (s) => spellInput.bar.open(SPELLS[s].page),
        bare: spellShopOn || arenaOn || weatherTestOn,
      }, PLANET_RADIUS)
    : null;
  const spellShop = spellShopOn && spellTest
    ? new SpellShop({
        world,
        stand: spellTest.stand,
        rival: spellTest.rival,
        setView: (dir, toward, altitude) => cam.setView({ dir, toward, altitude }),
        select: (ids) => {
          kin.selected.clear();
          for (const id of ids) kin.selected.add(id);
        },
        setSpeed: (n) => {
          simSpeed = n;
        },
        openPageOf: (s) => spellInput.bar.open(SPELLS[s].page),
      }, PLANET_RADIUS)
    : null;
  if (spellShop && spellTest) spellTest.el.style.display = 'none';
  const duel = arenaOn && spellTest && params.has('duel')
    ? new Duel({
        world,
        stand: spellTest.stand,
        villageDirs: () => Array.from({ length: world.terrain.villages.length }, (_, i) => villageDir(i).toArray() as V3),
        ground: (d) => heightField.groundDir(d[0], d[1], d[2]),
        setView: (dir, toward, altitude) => cam.setView({ dir, toward, altitude }),
        blow: (id) => kin.blowDrawn(id) || callers.blowDrawn(id),
        strike: (a, b) => kin.strikeInfo(a, b),
        hold: (h) => { callers.held = h as typeof callers.held; },
      }, PLANET_RADIUS, renderer.domElement, params.get('duel') ?? '')
    : null;
  const arena = arenaOn && spellTest && !duel
    ? new Arena({
        world,
        stand: spellTest.stand,
        villageDirs: () => Array.from({ length: world.terrain.villages.length }, (_, i) => villageDir(i).toArray() as V3),
        ground: (d) => heightField.groundDir(d[0], d[1], d[2]),
        setView: (dir, toward, altitude) => cam.setView({ dir, toward, altitude }),
        setSpeed: (n) => {
          simSpeed = n;
        },
      }, PLANET_RADIUS)
    : null;
  if ((arena || duel) && spellTest) spellTest.el.style.display = 'none';
  const weatherTest = weatherTestOn && spellTest
    ? new WeatherTest({
        terrain: world.terrain,
        home,
        wind: WIND.toArray() as V3,
        setView: (dir, toward, altitude) => cam.setView({ dir, toward, altitude }),
        // The hour asked for at a place: the whole sky is turned until it is that late there, then held (or let run).
        setHour: (dir, hour, run) => {
          const F = skyRun.frame;
          setClock(F ? day.hour + hour - localHour(F, frameSun(F, day.hour), dir) : hour, run ? 1 : 0);
        },
        bring: (dir) => {
          const her = world.units.list.find((u) => u.type === CALLER && u.village === 0 && u.state === ALIVE);
          if (her) world.issue({ kind: 'warp', ids: [her.id], target: dir.map((x) => Math.round(x * SPHERE_UNITS)) as V3 });
        },
        pin: (f) => world.issue(f ? { kind: 'weatherPin', at: f.dir.map((x) => Math.round(x * SPHERE_UNITS)) as V3, radiusM: f.radiusM, storm: f.storm } : { kind: 'weatherPin' }),
      })
    : null;
  if (weatherTest && spellTest) spellTest.el.style.display = 'none';
  // Step 100: the weather: the fronts over the planet now, for the lights, the wind, the minimap and the badge.
  budget.register('Weather', 0.3);
  const frontsNow: FrontNow[] = [], frontsSoon: FrontNow[] = [];
  let windSet = false;
  // Step 101: clouds and rain. (With the weather Off none of it is made or drawn; Lowest has no clouds.)
  if (weatherTest && !gfx.simple) post.addClouds(atmosphere, seeThrough.over, groundCube);
  const heightAt = (x: number, y: number, z: number): number => heightField.groundDir(x, y, z);
  const rainView = new RainView(heightAt, groundCube), snowView = new SnowView(heightAt, groundCube), sandView = new SandView(heightAt, groundCube);
  /** Frostmoor's blizzard: snow streaming over the ground. */
  const driftView = kindMap?.hasTundra ? new SandView(heightAt, groundCube, 'snow') : null;
  const kindAtDir = { face: 0, s: 0, t: 0 }, spotDir = [0, 0, 0];
  const awayFromHomes = (d: THREE.Vector3): boolean => siteDirs.every((v) => (d.x * v[0] + d.y * v[1] + d.z * v[2]) / Math.hypot(v[0], v[1], v[2]) < Math.cos(48 / R));
  const puffView = new PuffView({
    ground: heightAt,
    jungle: (d) => { const q = dirToFace(d.x, d.y, d.z, kindAtDir); return kindMap ? kindMap.jungleAt(q.face, q.s, q.t) : 0; },
    desert: (d) => { const q = dirToFace(d.x, d.y, d.z, kindAtDir); return kindMap && awayFromHomes(d) ? kindMap.desertAt(q.face, q.s, q.t) : 0; },
  });
  // Step 156: thunderstorms: lightning (never near anyone: it must not look like a Sky Spear) and the rainbow after.
  const stormView = new StormView({
    ground: heightAt,
    taken: (d, m) => {
      const far = Math.cos(m / R) * SPHERE_UNITS, at = (p: readonly number[]): boolean => d.x * p[0] + d.y * p[1] + d.z * p[2] > far;
      return world.units.list.some((u) => at(u.p)) || world.buildings.list.some((b) => at(world.units.info(b).c));
    },
    rain: (d) => weatherShare(d.toArray(spotDir)).rain,
  }, groundCube);
  if (driftView) scene.add(driftView.mesh);
  scene.add(rainView.group, snowView.mesh, sandView.mesh, puffView.group, stormView.group);
  // Step 110: the wave-2 terrains' own, each made only on a planet that has the terrain.
  const ashView = kindMap?.hasAsh ? new SnowView(heightAt, groundCube, 'ash') : null, sparkView = kindMap?.hasAsh ? new SparkView(heightAt, groundCube) : null;
  const leafView = kindMap?.hasEmber ? new LeafView(heightAt, groundCube) : null;
  const peakView = kindMap?.hasStone ? new PeakCloudView({ ground: heightAt, stone: (d) => { const q = dirToFace(d.x, d.y, d.z, kindAtDir); return kindMap.stoneAt(q.face, q.s, q.t); } }, groundCube) : null;
  const hailView = kindMap?.hasStone ? new HailView(heightAt, groundCube) : null;
  for (const v of [ashView, sparkView, leafView, peakView, hailView]) if (v) scene.add(v.mesh);
  /** What weather a place gets (weatherKinds.ts): rain, snow or sand by its terrain and height. */
  const weatherShare = (d: readonly number[]): Share => {
    const q = dirToFace(d[0], d[1], d[2], kindAtDir), l = Math.hypot(d[0], d[1], d[2]);
    return shareOf(weightsAt(kindMap, q.face, q.s, q.t), heightField.groundDir(d[0] / l, d[1] / l, d[2] / l));
  };
  /** What the land a front is over now does to its cloud: broken over woods and savanna, thin over desert. */
  const overLand = (f: FrontNow, here: Share): void => {
    const side = [f.way[1] * f.dir[2] - f.way[2] * f.dir[1], f.way[2] * f.dir[0] - f.way[0] * f.dir[2], f.way[0] * f.dir[1] - f.way[1] * f.dir[0]];
    let gaps = 0, sand = 0, frost = 0, ash = 0, jungle = 0, savanna = 0, mire = 0, ember = 0, stone = 0, sea = 0, n = 0;
    for (const [r, m] of [[0, 1], [0.35, 6], [0.65, 8]]) for (let k = 0; k < m; k++, n++) {
      const a = (k / m) * Math.PI * 2, x = (Math.cos(a) * r * f.radiusM) / R, y = (Math.sin(a) * r * f.radiusM) / R;
      for (let c = 0; c < 3; c++) spotDir[c] = f.dir[c] + f.way[c] * x + side[c] * y;
      const w = weatherShare(spotDir);
      // (Step 110: broken over autumn woods and highlands, whole over swamp and under the ash.)
      gaps += Math.max(0, w.rain * w.land - w.jungle - w.mire) + w.savanna + 0.3 * w.ember + 0.5 * w.stone;
      sand += w.sand;
      frost += w.frost;
      ash += w.ash;
      jungle += w.jungle;
      savanna += w.savanna;
      mire += w.mire;
      ember += w.ember;
      stone += w.stone;
      sea += 1 - w.land + 1.5 * w.land * saltShare(spotDir);
    }
    f.gaps = Math.min(1, (gaps / n) * 1.2) * 0.8;
    f.cloud = 1 - (0.6 * sand) / n;
    // Step 156: a thunderstorm's cloud is whole and thick over any land.
    f.gaps *= 1 - f.storm;
    f.cloud += (1 - f.cloud) * f.storm;
    // Step 281: a wall of sand has hardly any cloud over it: the sun stands on its face.
    f.sand = sand / n;
    f.cloud *= 1 - 0.75 * f.rare * f.sand;
    // Step 286: an ash storm's cloud is whole, thick and black.
    f.soot = f.rare * Math.min(1, (ash / n) * 1.8);
    f.gaps *= 1 - f.soot;
    f.cloud += (1 - f.cloud) * f.soot;
    // A monsoon's cloud is whole and heavy.
    f.pour = f.rare * Math.min(1, (jungle / n) * 1.6);
    f.gaps *= 1 - f.pour;
    f.cloud += (1 - f.cloud) * f.pour;
    // Step 289: dry lightning crawls under one whole dark cloud.
    f.dry = f.rare * Math.min(1, (savanna / n) * 1.6);
    f.gaps *= 1 - f.dry;
    f.cloud += (1 - f.cloud) * f.dry;
    // Step 290: over ghost fog hangs hardly a cloud: from high up one looks down on it.
    f.ghost = f.rare * Math.min(1, (mire / n) * 1.8);
    f.cloud *= 1 - 0.9 * f.ghost;
    // Step 291: in a leaf gale the sun comes through torn cloud onto the leaves.
    f.gale = f.rare * Math.min(1, (ember / n) * 1.8);
    f.cloud *= 1 - 0.6 * f.gale;
    // Step 292: a hailstorm's cloud is whole, and hangs low.
    f.hail = f.rare * Math.min(1, (stone / n) * 1.8);
    f.gaps *= 1 - f.hail;
    f.cloud += (1 - f.cloud) * f.hail;
    // Step 293: over the sea and the beaches it is a squall, unless the land has an event of its own.
    f.squall = f.rare * Math.min(1, Math.max(0, sea / n - 0.45) * 3) * (1 - Math.min(1, f.pour + f.hail + f.gale + f.ghost + f.dry + f.soot + f.sand * 1.5 + (frost / n) * 2));
    f.gaps *= 1 - f.squall;
    f.cloud += (1 - f.cloud) * f.squall;
    // Step 285: northern lights stand in a clear sky.
    f.north = northOf(f, frost / n, sunV);
    f.cloud *= 1 - 0.95 * f.north;
    // By day it is a blizzard instead.
    f.white = Math.max(0, f.rare * Math.min(1, Math.max(0, frost / n - 0.1) * 2.5) - f.north);
    f.gaps *= 1 - f.white;
    f.rain = here.rain;
    f.snow = here.snow;
  };
  /** The weather at a place for its animals (0..1). */
  const stormAt = (d: readonly number[]): number => {
    if (!frontsNow.length) return 0;
    const w = weatherShare(d);
    return fallAt(frontsNow, d) * Math.max(w.rain, w.snow, w.sand, w.ash, w.stone, w.ember);
  };
  const sootTint = new THREE.Vector3(...SOOT_TINT), dryTint = new THREE.Vector3(...DRY_TINT), whiteTint = new THREE.Vector3(...WHITE_TINT);
  const updateWeather = (dt: number, alpha: number): void => {
    const W = world.weather;
    frontsNow.length = frontsSoon.length = 0;
    if (weatherTest) {
      weatherTest.update(dt);
      frontsNow.push(...weatherTest.fronts(0));
      frontsSoon.push(...weatherTest.fronts(15));
    } else if (W.level !== WEATHER_OFF) {
      // The trees, flags and smoke lean the way the fronts travel.
      if (!windSet) uWind.value.fromArray(W.axis).normalize();
      windSet = true;
      for (const f of W.fronts) {
        frontsNow.push(frontAt(f, world.tick + alpha));
        frontsSoon.push(frontAt(f, world.tick + alpha + 150));
      }
    }
    const focus = cam.rig.focus.toArray(focusAt), on = !!weatherTest || W.level !== WEATHER_OFF;
    const here = weatherShare(focus);
    for (const f of frontsNow) overLand(f, here);
    uMood.value = on ? 1 : 0;
    // Goldgrass gets the strongest gusts, Sunscar a hot wind; over the savanna the cloud's gaps race by. (Step 110:
    // Emberleaf and Stonecrown get hard wind too, and Stonecrown's high cloud is fast.)
    const thunder = frontsNow.length ? thunderAt(frontsNow, focus) : 0;
    // Step 281: the wall of sand here (0..1), and its light.
    const wall = frontsNow.length ? wallAt(frontsNow, focus) * Math.min(1, here.sand * 1.5) : 0, wallNow = frontsNow.length ? wallOf(frontsNow, cam.camera.position) : null;
    setWallLight(wallNow, wallNow ? wallNow.rare * Math.min(1, wallNow.sand * 1.6) * (0.35 + 0.65 * Math.min(1, here.sand + Math.max(0, (cam.rig.altitude - 150) / 100))) : 0);
    const soot = frontsNow.length ? sootAt(frontsNow, focus) * Math.min(1, here.ash * 1.5) : 0;
    const pour = frontsNow.length ? pourAt(frontsNow, focus) * Math.min(1, here.jungle * 1.5) : 0;
    const dry = frontsNow.length ? dryAt(frontsNow, focus) * Math.min(1, here.savanna * 1.5) : 0;
    const ghost = frontsNow.length ? ghostAt(frontsNow, focus) * Math.min(1, here.mire * 1.5) : 0;
    const gale = frontsNow.length ? galeAt(frontsNow, focus) * Math.min(1, here.ember * 1.5) : 0;
    const hail = frontsNow.length ? hailAt(frontsNow, focus) * Math.min(1, here.stone * 1.5) : 0;
    const squall = frontsNow.length ? squallAt(frontsNow, focus) : 0;
    uSquall.value = frontsNow.reduce((a, f) => Math.max(a, f.squall * Math.min(1, Math.max(0, (sideAt(f.dir) + 0.2) * 2))), 0);
    setSoot(frontsNow, cam.camera.position, Math.min(1, Math.max(0, (sunV.dot(cam.camera.position) / cam.camera.position.length() + 0.06) / 0.4)));
    const white = frontsNow.length ? whiteAt(frontsNow, focus) * Math.min(1, here.frost * 1.5) : 0;
    setWheel(frontsNow, cam.camera.position, (world.tick + alpha) / 10);
    uHere.value.set(here.rain, here.snow + here.ash, 1 + 0.5 * thunder + 0.6 * wall + 0.9 * soot + 1.1 * white + 0.6 * pour + 0.4 * dry - 0.7 * ghost + 0.9 * gale + 0.3 * hail + 1.1 * squall + 0.9 * here.savanna + 0.5 * here.sand + 0.6 * here.ember + 0.7 * here.stone);
    const ashy = here.ash / (here.ash + here.snow + 1e-3);
    uDust.value.setRGB(DUST[0] + (ASH_DUST[0] - DUST[0]) * ashy, DUST[1] + (ASH_DUST[1] - DUST[1]) * ashy, DUST[2] + (ASH_DUST[2] - DUST[2]) * ashy);
    uHighCloud.value = on && !gfx.simple ? here.stone * Math.min(1, Math.max(0, (220 - cam.rig.altitude) / 80)) : 0;
    setFronts(frontsNow, uWind.value, Math.min(dt, 0.1) * (1.6 + (6.5 * here.savanna + 5 * here.stone) * Math.min(1, Math.max(0, (260 - cam.rig.altitude) / 80))));
    wildView.brain.storm = on ? stormAt : null;
    minimap.fronts = frontsNow;
    // The sky turns grey only for a camera down below the cloud.
    const c = cam.camera.position, below = Math.min(1, Math.max(0, (110 - cam.rig.altitude) / 60));
    uOvercast.value = below > 0 && frontsNow.length ? coverAt(frontsNow, c.toArray(weatherAt)) * below : 0;
    if (wall > 0) uOvercast.value = Math.max(uOvercast.value, wall * below);
    if (white > 0) uOvercast.value = Math.max(uOvercast.value, white * Math.min(1, below * 1.5));
    if (dry > 0) uOvercast.value = Math.max(uOvercast.value, dry * Math.min(1, below * 1.5));
    if (soot > 0) uOvercast.value = Math.max(uOvercast.value, soot * Math.min(1, below * 1.5));
    uGreyTint.value.set(GREY_TINT[0] + (WALL_TINT[0] - GREY_TINT[0]) * wall, GREY_TINT[1] + (WALL_TINT[1] - GREY_TINT[1]) * wall, GREY_TINT[2] + (WALL_TINT[2] - GREY_TINT[2]) * wall);
    uGreyTint.value.lerp(sootTint, soot).lerp(whiteTint, white).lerp(dryTint, dry);
    // Clouds: whole from the planet view, gone when zoomed in (only far ones are left).
    const alt = cam.rig.altitude, quality = presetOf(gfx);
    cloudU.on.value = frontsNow.length && !gfx.simple ? 1 : 0;
    cloudU.far.value = cloudFade(alt);
    // (The storm nearest the camera: the other side of the planet doesn't count.)
    const icy = frontsNow.reduce((a, f) => Math.max(a, f.hail * Math.min(1, Math.max(0, (sideAt(f.dir) + 0.2) * 2))), 0);
    cloudU.low.value = 15 * icy;
    uHailLies.value = icy;
    cloudU.steps.value = quality === 'low' ? 8 : quality === 'medium' ? 16 : 24;
    cloudU.drift.value.copy(uWind.value).multiplyScalar(((world.tick + alpha) / 10) * 1.3);
    const landAt = upV.copy(cam.rig.focus).normalize().multiplyScalar(R + Math.max(0, heightField.groundDir(focus[0], focus[1], focus[2])));
    setSandWall(frontsNow, cam.camera.position, landAt, alt, gfx.simple ? 0 : quality === 'low' ? 16 : quality === 'medium' ? 28 : 40);
    setAurora(frontsNow, (world.tick + alpha) / 10, cam.camera.position, landAt, alt, gfx.simple ? 0 : quality === 'low' ? 18 : quality === 'medium' ? 30 : 44);
    setCurtain(frontsNow, (world.tick + alpha) / 10, cam.camera.position, landAt, alt, gfx.simple ? 0 : quality === 'low' ? 10 : quality === 'medium' ? 16 : 26);
    // What falls where the camera looks, and (so that nothing pops at a border) a little way round it.
    const falls = frontsNow.length ? fallAt(frontsNow, focus) : 0;
    const rain = falls * here.rain * (1 - ghost) * (1 - gale), snow = falls * here.snow, sand = falls * here.sand, ash = falls * here.ash, cap = falls * here.stone;
    const about = { rain, snow, sand, calm: here.snow - (here.stone > 0.5 ? here.snow : 0), ash, embers: here.ash, leaves: falls * here.ember, cap };
    if (kindMap) for (let k = 0; k < 4; k++) {
      for (let c = 0; c < 3; c++) spotDir[c] = focus[c] + ((k % 2 ? 1 : -1) * (k < 2 ? uWind.value.getComponent(c) : uWind.value.getComponent((c + 1) % 3)) * 35) / R;
      const w = weatherShare(spotDir), f = frontsNow.length ? fallAt(frontsNow, spotDir) : 0;
      about.rain = Math.max(about.rain, f * w.rain * (1 - ghost) * (1 - gale));
      about.snow = Math.max(about.snow, f * w.snow);
      about.sand = Math.max(about.sand, f * w.sand);
      if (w.stone < 0.5) about.calm = Math.max(about.calm, w.snow);
      about.ash = Math.max(about.ash, f * w.ash);
      about.embers = Math.max(about.embers, w.ash);
      about.leaves = Math.max(about.leaves, f * w.ember);
      about.cap = Math.max(about.cap, f * w.stone);
    }
    const sunUp = Math.min(1, Math.max(0, (sunV.dot(upV.copy(cam.rig.focus).normalize()) + 0.06) / 0.4));
    const amount = gfx.simple ? 0.2 : quality === 'low' ? 0.35 : quality === 'medium' ? 0.5 : 1;
    rainView.amount = snowView.amount = sandView.amount = puffView.amount = amount;
    rainView.update(upV, alt, about.rain, uWind.value, 1 + (1.4 + thunder + 1.2 * pour + 1.8 * squall) * rain, sunUp, 1 + Math.max(0.7 * here.jungle, 0.8 * thunder) + 0.9 * Math.max(pour, squall), (here.mire + 0.45 * here.ember) * (1 - thunder));
    snowView.update(upV, alt, about.snow, on && !gfx.simple ? about.calm : 0, uWind.value, sunUp, dt, white);
    if (pourView) { pourView.amount = amount; pourView.update(upV, alt, pour, sunUp, dt); }
    if (driftView) { driftView.amount = amount; driftView.update(upV, alt, white * about.snow, uWind.value, sunUp, dt); }
    sandView.update(upV, alt, about.sand, uWind.value, sunUp, dt);
    for (const v of [ashView, sparkView, leafView, peakView]) if (v) v.amount = amount;
    ashView?.update(upV, alt, about.ash, 0, uWind.value, sunUp, dt);
    sparkView?.update(upV, alt, on && !gfx.simple ? about.embers : 0, uWind.value, sunUp, dt, soot);
    leafView?.update(upV, alt, about.leaves, uWind.value, sunUp, dt, gale);
    setLeafGale(frontsNow, (world.tick + alpha) / 10, cam.camera.position, landAt, alt, !gfx.simple);
    if (hailView) { hailView.amount = amount; hailView.update(upV, alt, hail, uWind.value, sunUp); }
    peakView?.update(upV, alt, about.cap * (1 - 0.7 * hail), uWind.value, sunUp, dt);
    mireRain = falls * here.mire * (1 - ghost);
    setGhostFog(frontsNow, (world.tick + alpha) / 10, cam.camera.position, landAt, alt, sunUp, gfx.simple ? 0 : quality === 'low' ? 10 : quality === 'medium' ? 16 : 24, (x, y, z) => heightField.groundDir(x, y, z), swampAt);
    airNow = { here, sunUp, rain: Math.max(rain, 0.9 * hail), drift: Math.min(1, snow + sand + ash), storm: Math.max(thunder, soot, dry) };
    stormView.update(frontsNow, upV, cam.camera.position, sunV, sunUp, settings.lightning && !gfx.simple, dt);
    // Steam rises off the jungle once its rain has passed; dust devils spin over clear, warm desert.
    const steam = here.jungle * Math.max(0, (frontsNow.length ? wetAt(frontsNow, focus) : 0) - rain);
    puffView.update(upV, alt, steam, on && here.sand > 0.5 && sunUp > 0.5 && coverAt(frontsNow, focus) < 0.1, uWind.value, sunUp, dt);
    uGreySky.value.setRGB(0.02 + 0.42 * sunUp, 0.027 + 0.46 * sunUp, 0.045 + 0.52 * sunUp);
    rainMistU.from.value = 25 + alt * 1.5;
    // (A blizzard's far land is lost in white; the land looked at stays clear.)
    rainMistU.reach.value = 200 - 120 * white - 40 * Math.max(pour, squall);
    const haze = rain * (0.6 + 0.15 * here.jungle + 0.05 * pour) + snow * (0.6 + 0.34 * white) + sand * (0.6 + 0.12 * wall) + steam * 0.3 + ash * 0.6 + cap * 0.35 + mireRain * 0.35, day = sunUp, sum = rain + snow + sand + steam + ash + cap || 1;
    rainMistU.strength.value = haze * Math.min(1, Math.max(0, (150 - alt) / 80));
    const tone = (g: number, w: number, d: number, m: number, a: number): number => (((rain + cap) * g + snow * w * (1 + 0.25 * white) + sand * d + steam * m + ash * a) / sum) * day;
    rainMistU.colour.value.setRGB(0.02 + tone(0.25, 0.5, 0.52, 0.42, 0.13), 0.027 + tone(0.28, 0.53, 0.34 - 0.06 * wall, 0.47, 0.115), 0.04 + tone(0.31, 0.58, 0.19 - 0.08 * wall, 0.46, 0.1));
    skyHere = thunder > 0.4 ? 'storm' : wall > 0.4 ? 'wall' : soot > 0.4 ? 'ashstorm' : white > 0.4 ? 'blizzard' : pour > 0.4 ? 'monsoon' : dry > 0.4 ? 'drystorm' : ghost > 0.4 ? 'ghostfog' : gale > 0.4 ? 'leafgale' : hail > 0.4 ? 'hailstorm' : squall > 0.4 ? 'squall' : falls > 0.4 && here.frost > 0.5 && frontsNow.some((f) => f.north > 0.4 && depthIn(f, focus) > 0.2) ? 'lights' : falls > 0.4 ? (here.sand > 0.5 ? 'sand' : here.savanna > 0.5 ? 'wind' : here.ash > 0.5 ? 'ash' : here.stone > 0.5 && here.snow < 0.5 ? 'peaks' : here.mire > 0.5 && here.snow < 0.5 ? 'drizzle' : here.ember > 0.5 && here.snow < 0.5 ? 'leaves' : snow > rain && snow > 0.2 ? 'snow' : rain > 0.2 ? 'rain' : null) : null;
  };
  const focusAt = [0, 0, 0];
  const saltShare = (d: readonly number[]): number => { if (!kindMap?.hasSalt) return 0; const q = dirToFace(d[0], d[1], d[2], kindAtDir); return kindMap.saltAt(q.face, q.s, q.t); };
  const sideAt = (d: readonly number[]): number => { const c = cam.camera.position; return (d[0] * c.x + d[1] * c.y + d[2] * c.z) / c.length(); };
  const swampAt = (d: THREE.Vector3): number => { if (!kindMap) return 0; const q = dirToFace(d.x, d.y, d.z, kindAtDir); return kindMap.mireAt(q.face, q.s, q.t); };
  /** Step 197: the land and the air where the camera looks, and the fires burning, for the sound. */
  let airNow = { here: weatherShare([0, 1, 0]), sunUp: 1, rain: 0, drift: 0, storm: 0 };
  let firesNow: readonly CampfireSpot[] = [];
  /** Step 109: what falls where the camera looks, in a word for the badge (null: nothing). */
  let skyHere: SkyState | null = null;
  /** Step 110: how much of a Mirefen front is over the spot looked at (its low fog thickens, 0..1). */
  let mireRain = 0;
  const weatherAt = [0, 0, 0];
  orders.banners.onCaller = (double, shift) => (shift ? orders.callerTap() : spellInput.her(double));
  let lakeNow = lake;
  // Spell book, batch 1: the Rushing Tide's standing water (one disc a live tide).
  const tideWater = new TideWater();
  scene.add(tideWater.group);
  // Spell book, batch 2: the blessings' rings, dome, rain and marks on people.
  const blessView = new BlessView(world, kin.fire, (x, y, z) => heightField.groundDir(x, y, z));
  scene.add(blessView.group);
  // Batch 6: the great spells' banner (Last Gathering, Swallowed Sun).
  const greatBanner = new GreatBanner(world, () => PLAYER_VILLAGE, tribeName);
  // Step 204: at the start of a match the rules ease the slopes round the food and take loose boulders away there.
  let easedShown = false;
  const showEasedGround = (): void => {
    if (easedShown || !(world.units.easedSpots.length + world.units.startSpots.length)) return;
    easedShown = true;
    lastSeen?.takeGround();
    const r = EASE.outerCm / 100 + 6;
    const spots = [...world.units.easedSpots.map((p) => [p, r] as const), ...world.units.startSpots.map((p) => [p, START.outerCm / 100 + 6] as const)].map(([p, r]) => {
      const l = Math.hypot(p[0], p[1], p[2]), h = R + heightField.groundDir(p[0] / l, p[1] / l, p[2] / l);
      return { x: (p[0] / l) * h, y: (p[1] / l) * h, z: (p[2] / l) * h, r };
    });
    terrain.refresh(shown.buildings.plotPoints, trails.withSites(hutSites(shown)), spots);
    for (const s of spots) {
      trees.reground(s.x, s.y, s.z, s.r);
      rocks.reground(s.x, s.y, s.z, s.r, (a, b, c) => heightField.groundDir(a, b, c));
      ground.invalidate(s.x, s.y, s.z, s.r);
      rocks.invalidate(s.x, s.y, s.z, s.r);
    }
    rocks.hide(world.units.clearedStones);
    minimap?.invalidate();
  };
  document.body.appendChild(greatBanner.el);
  const spellView = new SpellView({
    world,
    edits: lastSeen?.spellEdits,
    lava: lastSeen?.lava,
    viewer: () => PLAYER_VILLAGE,
    seen: (u) => !fogMap || world.vision.sees(PLAYER_VILLAGE % 4, u.point),
    weapons: (each) => people.hotWeapons(each),
    figure: (id) => callers.figureOf(id) ?? kin.figureOf(id),
    headPose: (id) => kin.headPose(id),
    leaving: () => kin.leaving(),
    ground: (x, y, z) => heightField.groundDir(x, y, z),
    redoRegion: (face, i0, j0, i1, j1) => {
      const d = [0, 0, 0];
      cubeToDir(face, (i0 + i1) / 2, (j0 + j1) / 2, d);
      const r = Math.hypot(i1 - i0, j1 - j0) * 0.5 * ((Math.PI / 2) * R / GRID_N) + 16;
      const h = R + heightField.groundDir(d[0], d[1], d[2]);
      const spot = { x: d[0] * h, y: d[1] * h, z: d[2] * h, r };
      terrain.refreshRegion(shown.buildings.plotPoints, trails.withSites(hutSites(shown)), [spot], face, i0, j0, i1, j1);
      return spot;
    },
    reground: (x, y, z, r) => {
      minimap?.invalidate();
      trees.reground(x, y, z, r);
      rocks.reground(x, y, z, r, (a, b, c) => heightField.groundDir(a, b, c));
    },
    replant: (x, y, z, r) => {
      ground.invalidate(x, y, z, r);
      rocks.invalidate(x, y, z, r);
    },
    rebakeSea: (dir, radiusM, lakes) => {
      if (lakes) {
        lakeNow = lakeField(shown.terrain.heights);
        return;
      }
      rebakeHeightCube(groundCube, (x, y, z) => heightField.groundDir(x, y, z), lakeNow, dir, radiusM);
    },
    fire: kin.fire,
    textures,
    callers,
    tribes: dressed,
    camera: cam.camera,
  });
  spellView.spear.roofTop = (at) => huts.roofTop(at);
  scene.add(spellView.bolts.group, spellView.passing.group);
  budget.register('The dead', 0.3);
  spellView.blown = () => kin.blown();
  kin.pools = razeFx.wet = spellView.hunger.pools;
  budget.register('Spells', 0.6);
  budget.register('Spirit console', 0.15);
  // Step 14b: the minimap (bottom left); click or drag on it to fly there at the same height.
  budget.register('Minimap', 0.5);
  budget.register('Scout finds', 0.1);
  const minimap = new Minimap((x, y, z) => heightField.groundDir(x, y, z), TRIBE_DYES, (d) => cam.rig.flyTo(new THREE.Vector3(...d), cam.rig.targetAltitude), mapMarkers);
  budget.register('Big map', 1);
  // Step 182: Enter, or M with nobody selected (else it is Move), opens and closes the big map; Esc closes it.
  build.closeMap = () => {
    const open = minimap.big;
    if (open) minimap.setBig(false);
    return open;
  };
  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
    // (Enter starts the spells and fights of the two test pages, and presses the buttons of the match's own screens.)
    const enter = (e.code === 'Enter' || e.code === 'NumpadEnter') && !arenaOn && !spellShopOn && !(e.target instanceof Element && e.target.closest('.match-screen'));
    if (!minimap.el.isConnected || !(enter || (e.code === 'KeyM' && !debugKeys() && !orders.movers().length))) return;
    e.preventDefault();
    minimap.setBig(!minimap.big);
  });
  // Step 194: what hangs under the map: the tribe, the time and weather where the camera looks (step 19), the homes.
  let homesAt = 0;
  const mapPanel = new MapPanel({
    settings: () => settingsMenu.show(!settingsMenu.open),
    pause: () => screens?.setPaused(!screens.paused),
  });
  if (!screens) mapPanel.pauseBtn.style.display = 'none';
  if (netMatch) mapPanel.pauseBtn.title = 'Match menu (F10)';
  if (viewMode || unitView) mapPanel.el.style.display = 'none';
  const updateMapPanel = (t: number): void => {
    if (t - homesAt < 0.5) return;
    homesAt = t;
    const U = world.units, v = PLAYER_VILLAGE;
    // Homes in a region whose Storehouse was lost raise nobody.
    const short = homesLost(world, v).length > 0;
    mapPanel.update({
      tribe: v % 4, people: U.population[v] ?? 0, most: U.popCap, homes: U.housing[v] ?? 0, state: homesState(world, v),
      food: short ? 'Some homes have no Storehouse' : '', hungry: short, wood: world.woods.wood[v] ?? 0,
    });
  };
  const sunArr = [0, 0, 0], focusArr = [0, 0, 0];
  if (!viewMode && !unitView && params.get('minimap') !== '0') document.body.appendChild(minimap.el);
  // Step 17d: the alert feed (under attack, finished, ready, Spiritcallers); Space flies to the newest.
  const alerts = new AlertFeed(
    world,
    () => PLAYER_VILLAGE,
    (u) => !fogMap || (world.vision.sees(PLAYER_VILLAGE % 4, u.point) && !world.units.hiddenFrom(u, PLAYER_VILLAGE % 4)),
    (at) => cam.rig.flyTo(new THREE.Vector3(at[0], at[1], at[2]).normalize()),
    (at, colour) => minimap.ping(at, colour),
    (p) => !fogMap || fogMap.at(p[0], p[1], p[2]) > 0.9,
    (at) => {
      const d = new THREE.Vector3(at[0], at[1], at[2]).normalize();
      combatUi.ping(d.multiplyScalar(R + heightField.groundDir(d.x, d.y, d.z)), performance.now() / 1000);
    },
    (at) => {
      const d = new THREE.Vector3(at[0], at[1], at[2]).normalize();
      return cam.rig.altitude < 160 && onScreen(d.multiplyScalar(R + heightField.groundDir(d.x, d.y, d.z)), cam.camera, 0.95);
    },
  );
  // Step 197: the world's sounds follow the camera: its height, the land, water, weather, light and fires there.
  budget.register('Sound', 0.15);
  const hearing = new Hearing(world.terrain.rivers, (x, y, z) => heightField.groundDir(x, y, z)), rightV = new THREE.Vector3();
  let soundAt = -1e9;
  const tellSound = (now: number): void => {
    sound.quieten(duskOver(cam.rig.focus));
    if (now - soundAt < 300 || loading.shown || net?.replaying) return;
    soundAt = now;
    const w = airNow.here, others = w.sand + w.jungle + w.savanna + w.ash + w.mire * w.land + w.ember + w.stone, cold = Math.max(0, Math.min(w.snow, w.land - others));
    sound.set({
      altitude: cam.rig.altitude, day: Math.min(1, airNow.sunUp * 2.5), rain: airNow.rain, drift: airNow.drift, storm: airNow.storm, flashes: settings.lightning && !gfx.simple,
      jungle: w.jungle, savanna: w.savanna, desert: w.sand, tundra: cold, mire: w.mire * w.land, ember: w.ember, stone: w.stone, ash: w.ash, plain: Math.max(0, w.land - others - cold),
      // (A fire the player cannot see is not heard: the sound gives nothing away.)
      ...hearing.at(cam.rig.focus, rightV.setFromMatrixColumn(cam.camera.matrixWorld, 0), firesNow.filter((f) => !fogMap || fogMap.at(f.x, f.y, f.z) > 0.9)),
    });
  };
  stormView.struck = () => sound.flash();
  // Step 198: what people do and what happens, heard where it is; orders, a selection and news by themselves.
  const soundOf = (what: EffectName, p: { x: number; y: number; z: number }): void => {
    sound.effect(what, reach(what, ...hearing.where(p, cam.rig.focus, rightV.setFromMatrixColumn(cam.camera.matrixWorld, 0)), cam.rig.altitude));
  };
  const seesPlace = (p: readonly number[]): boolean => !fogMap || fogMap.at(p[0], p[1], p[2]) > 0.9;
  const happenings = new Happenings(world, (what, p) => soundOf(what, { x: p[0], y: p[1], z: p[2] }),
    (u) => !kin.hidden.has(u.id) && !callers.hidden.has(u.id), seesPlace,
    (p) => cam.camera.position.distanceToSquared(heardAt.set(p[0], p[1], p[2]).setLength(cam.rig.focus.length())) < KinView.HEARD_M ** 2,
    (b) => alerts.tellsOf(b),
    (word, her) => sound.word(word, reach('call', ...hearing.where({ x: her.p[0], y: her.p[1], z: her.p[2] }, cam.rig.focus, rightV.setFromMatrixColumn(cam.camera.matrixWorld, 0)), cam.rig.altitude), her.village, her.village === PLAYER_VILLAGE));
  happenings.kneeling = kin.kneeling;
  happenings.foodAt = (u) => foodWorkers.kindAt(world, u);
  // Step 258: a Spiritcaller's death and return: who and when, and how it is told.
  const passings = new Passings(world, () => PLAYER_VILLAGE, (u) => !fogMap || (world.vision.sees(PLAYER_VILLAGE % 4, u.point) && !world.units.hiddenFrom(u, PLAYER_VILLAGE % 4)));
  const farewell = new Farewell({
    player: () => PLAYER_VILLAGE,
    play: (what, at) => (at ? soundOf(what, { x: at[0], y: at[1], z: at[2] }) : void sound.effect(what)),
    near: (at) => reach('spiritout', ...hearing.where({ x: at[0], y: at[1], z: at[2] }, cam.rig.focus, rightV.setFromMatrixColumn(cam.camera.matrixWorld, 0)), cam.rig.altitude).gain / EFFECTS.spiritout.gain,
    hush: (s, k) => sound.hush(s, k),
    dull: (s) => sound.dull(s),
    tell: (f) => alerts.fallen(f, performance.now() / 1000),
    await: () => alerts.awaited(performance.now() / 1000),
    back: (r) => alerts.returned(r.at, performance.now() / 1000),
  });
  // Step 214: your people answer when you choose them or give them an order (only you hear it, and only your own speak).
  const answers = new Answers();
  const speakers = (ids: Iterable<number>): Speaker[] => {
    const who: Speaker[] = [];
    for (const id of ids) {
      const u = world.units.byId(id);
      if (u && u.village === PLAYER_VILLAGE && u.state === ALIVE && !u.phantomT) who.push({ id, role: u.role, caller: u.type === CALLER, man: kinLook(u.appearance).man });
    }
    return who;
  };
  const answer = (ids: Iterable<number>, said: Said): void => {
    const line = answers.next(speakers(ids), said, performance.now() / 1000);
    if (line) sound.answer(line);
  };
  // Step 274: work with a name to learn: the Kin who take it on say it.
  const namedWork = new NamedWork(world, PLAYER_VILLAGE);
  const heardAt = new THREE.Vector3();
  let pickedWas = new Set<number>(), placedWas = -1, placeBy = 0, orderHeard: OrderSound | null = null;
  // (One click can give several orders: the most telling one is heard.)
  handGave.push((cmd) => {
    if (cmd.kind === 'placeHut') placeBy = world.tick + 20;
    const s = orderSound(cmd.kind);
    if (s && (!orderHeard || ORDER_SOUNDS.indexOf(s) < ORDER_SOUNDS.indexOf(orderHeard))) orderHeard = s;
  });
  // Step 224: people sent off: the banners' next click starts afresh.
  handGave.push((cmd) => { if ('ids' in cmd || cmd.kind === 'setFire') orders.ordered(); });
  // Step 215: what can't be done, and a spell that has its first charge again.
  orders.refused = () => sound.effect('nope');
  let chargedWas: number[] | null = null;
  const tellCharges = (): void => {
    const now = world.units.spells.tribes[PLAYER_VILLAGE]?.charges;
    if (!now) return;
    let ready = -1;
    if (chargedWas) for (let s = 0; s < now.length; s++) if (now[s] > 0 && chargedWas[s] === 0 && (ready < 0 || isGreat(s))) ready = s;
    if (ready >= 0) sound.effect(isGreat(ready) ? 'greatready' : 'charged');
    chargedWas = [...now];
  };
  const tellEffects = (): void => {
    if (loading.shown || net?.replaying) return;
    happenings.update();
    tellCharges();
    // (Someone newly picked: not when one of them dies.)
    const fresh = [...kin.selected].filter((id) => !pickedWas.has(id)), more = fresh.length > 0;
    if (more) { sound.effect('pick'); answer(fresh, 'pick'); }
    if (more || kin.selected.size !== pickedWas.size) pickedWas = new Set(kin.selected);
    if (orderHeard) sound.effect(orderHeard);
    orderHeard = null;
    const work = namedWork.taken();
    if (work) {
      const line = answers.nextName(speakers(work.ids), work.name, performance.now() / 1000);
      if (line) sound.answer(line);
    }
    // (A plot put down by hand: not the homes a match begins with.)
    let plots = 0;
    for (const b of world.buildings.list) if (b.village === PLAYER_VILLAGE) plots++;
    if (placeBy > world.tick && plots > placedWas) sound.effect('place');
    placedWas = plots;
  };
  if (matchMode && !viewMode && !unitView) {
    sound.start();
    sound.ready();
    handGave.push((cmd) => {
      if (NAMES_HERE && OUR_NAMES && namedWork.gave(cmd)) return;
      const said = orderSaid(cmd.kind);
      if (said) answer('ids' in cmd && cmd.ids ? cmd.ids : (cmd.kind === 'setFire' || cmd.kind === 'hallPray') ? [cmd.id] : [], said);
    });
    kin.heard = (what, at, id) => {
      const u = what === 'hammer' ? world.units.byId(id) : undefined;
      soundOf(u ? strokeOf(u, kin.treeFallen) : what, at);
    };
    alerts.heard = (what) => sound.effect(what);
  }
  // Step 133: a spell shakes the screen only where the player can see it happen.
  shakeGate.felt = (at) => (onScreen(at, cam.camera) && (!fogMap || fogMap.at(at.x, at.y, at.z) > 0.9) ? 1 : 0);
  if (viewMode || unitView) alerts.el.style.display = 'none';
  if (fogMap) placeSeen = (x, y, z) => fogMap.at(x, y, z) > 0.9;
  const playerTribe = PLAYER_VILLAGE % 4;
  let fogMinimapAt = -1e9;
  if (fogMap) minimap.fogAt = (x, y, z) => fogMap.at(x, y, z);
  /** Step 233: a building of yours shows red on the map until it has been let be this long (ticks). */
  const HIT_TICKS = 40;
  const mapDots = (): MapDot[] => {
    const out: MapDot[] = [];
    // Step 154: enemies your Shades have marked show wherever they are.
    const markedNow = markedIds();
    // Step 14c: rival villages and buildings only once their ground has been explored.
    const known = (face: number, i: number, j: number): boolean => !fogMap || world.vision.knows(playerTribe, world.units.graph.idOf[face][pointIndex(i, j)]);
    world.terrain.villages.forEach((v, i) => { if (plays(i) && (i % 4 === playerTribe || known(v.face, v.i, v.j))) out.push({ p: cubePos(v.face, v.i, v.j), tribe: i % 4, kind: 'village', mine: i === PLAYER_VILLAGE }); });
    // Step 276: a tribe's last Storehouse, or one it builds against time, as the rules show it to all: also where you never were.
    for (const id of world.match.shown) {
      const b = world.buildings.byId(id);
      if (!b) continue;
      const home = world.units.villageOfSite(b);
      out.push({ p: cubePos(b.face, b.i, b.j), tribe: home % 4, kind: 'building', mine: home === PLAYER_VILLAGE, type: b.type, done: b.progress >= PROGRESS_FULL, store: true, last: true });
    }
    for (const b of shown.buildings.list) {
      if (b.destroyedTick >= 0 || world.match.shown.includes(b.id)) continue;
      // (Step 182: a Spirit Circle too is its village's.)
      const home = world.units.villageOfSite(b), t = home >= 0 ? home % 4 : -1;
      out.push({ p: cubePos(b.face, b.i, b.j), tribe: t, kind: 'building', mine: home === PLAYER_VILLAGE, type: b.type, done: b.progress >= PROGRESS_FULL, store: isStore(b.type), hit: home === PLAYER_VILLAGE && (b.fire > 0 || world.tick - (world.units.buildingHurt.get(b.id) ?? -1e9) < HIT_TICKS) });
    }
    for (const o of world.units.food.groves) if ((!fogMap || world.vision.knows(playerTribe, o.point)) && !storeOn(o)) out.push({ p: o.p, tribe: -1, kind: 'food', type: MARK_FOOD + o.kind });
    for (const h of shown.units.food.heaps) out.push({ p: h.p, tribe: -1, kind: 'goods', type: MARK_GOODS, lost: !!fogMap && !world.vision.sees(playerTribe, h.point) });
    lookForCamps();
    for (const c of campMemory.sights.values()) out.push({ p: c.p, tribe: -1, kind: 'camp', type: MARK_CAMP, lost: !c.now });
    // Step 246: enemies where a scout last saw them (marked ones show where they are).
    for (const s of scoutFinds.sightings) if (!s.ids.some((id) => markedNow.has(id))) out.push({ p: s.p, tribe: s.tribe, kind: s.caller ? 'caller' : s.role > 0 ? 'warrior' : 'unit', role: s.role, mine: false, lost: true, ids: s.ids });
    const stone = skyFound();
    if (stone) out.push({ p: stone, tribe: -1, kind: 'sky', type: MARK_SKY });
    for (const s of world.units.springs.list) {
      const by = spiritSprings.holderShown(s.id);
      if (!fogMap || world.vision.knows(playerTribe, s.point)) out.push({ p: s.p, tribe: by < 0 ? -1 : by % 4, kind: 'spring', type: MARK_SPRING });
    }
    for (const u of world.units.list) {
      const marked = markedNow.has(u.id);
      if (u.state !== ALIVE || (!marked && (kin.hidden.has(u.id) || callers.hidden.has(u.id)))) continue;
      // A disguised enemy Shade shows as a Kin of the tribe it imitates (step 182: as one of yours, if yours); Wanderers are grey.
      const masked = u.tribe !== playerTribe && u.disguisedAs >= 0;
      const shown = u.role === ROLE_WANDERER ? -1 : masked ? u.disguisedAs : u.tribe;
      out.push({ p: u.p, tribe: shown, kind: u.type === CALLER ? 'caller' : u.role > 0 && u.role !== ROLE_WANDERER && !masked ? 'warrior' : 'unit', marked, id: u.id, role: u.role, mine: shown === playerTribe });
    }
    return out;
  };
  const footprint = (): number[][] => {
    const w = renderer.domElement.clientWidth, h = renderer.domElement.clientHeight;
    const pts: number[][] = [];
    for (const [x, y] of [[0, 0], [w, 0], [w, h], [0, h]]) {
      let g = cam.screenToGround(x, y);
      // Sky at a top corner: the farthest ground down that side of the screen instead.
      for (let k = 1; !g && k <= 6; k++) g = cam.screenToGround(x, y + (h * k) / 8);
      if (g) pts.push(g.toArray());
    }
    return pts;
  };
  function debugKeys(): boolean {
    return orders.debug && !net;
  }
  const box = document.createElement('div');
  box.className = 'select-box';
  box.style.cssText = 'position:fixed;border:1px solid rgba(240,225,190,0.9);background:rgba(240,225,190,0.12);pointer-events:none;display:none;z-index:5';
  document.body.appendChild(box);
  const sel = { on: false, x0: 0, y0: 0, rightX: 0, rightY: 0, line: false };
  // Step 17a (Alt held since step 133, so that a plain right-drag always turns the view): a right-drag with your people selected draws their front line (shown as a dashed line while dragging).
  const lineSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  lineSvg.setAttribute('class', 'formation-line');
  lineSvg.style.cssText = 'position:fixed;left:0;top:0;width:100%;height:100%;pointer-events:none;display:none;z-index:5';
  const lineEl = document.createElementNS('http://www.w3.org/2000/svg', 'line');
  lineSvg.appendChild(lineEl);
  document.body.appendChild(lineSvg);
  const lineDrag = (x: number, y: number): boolean => !orders.debug && !viewMode && !unitView && !placing && !build.placing && spellInput.aiming < 0 && !orders.mode && orders.movers().length > 0 && !!cam.screenToGround(x, y);
  cam.rightDragTaken = lineDrag;
  renderer.domElement.addEventListener('pointerdown', (e) => {
    if (viewMode || unitView || placing || build.placing) return;
    if (e.button === 0 && !orders.mode && spellInput.aiming < 0) Object.assign(sel, { on: true, x0: e.clientX, y0: e.clientY });
    if (e.button === 2) Object.assign(sel, { rightX: e.clientX, rightY: e.clientY, line: e.altKey && lineDrag(e.clientX, e.clientY) });
  });
  window.addEventListener('pointermove', (e) => {
    if (sel.line && (e.buttons & 2)) {
      const far = Math.hypot(e.clientX - sel.rightX, e.clientY - sel.rightY) >= 12;
      lineSvg.style.display = far ? '' : 'none';
      if (far) {
        lineEl.setAttribute('x1', String(sel.rightX));
        lineEl.setAttribute('y1', String(sel.rightY));
        lineEl.setAttribute('x2', String(e.clientX));
        lineEl.setAttribute('y2', String(e.clientY));
      }
    }
    if (!sel.on) return;
    const x = Math.min(sel.x0, e.clientX), y = Math.min(sel.y0, e.clientY);
    Object.assign(box.style, { display: '', left: `${x}px`, top: `${y}px`, width: `${Math.abs(e.clientX - sel.x0)}px`, height: `${Math.abs(e.clientY - sel.y0)}px` });
  });
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (viewMode || unitView || placing || build.placing) return;
    if (e.button === 0 && orders.mode) {
      orders.click(e.clientX, e.clientY, e.shiftKey);
      return;
    }
    // Step 12a: aiming a spell: the click casts.
    if (e.button === 0 && spellInput.click(e.clientX, e.clientY)) return;
    // Step 17a: the end of a formation line drag.
    if (e.button === 2 && sel.line) {
      sel.line = false;
      lineSvg.style.display = 'none';
      if (Math.hypot(e.clientX - sel.rightX, e.clientY - sel.rightY) >= 12) {
        orders.lineOrder(sel.rightX, sel.rightY, e.clientX, e.clientY, e.shiftKey);
        return;
      }
    }
    if (e.button === 2 && Math.hypot(e.clientX - sel.rightX, e.clientY - sel.rightY) < 5 && spellInput.aiming >= 0) {
      spellInput.stopAiming();
      return;
    }
    if (e.button === 0 && sel.on) {
      sel.on = false;
      box.style.display = 'none';
      // Step 12a: your Spiritcaller can be selected (the spell bar); other tribes' only in debug.
      const pts = [...kin.screenPositions(cam.camera, innerWidth, innerHeight), ...callers.screenPositions(cam.camera, innerWidth, innerHeight)];
      const x0 = Math.min(sel.x0, e.clientX), x1 = Math.max(sel.x0, e.clientX), y0 = Math.min(sel.y0, e.clientY), y1 = Math.max(sel.y0, e.clientY);
      // 13a-fix: a click over one of your buildings selects a unit only when it is on the unit itself; else the building.
      const click = x1 - x0 < 6 && y1 - y0 < 6;
      const over = click ? build.hutAt(e.clientX, e.clientY) ?? build.foeAt(e.clientX, e.clientY) : null;
      // Step 182: a click on one of your army badges takes that whole band (Shift adds it).
      const army = click && !orders.debug ? orders.pickable(mapMarkers.armyAt(e.clientX, e.clientY) ?? []) : [];
      if (army.length) {
        if (!e.shiftKey) kin.selected.clear();
        for (const id of army) kin.selected.add(id);
        return;
      }
      // Step 212: a click on a canoe or balloon: everyone of yours aboard, or the vehicle itself.
      const vessel = click && !orders.debug ? orders.hooks.vesselAt(e.clientX, e.clientY) : 0;
      if (vessel && orders.selectVessel(vessel, e.clientX, e.clientY, e.shiftKey)) {
        build.unpick();
        return;
      }
      // (Step 217: and over a Watcher Head or the Hall.)
      orders.select(click ? beforeHead(pts, e.clientX, e.clientY) : pts, x0, y0, x1, y1, e.shiftKey, !!over || (click && !!build.placeAt(e.clientX, e.clientY)), e.ctrlKey);
      // Step 9b: a click on no Kin selects the Hut under it (or nothing).
      if (click && !kin.selected.size) build.clickEmpty(e.clientX, e.clientY);
    }
    // Step 10b: a finished lodge selected: right-click a queued Kin (it leaves the line) or the ground (rally point).
    if (e.button === 2 && Math.hypot(e.clientX - sel.rightX, e.clientY - sel.rightY) < 5 && !kin.selected.size && !orders.debug) {
      build.lodgeRight(e.clientX, e.clientY, kin.screenPositions(cam.camera, innerWidth, innerHeight));
      return;
    }
    if (e.button === 2 && Math.hypot(e.clientX - sel.rightX, e.clientY - sel.rightY) < 5 && kin.selected.size) {
      if (orders.mode) orders.mode = null;
      else if (!orders.orderAt(e.clientX, e.clientY, e.shiftKey) && orders.debug) {
        // Debug: other tribes' units (and the Spiritcallers) still take a plain move.
        const g = cam.screenToGround(e.clientX, e.clientY);
        if (g) {
          const d = g.clone().normalize().multiplyScalar(SPHERE_UNITS);
          world.issue({ kind: 'moveUnits', ids: [...kin.selected], target: [Math.round(d.x), Math.round(d.y), Math.round(d.z)] });
          kin.markTarget(g);
        }
      }
    }
  });
  window.addEventListener('pointerup', (e) => {
    if (e.button === 2 && sel.line && e.target !== renderer.domElement) {
      sel.line = false;
      lineSvg.style.display = 'none';
    }
    if (e.button === 0 && sel.on) {
      sel.on = false;
      box.style.display = 'none';
    }
  });
  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    if (!kin.selected.size || !debugKeys()) return;
    if (e.code === 'KeyC') world.issue({ kind: 'toggleCarry', ids: [...kin.selected] });
    else if (e.code === 'KeyR' && !placing) world.issue({ kind: 'taskRun', ids: [...kin.selected] });
  });
  // Step 7c, debug actions for the selected Kin (no economy): 1 chop the nearest tree, 2 build at the nearest Hut
  // plot (adds the 6b debug progress), 3 level the nearest plot, 4 pray at the village centre, 5 dance in a ring,
  // 6 talk, 7 fight (pairs spar; an odd one out spars a target dummy), 8 flee from the cursor. X: a blast at the
  // cursor (everyone within 6 m is thrown).
  const dummy = makeDummy();
  scene.add(dummy);
  dummy.visible = false;
  const toSphere = (v: THREE.Vector3): [number, number, number] => {
    const d = v.clone().normalize().multiplyScalar(SPHERE_UNITS);
    return [Math.round(d.x), Math.round(d.y), Math.round(d.z)];
  };
  const selCentre = (): THREE.Vector3 => {
    const c = new THREE.Vector3();
    let n = 0;
    for (const u of world.units.list)
      if (kin.selected.has(u.id)) {
        c.add(new THREE.Vector3(u.p[0], u.p[1], u.p[2]).normalize());
        n++;
      }
    return n ? c.normalize().multiplyScalar(R) : new THREE.Vector3();
  };
  const actKey = (code: string): void => {
    const ids = [...kin.selected];
    const c = selCentre();
    const issue = (act: number, at: THREE.Vector3, ringCm?: number, buildingId?: number): void => {
      world.issue({ kind: 'act', ids, act, target: toSphere(at), ringCm, buildingId });
    };
    if (code === 'Digit1') {
      let best = -1, bd = Infinity;
      const t = world.trees;
      for (let k = 0; k < t.count; k++) {
        const v = new THREE.Vector3(t.pos[k * 3], t.pos[k * 3 + 1], t.pos[k * 3 + 2]).normalize().multiplyScalar(R);
        const d = v.distanceToSquared(c);
        if (d < bd) {
          bd = d;
          best = k;
        }
      }
      if (best >= 0) issue(DO_CHOP, new THREE.Vector3(t.pos[best * 3], t.pos[best * 3 + 1], t.pos[best * 3 + 2]), 90);
    } else if (code === 'Digit2' || code === 'Digit3') {
      let best: Building | null = null, bd = Infinity;
      for (const b of world.buildings.list) {
        const { dir } = hutFrame(b);
        const d = Math.hypot(dir[0] * R - c.x, dir[1] * R - c.y, dir[2] * R - c.z);
        if (d < bd) {
          bd = d;
          best = b;
        }
      }
      if (best) {
        const { dir } = hutFrame(best);
        issue(code === 'Digit2' ? DO_BUILD : DO_LEVEL, new THREE.Vector3(dir[0], dir[1], dir[2]), code === 'Digit2' ? 290 : 220, best.id);
      }
    } else if (code === 'Digit4') {
      const v = world.units.villagePos(world.units.list.find((u) => kin.selected.has(u.id))?.village ?? 0);
      issue(DO_PRAY, new THREE.Vector3(v[0], v[1], v[2]), 300);
    } else if (code === 'Digit5') issue(DO_DANCE, c, 280);
    else if (code === 'Digit6') world.issue({ kind: 'talk', ids });
    else if (code === 'Digit7') {
      issue(DO_FIGHT, c);
      dummy.visible = ids.length % 2 === 1;
      if (dummy.visible) {
        const up = c.clone().normalize();
        dummy.position.copy(up).multiplyScalar(R + heightField.groundDir(up.x, up.y, up.z));
        dummy.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), up);
      }
    } else if (code === 'Digit8') {
      const g = cam.screenToGround(pointer.x, pointer.y);
      if (g) issue(DO_FLEE, g);
    }
  };
  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    if (!debugKeys()) return;
    if (e.code === 'KeyX' && !viewMode && !unitView) {
      const g = cam.screenToGround(pointer.x, pointer.y);
      if (g) world.issue({ kind: 'blast', centre: toSphere(g) });
      return;
    }
    // Step 10b: practice dummies: U a straw dummy at the cursor, Shift+U a Kin-dummy (sits for a chant), Alt+U clears.
    if (e.code === 'KeyU' && !viewMode && !unitView && spellInput.caster() === null) {
      if (e.altKey) world.issue({ kind: 'clearDummies' });
      else {
        const g = cam.screenToGround(pointer.x, pointer.y);
        if (g) world.issue({ kind: 'placeDummy', target: toSphere(g), dummy: e.shiftKey ? DUMMY_KIN : DUMMY_STRAW });
      }
      return;
    }
    // Step 7d: a selected Spiritcaller: 1 cast small at the cursor, 2 cast big, 3 channel (on / off), 4 appear,
    // 5 guided prayer (on / off), 6 staff strike, Shift+T her tribe (mask and dye).
    const sc = callerSelected();
    if (sc.length) {
      const g = cam.screenToGround(pointer.x, pointer.y);
      const names: Record<string, string> = { Digit1: 'cast-small', Digit2: 'cast-big', Digit3: 'channel', Digit4: 'appear', Digit5: 'prayer', Digit6: 'strike' };
      if (names[e.code]) for (const id of sc) callers.play(id, names[e.code], g ?? null);
      else if (e.code === 'KeyT' && e.shiftKey) for (const id of sc) callers.cycleTribe(id); // step 14e: T is a spell now
      return;
    }
    // Step 7e: Shift+1..5 trains the selected Kin (Shieldbearer, Emberthrower, Truthsinger, Shade, Wanderer), Shift+0
    // back to Kin. Selected warriors: 1..6 their actions (at the cursor), V a Shade's disguise (the next tribe's Kin),
    // Shift+V reveal (as if selected by an enemy), T the tribe they are drawn in.
    if (kin.selected.size && e.shiftKey && /^Digit[0-5]$/.test(e.code)) {
      world.issue({ kind: 'train', ids: [...kin.selected], role: Number(e.code.slice(5)) });
      return;
    }
    const war = warriorSelected();
    if (war.length) {
      const g = cam.screenToGround(pointer.x, pointer.y);
      if (/^Digit[1-6]$/.test(e.code)) {
        const n = Number(e.code.slice(5)) - 1;
        for (const u of war) {
          const name = KinView.ROLE_ACTS[u.role]?.[n];
          if (name) roleAct(u.id, name, g ?? null);
        }
        return;
      }
      if (e.code === 'KeyV') {
        for (const u of war) if (u.role === ROLE_SHADE) world.issue(e.shiftKey ? { kind: 'reveal', id: u.id } : { kind: 'disguise', id: u.id, tribe: u.disguisedAs < 0 ? (u.tribe + 1) % 4 : u.disguisedAs === (u.tribe + 3) % 4 ? -1 : (u.disguisedAs + 1) % 4 });
        return;
      }
      if (e.code === 'KeyT') {
        for (const u of war) kin.cycleTribe(u.id);
        return;
      }
    }
    if (kin.selected.size && /^Digit[1-8]$/.test(e.code)) actKey(e.code);
  });
  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    // Step 50: the old clock and campfire keys (T, Y, L, [ ]) are debug keys now, behind ` (T is Guard, L Village life).
    if (!debugKeys()) return;
    if (e.code === 'KeyT' && !(callerSelected().length || warriorSelected().length)) {
      day.evening = false;
      if (skyRun.frame) setClock(day.hour, skyRun.on ? 0 : 1);
      else setClock(day.hour, world.clock.rate ? 0 : RATE_DAY);
    } else if (e.code === 'BracketLeft') setClock(day.hour - 0.5);
    else if (e.code === 'BracketRight') setClock(day.hour + 0.5);
    else if (e.code === 'KeyL') {
      // Step 8 (debug): logs on the nearest campfire; it flares up, then burns down again over the next minutes.
      const f = cam.rig.focus.clone().normalize();
      let best = -1, bd = -2;
      for (const b of world.buildings.list) {
        if (b.type !== 1) continue;
        const d = hutFrame(b).dir;
        const dd = d[0] * f.x + d[1] * f.y + d[2] * f.z;
        if (dd > bd) {
          bd = dd;
          best = b.id;
        }
      }
      if (best >= 0) fuel.set(best, Math.min(1.8, fuelOf(best) + 0.6));
    } else if (e.code === 'KeyY') {
      // Step 8: "evening into night": 16:30 to 23:00 in about 90 s, then the clock holds.
      day.evening = true;
      setClock(16.5, RATE_EVENING);
    }
  });

  // The Hut viewer: one Hut near village 0; the sliders drive what it shows (the rules keep a finished Hut there).
  let viewer: { panel: BuildingPanel; spot: () => { face: number; i: number; j: number } } | null = null;
  if (viewMode) {
    // The Hut's spot (as before step 10a, so its shots compare), and step 10a: a spot where each lodge fits in every
    // facing (the viewer swaps the lodges on it).
    const hutSpot = findHutSpot(world, 0);
    const lodgeSpot = findHutSpot(world, 0, [LODGE_SHIELD, LODGE_EMBER, LODGE_TRUTH, LODGE_SHADE]);
    const spotOf = (building: number): { face: number; i: number; j: number } => (isLodge(building) ? lodgeSpot : hutSpot);
    const atSpot = (b: { i: number; j: number }): boolean => (b.i === hutSpot.i && b.j === hutSpot.j) || (b.i === lodgeSpot.i && b.j === lodgeSpot.j);
    const initial: HutViewState = { building: Number(params.get('building') ?? 0), size: Number(params.get('size') ?? 0), progress: 1, damage: 0, fire: 0, ruin: -1, tribe: 0, facing: Number(params.get('facing') ?? 0), hour: day.hour, use: 0.5, grown: 1 };
    // The Hut or lodge on the viewer's spot (the Campfire and Circle stay where the rules put them).
    // Several changes at once (the tools set building and facing together) place once, with the last state.
    let placeQueued = false;
    const placeViewed = (st: HutViewState): void => {
      if (placeQueued) return;
      placeQueued = true;
      queueMicrotask(() => {
        placeQueued = false;
        for (const b of world.buildings.list) if (isKinBuilt(b.type) && atSpot(b)) world.issue({ kind: 'remove', id: b.id });
        world.issue({ kind: 'place', ...spotOf(st.building), facing: st.facing, progress: 1000, type: isLodge(st.building) ? st.building : HUT });
      });
    };
    placeViewed(initial);
    const panel = new BuildingPanel(initial, (st, key) => {
      if (key === 'facing') placeViewed(st);
      else if (key === 'hour') setClock(st.hour, 0);
      else if (key === 'building') {
        placeViewed(st);
        setTimeout(() => lookAtBuilding(st.building), 250);
      }
    });
    viewer = { panel, spot: () => spotOf(panel.state.building) };
    const spot = hutSpot;
    // Step 8: the viewer shows village 0's Campfire or Spirit Circle too (the rules place them).
    const lookAtBuilding = (type: number): void => {
      const sp = spotOf(type);
      const b = world.buildings.list.find((x) => x.type === type && (type === 0 || isLodge(type) ? x.i === sp.i && x.j === sp.j : true));
      if (!b) return;
      const fr = hutFrame(b);
      const toward = fr.dir.map((v, k) => v - fr.fwd[k] * 0.01) as [number, number, number];
      cam.setView({ dir: fr.dir as [number, number, number], toward, altitude: type === 2 || isLodge(type) ? 18 : 14 });
    };
    if (initial.building) queueMicrotask(() => lookAtBuilding(initial.building));
    const d = [0, 0, 0], e = [0, 0, 0];
    cubeToDir(spot.face, spot.i, spot.j, d);
    cubeToDir(spot.face, spot.i - 1, spot.j, e);
    cam.setView({ dir: d as [number, number, number], toward: e as [number, number, number], altitude: 16 });
  }

  // The animation viewer (?view=unit): one person (any unit, any animation) on flat ground near village 0 (or on a
  // slope), an orbit camera, and the panel. By default the village round it is lived in (Huts, Kin about).
  let unitViewer: UnitViewer | null = null;
  if (unitView) {
    const flat = findFlatSpot(heightField, villageDir(0).toArray());
    const slope = findSlopeSpot(heightField, villageDir(0).toArray());
    const clips = kin.manifest.clips.filter((c) => !c.name.endsWith('+carry')).map((c) => c.name);
    const roleParam = Number(params.get('role') ?? 0) | 0;
    const initial: UnitViewState = {
      unit: Number(params.get('unit') ?? 0), role: roleParam, anim: params.get('anim') ?? 'move:stand', loop: 1, path: 0, rate: 1, act: 0,
      body: Number(params.get('body') ?? 0), skin: 1.5, hair: 2, hairTone: 1, beard: 0, tribe: 0, clip: 0, speed: 0, carry: 0, ik: 1, lod: 0,
      facing: 0, yaw: 20, dist: 3.2, height: 1.3, hour: day.hour, spot: 0,
    };
    const callerActs = ['cast-small', 'cast-big', 'channel', 'appear', 'prayer', 'strike', 'turn-left', 'turn-right', 'flinch', 'knock-back', 'get-up-back', 'die'];
    const legacyActs = ['cast-small', 'cast-big', 'channel', 'appear', 'prayer', 'strike', 'flinch', 'knock-back', 'get-up-back', 'die'];
    const uv: UnitViewer = { panel: null as unknown as UnitPanel, flat, slope, restart: true, held: '', wait: 0, angle: 0 };
    const panel = new UnitPanel(initial, { clips, hairStyles: kin.manifest.hairStyles, callerActs, roleActs: KinView.ROLE_ACTS }, (st, key) => {
      if (key === 'hour') setClock(st.hour, 0);
      if (key === 'unit' || key === 'role' || key === 'anim' || key === 'body' || key === 'spot' || key === 'path') uv.restart = true;
      // Tools (step 7d shots): the old action index plays one of her actions.
      if (key === 'act' && st.act > 0) callers.play(-1, legacyActs[st.act - 1]);
    }, viewerScene, (sc) => {
      const q = new URLSearchParams(location.search);
      const v = panel.state;
      q.set('scene', sc);
      q.set('unit', String(v.unit));
      q.set('role', String(v.role));
      q.set('body', String(v.body));
      q.set('anim', v.anim);
      location.search = q.toString();
    });
    uv.panel = panel;
    unitViewer = uv;
    // Mouse: drag turns round the person, right-drag raises or lowers the eye, the wheel zooms.
    const drag = { on: false, button: 0, x: 0, y: 0 };
    const el = renderer.domElement;
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('pointerdown', (e) => {
      Object.assign(drag, { on: true, button: e.button, x: e.clientX, y: e.clientY });
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener('pointerup', () => {
      drag.on = false;
    });
    el.addEventListener('pointermove', (e) => {
      if (!drag.on) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag.x = e.clientX;
      drag.y = e.clientY;
      const v = panel.state;
      if (drag.button === 0) {
        v.yaw = ((((v.yaw - dx * 0.4) % 360) + 540) % 360) - 180;
        v.height = Math.min(20, Math.max(0.2, v.height + dy * 0.01 * Math.max(1, v.dist / 4)));
      } else v.height = Math.min(20, Math.max(0.2, v.height + dy * 0.02 * Math.max(1, v.dist / 4)));
      panel.showCamera();
    });
    el.addEventListener('wheel', (e) => {
      const v = panel.state;
      v.dist = Math.min(60, Math.max(1.2, v.dist * Math.exp(e.deltaY * 0.001)));
      panel.showCamera();
    }, { passive: true });
  }

  const stats = new PerfStats(gpuInfo);
  stats.standIns = standInCount;
  const overlay = new Overlay(stats, params.get('perf') === '1');

  const resize = (): void => {
    renderer.setSize(window.innerWidth, window.innerHeight);
    cam.setAspect(window.innerWidth / window.innerHeight);
    const pr = renderer.getPixelRatio();
    stats.resolution = `${Math.round(window.innerWidth * pr)} x ${Math.round(window.innerHeight * pr)}`;
  };
  window.addEventListener('resize', resize);
  resize();

  // Step 18: applies graphics settings that work straight away (anti-aliasing and the shadow cascades need a reload).
  const gfxAtStart = { antialias: gfx.antialias, shadows: gfx.shadows === 'low' ? 'low' : 'high', simple: !!gfx.simple };
  const applyGraphics = (g: Graphics): void => {
    gfx = { ...g };
    renderer.setPixelRatio(pixelRatioFor(g.renderScale, window.devicePixelRatio));
    resize();
    post.setEffects({ ao: g.ambientShadows, bloom: g.glow });
    sun.castShadow = g.shadows !== 'off';
    fireOn.shadow = g.fireShadows && params.get('fireshadow') !== '0';
    // Step 21: weak chips light the scene with the 12 nearest fires (torches included), not 32.
    fireLights.limit = presetOf(g) === 'low' || g.renderScale <= 0.6 ? 12 : 32;
    // Step 37: the Lowest preset's simple ground, half-resolution fog-of-war depth (when no ambient shadows read it)
    // and fewer people in full detail.
    terrain.setSimple(!!g.simple);
    post.setPrepassScale(g.simple && !g.ambientShadows ? 0.5 : 1);
    kin.nearMax = g.simple ? 4 : NEAR_MAX;
    kin.closeMax = g.simple ? 30 : MAX_CLOSE;
    // Step 77: far figures animate every 4th frame and people are far figures beyond 80 m on Lowest; no people's
    // shadow copies when nothing casts shadows (sun and campfire both off).
    kin.thinFar = !!g.simple;
    kin.crowdFar = g.simple ? 80 : KIN_LOD_DIST[2];
    kin.shadowsOn = g.shadows !== 'off' || g.fireShadows;
    // Step 77: on Lowest, coarser ground far off and trees as impostors beyond 90 m.
    terrain.setCoarse(!!g.simple);
    trees.setMidEnd(g.simple ? 90 : MID_END);
    if (grassParam === null) {
      ground.grass.mesh.visible = ground.blades.mesh.visible = ground.plants.mesh.visible = ground.big.visible = g.grass > 0;
      if (g.grass > 0) ground.setDensity(g.grass);
    }
    stats.graphics = `${presetOf(g) ? PRESET_NAMES[presetOf(g)!] : 'Custom'} · ${Math.round(renderer.getPixelRatio() * 100)}% pixels${g.antialias ? ' · MSAA' : ''} · shadows ${g.shadows}${g.simple ? ' · simple' : ''}`;
  };
  /** The reload-only settings differ from the ones this page started with. */
  const gfxNeedsReload = (g: Graphics): boolean => g.antialias !== gfxAtStart.antialias || (g.shadows !== 'off' && (g.shadows === 'low' ? 'low' : 'high') !== gfxAtStart.shadows) || !!g.simple !== gfxAtStart.simple;
  applyGraphics(gfx);
  const slowCheck = new SlowCheck();
  if (!gfxAuto) slowCheck.done = true;
  const gfxMenu = new GraphicsMenu(settingsMenu.graphicsSlot, gfx, {
    change: (g) => {
      applyGraphics(g);
      settings.graphics = { ...g };
      settings.graphicsChosen = true;
      saveSettings();
      slowCheck.done = true;
    },
    needsReload: gfxNeedsReload,
  });
  if (gfxNote) graphicsNote(gfxNote);
  /** Step 18: a slow start (over 25 ms a frame for 4 s, once the ground is in) drops one preset, down to Low. */
  const checkSlow = (now: number, frameMs: number): void => {
    if (slowCheck.done || terrain.pending > 0) return;
    if (slowCheck.frame(now, frameMs) !== 'slow') return;
    const next = stepDown(gfx);
    if (!next) {
      slowCheck.done = true;
      return;
    }
    const g = { ...PRESETS[next] };
    applyGraphics(g);
    settings.graphics = { ...g };
    saveSettings();
    gfxMenu.update(g);
    graphicsNote(`The game was running slowly, so graphics are now ${PRESET_NAMES[next]}. Change it in Settings (Esc).`);
  };

  let accumulator = 0;
  let boltShake = 0;
  let spearShake = 0;
  let mountainShake = 0;
  let quakeShake = 0;
  let quakeRollT = 0;
  let flashShown = 0;
  const flashEl = document.createElement('div');
  flashEl.style.cssText = 'position:fixed;inset:0;background:#f4f0ff;opacity:0;pointer-events:none;z-index:5;mix-blend-mode:screen';
  document.body.appendChild(flashEl);
  /** Step 10a, tools: how fast the rules run (village.setSpeed; 1 normal). */
  let simSpeed = 1;
  let last = -1;
  let framesDrawn = 0;
  /** Scripted flight for the speed check: screens per second forward, turn in radians per second. */
  let autopilot: { screensPerSecond: number; turnPerSecond: number } | null = null;

  // Hooks for tools/ (speed check and screenshots).
  const w = window as unknown as Record<string, unknown>;
  Object.defineProperty(w, '__perf', { get: () => ({ ...stats.snapshot(), gpuInfo, tick: world.tick, checksum: world.checksum() }) });
  // Tools: the scene's own parts, to try new looks in the real game (tools/looks).
  if (params.has('studio')) w.__studio = { THREE, tsl: TSL, addons: { mergeGeometries }, scene, huts, groveView, herdView, shoalView, routeMarks, trails, trees, ground, rocks, heightField, world, shown, cam, terrain, plantTextures, kitTextures, textures, renderer, R, foodWorkers, minimap, mapMarkers, mapPanel, hourAt: (dir: V3, hour: number) => { const F = skyRun.frame; setClock(F ? day.hour + hour - localHour(F, frameSun(F, day.hour), dir) : hour, 0); } };
  w.__game = {
    duel,
    /** Step 100, tools: the fronts now (as drawn), the wind, and the weather test page's choices. */
    weather: {
      info: () => ({ level: world.weather.level, fronts: frontsNow.map((f) => ({ ...f, dir: [...f.dir] })), haze: rainMistU.strength.value, sky: skyHere, devils: puffView.devils.map((d) => d.at.toArray()), wind: uWind.value.toArray(), overcast: uOvercast.value, pours: pourView?.count ?? 0 }),
      /** Tools: a dust devil at a direction, for a close look. */
      devil: (dir: readonly number[]) => { puffView.devils.push({ at: new THREE.Vector3(dir[0], dir[1], dir[2]).normalize(), age: 2, life: 600, size: 1 }); },
      test: weatherTest,
      /** Step 156: a flash of lightning now, and what shows. */
      flash: (hold = false) => stormView.flashNow(hold),
      storm: () => stormView.info,
      /** Step 220: a rainbow at once (if the sun and the storm are right for one). */
      rainbow: () => stormView.bow.now(),
    },
    /** Step 78, tools: the wildlife near the camera (counts by species) and putting a group down at a direction. */
    wildlife: {
      info: () => wildView.brain.animals.map((a) => ({ sp: a.sp, stag: a.stag, state: a.state, p: [...a.p], h: [...a.h], alt: a.alt, ground: heightField.groundDir(a.p[0], a.p[1], a.p[2]), speed: a.speed })),
      place: (sp: Species, dir: readonly number[], n: number) => wildView.brain.place(sp, dir, n),
      scare: (dir: readonly number[], m = 30, run = true) => wildView.brain.scareAt(dir, m, run),
      freeze: (on: boolean) => { wildView.brain.frozen = on; if (on) for (const a of wildView.brain.animals) a.grow = 1; },
      groundAt: (d: readonly number[]) => heightField.groundDir(d[0], d[1], d[2]),
      /** Step 98: hold the dolphins mid-leap, one after another (u: 0 .. 1). */
      leap: (u: number) => { wildView.brain.animals.filter((a) => a.sp === 'dolphin').forEach((a, i) => { a.leap = Math.max(0.01, Math.min(0.97, u - i * 0.21)); }); },
      skein: (from: readonly number[], over: readonly number[], n = 9, alt = 22) => {
        // (The geese on the ground make room.)
        const all = wildView.brain.animals;
        for (let i = all.length - 1; i >= 0; i--) if (all[i].sp === 'goose') all.splice(i, 1);
        return wildView.brain.skein(from, over, n, alt);
      },
    },
    /** Step 160, tools: the online match (its Lockstep, the game it feeds), or null. */
    online: net && { net, game: () => netGame, screens: () => screens, match: netMatch },
    /** Step 12a: spells for the tools: fill a tribe, select its Spiritcaller, cast (target: a unit direction), state, costs. */
    /** Step 197, tools: what is heard. */
    sound: () => sound.info,
    /** Step 274, tools: an order as if by the player's own hand. */
    give: (cmd: Command) => byHand.issue(cmd),
    /** Step 15b, tools: the match (sides, out, winner, tallies), the screens, and ending it now for a shot. */
    match: {
      info: () => ({ sides: [...world.match.sides], outAt: [...world.match.outAt], winner: world.match.winner, endedAt: world.match.endedAt, shown: [...world.match.shown], left: world.match.sides.map((v) => world.match.timeLeft(v, world.tick)), stores: world.buildings.list.filter((b) => isStore(b.type) && b.destroyedTick < 0).map((b) => ({ id: b.id, village: world.units.villageOfSite(b) })), tally: world.match.tally.map((t) => ({ ...t })), paused: screens?.paused ?? false, speed: screens?.speedX ?? 1 }),
      /** Step 40: the village you play and each computer rival's village and its foe now. */
      sides: () => ({ player: PLAYER_VILLAGE, rivals: rivals.map((r) => ({ village: r.village, foe: r.foe, waves: r.log.waves, placed: r.log.placed.length })) }),
      begin: (level = 1) => beginMatch(level),
      pause: (on: boolean) => screens?.setPaused(on),
      speed: (x: number) => screens?.setSpeed(x),
      /** Step 16b (shots): the rival's Watch Towers and balloons (directions; a balloon's height in m and who is aboard). */
      rival: () => {
        if (!rival) return null;
        const v = rival.village;
        const unit = (d: readonly number[]): number[] => { const l = Math.hypot(d[0], d[1], d[2]) || 1; return [d[0] / l, d[1] / l, d[2] / l]; };
        const VS = world.units.vessels;
        return {
          village: v,
          towers: world.buildings.list.filter((b) => b.type === TOWER && b.state !== 4 && world.units.villageOfSite(b) === v).map((b) => ({ dir: hutFrame(b).dir, progress: b.progress })),
          balloons: VS.list.filter((x) => x.village === v && x.kind === 1 && x.gone < 0).map((x) => ({ dir: unit(x.p), altM: x.altCm / 100, aboard: VS.aboard(x), grounded: x.grounded })),
          flights: rival.log.flights,
          outposts: rival.log.outposts,
        };
      },
    },
    spells: {
      fill: (v = 0) => world.issue({ kind: 'fillSpells', village: v }),
      charge: (v: number, s: number, on: boolean) => world.issue({ kind: 'spellCharge', village: v, spell: s, on }),
      caller: (v = 0) => world.units.list.find((u) => u.type === CALLER && u.village === v)?.id ?? -1,
      callerInfo: (v = 0) => {
        const u = world.units.list.find((x) => x.type === CALLER && x.village === v);
        return u ? { id: u.id, walking: u.walking, order: u.order, castTick: u.castTick, p: [...u.p] } : null;
      },
      /** 15c, tools: Spirit Bolts in the air, Swarms and Whirlwinds at work. */
      /** Tools: her palms (person space, metres) over a clip's frames, every 4th frame. */
      palmTrack: (clip: string) => {
        const V = callers.people;
        if (!V) return null;
        const out: number[][] = [];
        const z = new THREE.Vector3(), q = new THREE.Quaternion();
        for (let f = 0; f < 400; f += 4) {
          const l = V.palm({ sex: 'woman', feet: z, q, scale: 1, clip, frame: f }, 'l', new THREE.Vector3());
          const r = V.palm({ sex: 'woman', feet: z, q, scale: 1, clip, frame: f }, 'r', new THREE.Vector3());
          if (!l || !r || Number.isNaN(l.x)) break;
          out.push([f, ...l.toArray().map((x) => Math.round(x * 100)), ...r.toArray().map((x) => Math.round(x * 100))]);
        }
        return out;
      },
      magicLive: () => ({ bolts: world.units.bolts.length, swarms: world.units.swarms.length, winds: world.units.winds.length, spear: spellView.spear.counts, embers: spellView.embers.counts, drake: spellView.drake.counts, call: spellView.call.counts, hunger: { ...spellView.hunger.counts, morphs: world.units.spells.morphs.length }, wind: spellView.wind.counts, ward: { on: world.units.list.filter((u) => u.wardT > world.tick).length, hits: world.units.wardHits.length }, mountain: { eruptions: world.units.spells.eruptions.length, bombs: world.units.spells.bombs.length, lava: world.units.spells.lava.active.length, shake: +spellView.mountain.shake.toFixed(2), gloom: +spellView.mountain.gloom.toFixed(2), seg: spellView.mountain.counts.seg, light: Math.round(spellView.mountain.counts.light), fx: spellView.mountain.group.visible }, quake: { ...spellView.quake.counts, shake: +quakeShake.toFixed(2) } }),
      /** Step 31 (tools): Fire Mountain's look on or off. */
      mountainFx: (on: boolean) => { spellView.mountain.group.visible = on; },
      select: (v = 0) => {
        kin.selected.clear();
        const id = world.units.list.find((u) => u.type === CALLER && u.village === v)?.id;
        if (id !== undefined) kin.selected.add(id);
        return id ?? -1;
      },
      aim: (s: number) => spellInput.aim(s),
      /** Spell book: the Spell Test Range (null when off): where her band stands and the rival village (directions). */
      range: () => (spellTest ? { stand: spellTest.stand, rival: spellTest.rival, started: spellTest.isStarted } : null),
      cast: (s: number, dir: number[], v = 0) => {
        const id = world.units.list.find((u) => u.type === CALLER && u.village === v)?.id;
        const l = Math.hypot(dir[0], dir[1], dir[2]);
        if (id !== undefined) world.issue({ kind: 'cast', id, spell: s, target: [Math.round((dir[0] / l) * SPHERE_UNITS), Math.round((dir[1] / l) * SPHERE_UNITS), Math.round((dir[2] / l) * SPHERE_UNITS)] });
      },
      pray: (ids: number[]) => world.issue({ kind: 'pray', ids }),
      spots: (v = 0) => spellSpots(world, v, villageDir(v).toArray()),
      ghost: () => ({ visible: spellGhost.mesh.visible, aiming: spellInput.aiming, land: spellGhost.land.group.visible ? spellGhost.land.tris : 0 }),
      circle: (v = 0) => {
        const c = world.units.circleCentreOf(v);
        return c ? new THREE.Vector3(c[0], c[1], c[2]).normalize().toArray() : null;
      },
      /** A unit direction on the ground to screen pixels (CSS). */
      toScreen: (d: number[]) => {
        const v = new THREE.Vector3(d[0], d[1], d[2]).normalize();
        v.multiplyScalar(R + heightField.groundDir(v.x, v.y, v.z)).project(cam.camera);
        return [((v.x + 1) / 2) * innerWidth, ((1 - v.y) / 2) * innerHeight];
      },
      state: () => {
        const S = world.units.spells;
        return { tribes: S.tribes.map((t) => ({ ...t, stored: [...t.stored], charges: [...t.charges], on: [...t.on] })), morphs: S.morphs.length, lava: S.lava.active.length, finished: S.finished.map((f) => ({ ...f })), names: SPELL_NAMES };
      },
      costs: () => ({ redo: spellView.redoCost.map((c) => ({ ...c })), seaWorst: spellView.seaWorst, lavaWorst: spellView.lavaWorst }),
      resetCosts: () => {
        for (const c of spellView.redoCost) Object.assign(c, { ms: 0, worst: 0, n: 0 });
        spellView.seaWorst = spellView.lavaWorst = 0;
      },
    },
    /** Step 247, tools: the player's buildings (where, who lives there, what is in store), days passed by at once, warriors sent to a fire. */
    homes: {
      list: () => world.buildings.list.filter((b) => world.units.villageOfSite(b) === PLAYER_VILLAGE).map((b) => ({ id: b.id, type: b.type, size: b.size, done: b.progress >= PROGRESS_FULL, dir: hutFrame(b).dir, folk: world.units.residents.get(b.id) ?? 0, light: world.units.homeLight.get(b.id) ?? 0, wood: world.woods.pile.get(b.id) ?? 0 })),
      groves: () => world.units.food.groves.map((g) => { const l = Math.hypot(...g.p); return g.p.map((x) => x / l); }),
      place: (type: number) => { const sp = findHutSpot(world, PLAYER_VILLAGE, [type]); world.issue({ kind: 'place', ...sp, facing: 0, progress: 1000, type }); return sp; },
      kinds: { store: STOREHOUSE, fire: CAMPFIRE },
      skip: (ticks: number) => { for (let k = 0; k < ticks; k++) world.step(); },
      fireside: (fire: number, n: number) => {
        const ids = world.units.list.filter((u) => u.village === PLAYER_VILLAGE && u.type !== CALLER).slice(0, n).map((u) => u.id);
        world.issue({ kind: 'train', ids, role: 1 });
        world.issue({ kind: 'fireside', ids, fire });
      },
    },
    setView: (v: ViewSpec) => cam.setView(v),
    setEdgeScroll: (on: boolean) => {
      settings.edgeScroll = cam.edgeScroll = on;
      saveSettings();
    },
    screenToGround: (x: number, y: number) => cam.screenToGround(x, y)?.toArray() ?? null,
    camera: () => ({ altitude: cam.rig.altitude, tilt: cam.rig.tiltDeg, eye: cam.rig.eye.toArray(), clearance: cam.rig.eyeClearance() }),
    /** Where a point (unit direction, metres from the planet's middle) stands on the screen, in page pixels. */
    toScreen: (d: number[], m: number) => { const q = new THREE.Vector3(d[0], d[1], d[2]).multiplyScalar(m).project(cam.camera); return [((q.x + 1) / 2) * innerWidth, ((1 - q.y) / 2) * innerHeight]; },
    setOverlay: (v: boolean) => overlay.setVisible(v),
    startRecording: () => stats.startRecording(),
    stopRecording: () => stats.stopRecording(),
    standInDir: (i: number) => {
      const u = world.units.list[i];
      return u ? [u.p[0] / SPHERE_UNITS, u.p[1] / SPHERE_UNITS, u.p[2] / SPHERE_UNITS] : null;
    },
    /** Step 7b: the Kin (rules and drawing). */
    /** Step 7d: the Spiritcallers (ids are unit ids; target a world point). */
    caller: {
      list: () => world.units.list.filter((u) => u.type === CALLER).map((u) => ({ id: u.id, tribe: u.tribe, p: [...u.p], state: u.state })),
      play: (id: number, name: string, x?: number, y?: number, z?: number) => callers.play(id, name, x === undefined ? null : new THREE.Vector3(x, y, z)),
      tribe: (id: number, t: number) => callers.tribeOf.set(id, t),
      info: (id: number) => callers.info(id),
      stats: () => callers.stats,
      /** Step 13b: her own draws (garments, staves, glows) and CPU (ms) this frame. */
      draws: () => ({ draws: callers.peopleDraws, ms: callers.peopleMs }),
      show: (people: boolean, staffs: boolean) => { spiritShow.people = people; if (spiritShow.staffs) spiritShow.staffs.visible = staffs; },
      move: (ids: number[], x: number, y: number, z: number) => world.issue({ kind: 'moveUnits', ids, target: toSphere(new THREE.Vector3(x, y, z)) }),
      select: (ids: number[]) => { kin.selected.clear(); for (const id of ids) kin.selected.add(id); },
      setViewer: (v: CallerView['viewer']) => { callers.viewer = v; },
      lookFrom: (v: { pos: number[]; target: number[]; up: number[] } | null) => { camOverride = v; },
      spawnAt: (village: number, n: number) => { for (let i = 0; i < n; i++) world.issue({ kind: 'spawnCaller', village }); },
      lights: () => callers.lights.map((l) => ({ i: l.intensity, d: l.distance, p: l.position.toArray() })),
    },
    /**
     * Step 16a (preview, tools): a finished Dock on the coast nearest village 0, a finished Balloon Hut, a canoe on the
     * water by the pier and a balloon in the air beside the hut (the vessels are drawn only: their rules come later).
     */
    vessels: {
      preview: (v = 0) => {
        const c = world.terrain.villages[v];
        let dock: { face: number; i: number; j: number; facing: number } | null = null;
        for (let ring = 2; ring < 70 && !dock; ring++)
          for (let a = 0; a < 8 * ring && !dock; a++) {
            const i = c.i + Math.round(Math.cos((a / (8 * ring)) * Math.PI * 2) * ring);
            const j = c.j + Math.round(Math.sin((a / (8 * ring)) * Math.PI * 2) * ring);
            for (const f of [0, 2, 4, 6]) if (!dock && world.buildings.check(c.face, i, j, f, true, DOCK).result === 'ok') dock = { face: c.face, i, j, facing: f };
          }
        if (dock) world.issue({ kind: 'place', ...dock, progress: 1000, type: DOCK });
        const hut = findHutSpot(world, v, [BALLOON_HUT]);
        world.issue({ kind: 'place', ...hut, facing: 0, progress: 1000, type: BALLOON_HUT });
        world.step();
        const out: { dock: number[] | null; dockFwd: number[] | null; hut: number[] | null; canoe: number[] | null; balloon: number[] | null } = { dock: null, dockFwd: null, hut: null, canoe: null, balloon: null };
        vesselPreview.length = 0;
        const along = (fr: { dir: number[]; fwd: number[] }, fwdM: number, sideM: number): number[] => {
          const u = fr.dir, z = fr.fwd;
          const x = [u[1] * z[2] - u[2] * z[1], u[2] * z[0] - u[0] * z[2], u[0] * z[1] - u[1] * z[0]];
          const d = u.map((q, k) => q + (z[k] * fwdM + x[k] * sideM) / R);
          const l = Math.hypot(d[0], d[1], d[2]);
          return d.map((q) => q / l);
        };
        const base = { size: 0, fromSize: -1, progress: 1, finished: true, damage: 0, fire: 0, ruinS: -1, tribe: v % 4, use: 1, scale: [1, 1] };
        const db = world.buildings.list.find((b) => b.type === DOCK);
        if (db) {
          const fr = hutFrame(db);
          out.dock = fr.dir;
          out.dockFwd = fr.fwd;
          const cd = along(fr, 5.2, 2.6);
          out.canoe = cd;
          vesselPreview.push({ key: -900001, type: CANOE_T, dir: cd, fwd: fr.fwd, levelM: 0.02, ...base });
        }
        const hb = world.buildings.list.find((b) => b.type === BALLOON_HUT);
        if (hb) {
          const fr = hutFrame(hb);
          out.hut = fr.dir;
          const bd = along(fr, -3, 9);
          out.balloon = bd;
          vesselPreview.push({ key: -900002, type: BALLOON_T, dir: bd, fwd: fr.fwd, levelM: heightField.groundDir(bd[0], bd[1], bd[2]) + 9, ...base });
        }
        return out;
      },
      /**
       * Step 16a (tools, shots): after preview(v): the drawn-only vessels are swapped for real ones: a canoe by the
       * pier with five Kin sitting in it, and a balloon beside the hut with two aboard, sent up to hover.
       */
      live: (v = 0) => {
        const out = { canoe: null as number[] | null, canoeFwd: null as number[] | null, balloon: null as number[] | null, balloonAltM: 0, aboard: 0 };
        const unit = (d: readonly number[]): number[] => { const l = Math.hypot(d[0], d[1], d[2]) || 1; return [d[0] / l, d[1] / l, d[2] / l]; };
        const shown = [...vesselPreview];
        vesselPreview.length = 0;
        const U = world.units, VS = U.vessels, g = U.graph;
        const toS = (d: number[]): number[] => d.map((x) => Math.round(x * SPHERE_UNITS));
        const free = () => U.list.filter((u) => u.village === v && u.type !== CALLER && u.state === ALIVE && !u.vessel && !u.inside);
        const take = (vid: number, n: number) => {
          const ids = free().slice(0, n).map((u) => u.id);
          world.issue({ kind: 'board', ids, vessel: vid });
          for (let k = 0; k < 1200 && ids.some((id) => !U.byId(id)?.vessel); k++) world.step();
          return ids.filter((id) => U.byId(id)?.vessel === vid).length;
        };
        const c = shown.find((t) => t.type === CANOE_T);
        if (c) {
          let at = toS([...c.dir]);
          const pt = g.locate(at);
          // Moored where people can step in (as the maker leaves a new canoe): by the shore, off the Dock.
          const f = VS.floats(pt) ? pt : VS.floatNear(pt);
          const m = f >= 0 ? VS.mooring(f, null) : -1;
          if (m >= 0) at = VS.posOf(m);
          else if (f >= 0) at = VS.posOf(f);
          world.issue({ kind: 'spawnVessel', village: v, vkind: 0, at: at as [number, number, number] });
          world.step();
          const vs = VS.list[VS.list.length - 1];
          if (vs) { out.aboard += take(vs.id, 5); out.canoe = unit(vs.p); out.canoeFwd = unit(vs.h); }
        }
        const bt = shown.find((t) => t.type === BALLOON_T);
        if (bt) {
          world.issue({ kind: 'spawnVessel', village: v, vkind: 1, at: toS([...bt.dir]) as [number, number, number] });
          world.step();
          const vs = VS.list[VS.list.length - 1];
          if (vs && vs.kind === 1) {
            out.aboard += take(vs.id, 2);
            const to = toS(bt.dir.map((x, k) => x + (bt.fwd[k] * 8) / R)) as [number, number, number];
            world.issue({ kind: 'sail', village: v, vessel: vs.id, target: to });
            for (let k = 0; k < 120; k++) world.step();
            out.balloon = unit(vs.p);
            out.balloonAltM = vs.altCm / 100;
          }
        }
        return out;
      },
      /** Step 238 (tools, shots): where a village's canoe is and faces now; far: it is sent that many steps out over the water. */
      canoe: (v = 0, far = 0) => {
        const VS = world.units.vessels, vs = VS.list.find((x) => x.village === v && x.kind === 0 && VS.aboard(x) > 0);
        if (!vs) return null;
        if (far > 0) {
          const way = VS.search(vs.point, (pt) => VS.floats(pt) && --far <= 0, (pt) => VS.floats(pt), 60000);
          if (way?.length) world.issue({ kind: 'sail', village: v, vessel: vs.id, target: VS.posOf(way[way.length - 1]) });
        }
        const unit = (d: readonly number[]): number[] => { const l = Math.hypot(d[0], d[1], d[2]) || 1; return [d[0] / l, d[1] / l, d[2] / l]; };
        return { dir: unit(vs.p), fwd: unit(vs.h), speed: vs.speed, aboard: VS.aboard(vs) };
      },
    },
    /** Step 14d: tools: a finished Watch Tower near village v, and a Shieldbearer sent up it. */
    tower: {
      place: (v = 0) => {
        const sp = findHutSpot(world, v, [TOWER]);
        world.issue({ kind: 'place', ...sp, facing: 0, progress: 1000, type: TOWER });
        return sp;
      },
      man: (v = 0) => {
        const b = world.buildings.list.find((x) => x.type === TOWER && x.progress >= PROGRESS_FULL);
        if (!b) return -1;
        b.village = v;
        const own = world.units.list.filter((u) => u.village === v && u.type !== CALLER && u.role === 0);
        const fr = hutFrame(b).dir;
        own.sort((a, z) => Math.hypot(a.p[0] / SPHERE_UNITS - fr[0], a.p[1] / SPHERE_UNITS - fr[1], a.p[2] / SPHERE_UNITS - fr[2]) - Math.hypot(z.p[0] / SPHERE_UNITS - fr[0], z.p[1] / SPHERE_UNITS - fr[1], z.p[2] / SPHERE_UNITS - fr[2]));
        const ids = own.slice(0, 1).map((u) => u.id);
        world.issue({ kind: 'train', ids, role: 1 });
        world.issue({ kind: 'postTower', ids, tower: b.id });
        return b.id;
      },
      info: () => world.buildings.list.filter((b) => b.type === TOWER).map((b) => ({ id: b.id, progress: b.progress, dir: hutFrame(b).dir, manned: world.units.list.some((u) => u.onTower && u.tower === b.id) })),
      /** Step 277: tools: a Storehouse of the player's, finished at once, on the first free Food Source of a kind (its id, 0: none). */
      store: (kind: number) => {
        const F = world.units.food, g = F.groves.find((x) => x.kind === kind && !world.units.holder(x.id));
        if (!g) return 0;
        world.issue({ kind: 'placeHut', village: PLAYER_VILLAGE, face: g.face, i: g.i, j: g.j, facing: g.facing, ids: [], type: STOREHOUSE, source: g.id });
        world.step();
        const b = world.units.holder(g.id);
        if (b) world.issue({ kind: 'advance', id: b.id, amount: PROGRESS_FULL });
        return b?.id ?? 0;
      },
      /** Step 277: the player's Storehouses: where the platform of each one's tower is, and who is up there. */
      stores: () => world.buildings.list.filter((b) => isStore(b.type) && world.units.towerReady(b) && world.units.villageOfSite(b) === PLAYER_VILLAGE).map((b) => { const at = onPlatform(b); return { id: b.id, mid: hutFrame(b).dir, fwd: hutFrame(b).fwd, dir: at.dir.toArray(), m: R + at.groundM, up: world.units.towerFolk(b.id).filter((u) => u.onTower).map((u) => u.id) }; }),
    },
    kin: {
      stats: () => ({ ...kin.stats, ...unitTimes, count: world.units.list.length }),
      /** 13a-fix, tools: the selected units' ids, and the selected building (-1: none). */
      selectedIds: () => [...kin.selected],
      selectedHut: () => build.hutId,
      resetTimes: () => Object.assign(unitTimes, { steerMs: 0, steerTicks: 0, animMs: 0, steerWorstMs: 0, pathMs: 0, pathWorstMs: 0 }),
      /** Step 7c: the GPU crowd poses read back: worst bone length ratio and the gap from the CPU maths. */
      poseCheck: () => kin.poseCheck(renderer),
      /** Step 7c, tools: hold the viewer pose (t s, optionally faded into another clip), and the pre-7c blend. */
      setViewerFix: (fix: { t: number; fade?: string; w?: number } | null) => { kin.viewerFix = fix; },
      setLegacyBlend: (on: boolean) => { kin.legacyBlend = on; },
      /** Step 7c, tools: the viewer's clip list and one clip's manifest entry. */
      clipNames: () => kin.manifest.clips.filter((c) => !c.name.endsWith('+carry')).map((c) => c.name),
      clipInfo: (name: string) => kin.manifest.clips.find((c) => c.name === name),
      list: () => world.units.list.filter((u) => u.type !== CALLER).map((u) => ({ id: u.id, action: u.action, order: u.order, carrying: u.carrying, running: u.running, tribe: u.tribe, appearance: u.appearance, activity: u.activity, group: u.group, speaking: u.speaking, p: [...u.p] })),
      /** Step 7b2: sends the selected Kin (or the given ids) on a task run; village life shares (standing, strolling, talking). */
      taskRun: (ids?: number[]) => world.issue({ kind: 'taskRun', ids: ids ?? [...kin.selected] }),
      lifeShares: () => world.units.lifeShares(),
      person: (id: number) => kin.personAt(id),
      /** Step 225, tools: how someone worships their Shaman now. */
      worship: (id: number) => kin.worshipOf(id),
      /** Step 13a: the new people this frame (crowd, near, props, draws, triangles). */
      people: () => ({ ...people.stats }),
      issue: (cmd: Parameters<typeof world.issue>[0]) => world.issue(cmd),
      /** Step 7c: a debug action key for the selected Kin ('Digit1'..'Digit8'); a blast at a world point. */
      actKey: (code: string) => actKey(code),
      blastAt: (x: number, y: number, z: number) => world.issue({ kind: 'blast', centre: toSphere(new THREE.Vector3(x, y, z)) }),
      fx: () => kin.fx.count,
      /** Step 7e: train (role), a role's action (at a world point), a person's role state, the role actions; fire. */
      train: (ids: number[], role: number) => world.issue({ kind: 'train', ids, role }),
      roleAct: (id: number, name: string, at?: number[]) => roleAct(id, name, at ? new THREE.Vector3(at[0], at[1], at[2]) : null),
      sitters: (id: number) => kin.sittersOf(id),
      isMan: (id: number) => kin.roleInfo(id)?.man ?? false,
      showFire: (on: boolean) => { kin.fire.group.visible = on; },
      roleInfo: (id: number) => kin.roleInfo(id),
      roleActs: () => KinView.ROLE_ACTS,
      cycleTribe: (id: number) => kin.cycleTribe(id),
      fire: () => ({ particles: kin.fire.count, fireballs: kin.fire.fireballs, blazes: kin.fire.blazesOn, ms: kin.fireMs }),
      units: () => world.units.list.filter((u) => u.type !== CALLER).map((u) => ({ id: u.id, role: u.role, disguisedAs: u.disguisedAs, tribe: u.tribe, p: [...u.p] })),
      /** Step 7c, tools: the drawn ground's height (m, below 0 under the sea) under a direction. */
      groundAt: (x: number, y: number, z: number) => heightField.groundDir(x, y, z),
      select: (ids: number[]) => {
        kin.selected.clear();
        for (const id of ids) kin.selected.add(id);
      },
      view: (v: Partial<UnitViewState>) => unitViewer?.panel.set(v),
      viewState: () => unitViewer?.panel.state ?? null,
      /** Rules units per planet radius (move targets are directions times this). */
      sphereUnits: SPHERE_UNITS,
      setIk: (on: boolean) => {
        kin.ik = on;
      },
      manifest: () => ({ clips: kin.manifest.clips.map((c) => ({ name: c.name, frames: c.frames, speed: c.speed, source: c.source })), bodies: kin.manifest.bodies.map((b) => ({ name: b.name, height: b.height, tris: b.lods.map((l) => l.iCount / 3) })) }),
    },
    /** Step 9a: wood, trees and orders (tools). */
    wood: {
      /** Per tribe wood; the trees not standing whole (id, state, logs); the starting Storehouses (building id, village, logs, direction). */
      state: () => {
        const w = world.woods;
        return {
          wood: [...w.wood],
          cut: w.cutTotal,
          ground: w.ground.length,
          active: w.active.map((t) => ({ t, state: w.state[t], logs: w.logs[t], since: w.since[t] })),
          piles: world.buildings.list.filter((b) => world.units.piles.some((q) => q?.id === b.id)).map((b) => ({ id: b.id, village: world.units.piles.findIndex((q) => q?.id === b.id), logs: w.pile.get(b.id) ?? 0, dir: hutFrame(b).dir })),
        };
      },
      /** Trees near a direction (world), nearest first: [tree, metres]. */
      treesNear: (dir: number[], m: number) => {
        const d = new THREE.Vector3(dir[0], dir[1], dir[2]).normalize();
        const out: [number, number][] = [];
        const t = world.trees;
        for (let k = 0; k < t.count; k++) {
          const v = new THREE.Vector3(t.pos[k * 3], t.pos[k * 3 + 1], t.pos[k * 3 + 2]).normalize();
          const dm = v.distanceTo(d) * R;
          if (dm < m && world.woods.hasWork(k)) out.push([k, dm]);
        }
        return out.sort((a, b) => a[1] - b[1]);
      },
      treeKind: (k: number) => world.trees.species[k],
      /** The tree's base (world) and up direction. */
      treePos: (k: number) => {
        const v = new THREE.Vector3().setFromMatrixPosition(trees.placedMatrix(k, new THREE.Matrix4()));
        return v.toArray();
      },
      /** Orders as the player gives them (the ids must be village 0 Kin). */
      chop: (ids: number[], tree: number, queue = false) => {
        world.issue({ kind: 'chop', ids, tree, queue });
        orderMarkers.markTree(tree);
      },
      move: (ids: number[], x: number, y: number, z: number, queue = false) => world.issue({ kind: 'moveUnits', ids, target: toSphere(new THREE.Vector3(x, y, z)), queue }),
      stop: (ids: number[]) => world.issue({ kind: 'stop', ids }),
      life: (ids: number[]) => world.issue({ kind: 'wander', ids, on: true }),
      /** Sets a woodpile's count straight (tools: the 5 / 20 / 60 log shots; not deterministic play). */
      setPile: (id: number, logs: number) => {
        const w = world.woods;
        const b = world.buildings.list.find((x) => x.id === id);
        if (!b) return;
        const tribe = world.units.piles.findIndex((q) => q?.id === id) & 3;
        w.wood[tribe] += logs - (w.pile.get(id) ?? 0);
        w.pile.set(id, logs);
      },
      own: () => world.units.list.filter((u) => u.village === PLAYER_VILLAGE && u.type !== CALLER).map((u) => u.id),
      work: () => world.units.list.filter((u) => u.village === PLAYER_VILLAGE && u.type !== CALLER).map((u) => ({ id: u.id, order: u.order, job: u.job, tree: u.tree, log: u.log, queue: u.queue.length, p: [...u.p] })),
      counts: (v = PLAYER_VILLAGE) => world.units.workCounts(v),
      paths: () => ({ worstTick: world.units.paths.worstTick, searches: world.units.paths.searches, expanded: world.units.paths.expanded }),
      setDebug: (on: boolean) => {
        if (orders.debug !== on) window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Backquote' }));
      },
      setShift: (on: boolean) => {
        orders.shift = on;
      },
      /** A tree's first chopper's side (rules units, from the tree toward them; 0 when unclaimed). */
      side: (t: number) => [world.woods.side[t * 3], world.woods.side[t * 3 + 1], world.woods.side[t * 3 + 2]],
      /** Tools: runs n rules ticks at once (to show regrowth without waiting minutes). */
      skip: (n: number) => {
        for (let i = 0; i < n; i++) stepWorld();
      },
      orders,
    },
    /** Step 9b: Huts, sites, housing and births (tools). */
    /** Step 144, tools: the food groves, a finished Storehouse beside one, every grove drawn as one terrain's. */
    food: {
      groves: () => world.units.food.groves.map((g) => ({ id: g.id, owner: g.owner, terrain: g.terrain, dir: [...g.p], point: g.point })),
      store: (id: number, v = PLAYER_VILLAGE, wood = 40) => {
        const g = world.units.food.grove(id)!, G = world.units.graph;
        const d = (p: number): number => Math.hypot(G.pos[p * 3] - g.p[0], G.pos[p * 3 + 1] - g.p[1], G.pos[p * 3 + 2] - g.p[2]) * (R / SPHERE_UNITS);
        const near = Array.from({ length: G.count }, (_, p) => p).filter((p) => d(p) < 36).sort((p, q) => d(p) - d(q));
        for (const p of near)
          for (const f of [0, 2, 4, 6]) {
            const face = G.face[p], i = G.idx[p] % (GRID_N + 1), j = Math.trunc(G.idx[p] / (GRID_N + 1));
            if (world.units.canPlaceHut(v, face, i, j, f, STOREHOUSE) !== 'ok') continue;
            world.issue({ kind: 'placeHut', village: v, face, i, j, facing: f, ids: [], type: STOREHOUSE });
            world.step();
            const b = world.buildings.list[world.buildings.list.length - 1];
            world.issue({ kind: 'advance', id: b.id, amount: PROGRESS_FULL });
            world.step();
            for (let n = 0; n < wood; n++) world.woods.deliver(b.id, v);
            return { id: b.id, ...hutFrame(b) };
          }
        return null;
      },
      showAs: (terrain: number) => groveView.showAs(terrain),
      /** Step 254, tools: logs into a store. */
      logs: (id: number, n: number) => { for (let k = 0; k < n; k++) world.woods.deliver(id, PLAYER_VILLAGE); },
      sources: () => build.knownSources().map((id) => ({ id, held: world.units.holder(id)?.id ?? 0, dir: world.units.food.grove(id)!.p })),
    },
    village: {
      state: () => ({
        tick: world.tick,
        wood: [...world.woods.wood],
        kin: [...world.units.population],
        housing: [...world.units.housing],
        births: world.units.births.length,
        birthsShown: birthFx.shown,
        busy: [...world.units.busy],
        lodges: world.buildings.list.filter((b) => isLodge(b.type)).map((b) => ({ id: b.id, type: b.type, progress: b.progress, crew: world.units.crewOf(b.id), siteWood: b.siteWood, woodUsed: b.woodUsed, woodNeed: b.woodNeed, levelWork: b.levelWork, levelNeed: b.levelNeed, dir: hutFrame(b).dir })),
        huts: world.buildings.list.filter((b) => b.type === HUT).map((b) => ({
          id: b.id, village: world.units.villageOfSite(b), size: b.size, fromSize: b.fromSize, progress: b.progress, kin: b.kin,
          siteWood: b.siteWood, woodUsed: b.woodUsed, woodNeed: b.woodNeed, levelStep: b.levelStep, crew: world.units.crewOf(b.id),
          residents: world.units.residents.get(b.id) ?? 0, cap: world.units.capOf(b), occupants: world.units.occupants.get(b.id) ?? 0, birthT: b.birthT, dir: hutFrame(b).dir,
          trees: b.trees.length, face: b.face, cells: [...b.cells], facing: b.facing,
        })),
      }),
      /** Valid Hut plots for a village, nearest its centre first (face, i, j, facing): rings of grid points. */
      findPlots: (v: number, n: number, from = 5, spacing = 7) => {
        const c = world.terrain.villages[v];
        const out: { face: number; i: number; j: number; facing: number }[] = [];
        for (let ring = from; ring <= 30 && out.length < n; ring++)
          for (let a = 0; a < 8 * ring && out.length < n; a++) {
            const side = Math.trunc(a / (2 * ring)), k = a % (2 * ring);
            const [di, dj] = side === 0 ? [ring, -ring + k] : side === 1 ? [ring - k, ring] : side === 2 ? [-ring, ring - k] : [-ring + k, -ring];
            const pi = c.i + di, pj = c.j + dj;
            if (out.some((p) => Math.max(Math.abs(p.i - pi), Math.abs(p.j - pj)) < spacing)) continue;
            for (const facing of [0, 2, 4, 6]) {
              if (world.units.canPlaceHut(v, c.face, pi, pj, facing) !== 'ok') continue;
              out.push({ face: c.face, i: pi, j: pj, facing });
              break;
            }
          }
        return out;
      },
      place: (v: number, p: { face: number; i: number; j: number; facing: number }, ids: number[] = []) =>
        world.issue({ kind: 'placeHut', village: v, face: p.face, i: p.i, j: p.j, facing: p.facing, ids }),
      build: (ids: number[], site: number) => world.issue({ kind: 'build', ids, site }),
      cancel: (id: number) => world.issue({ kind: 'cancelSite', id }),
      /** Step 12b, tools: one step of damage to a building; what each site's work is (as its panel says); Kin by job. */
      damage: (id: number) => world.issue({ kind: 'damage', id }),
      canPlace: (v: number, p: { face: number; i: number; j: number }, facing: number, type = HUT) => world.units.canPlaceHut(v, p.face, p.i, p.j, facing, type),
      jobs: () => world.units.list.filter((u) => u.village === PLAYER_VILLAGE && u.type === 0 && u.state === 0).map((u) => ({ id: u.id, order: u.order, job: u.job, site: u.site, forSite: u.forSite, carrier: u.carrier, self: u.self })),
      work: () => {
        const U = world.units;
        const sites = world.buildings.list.filter((b) => U.siteOpen(b) || U.repairable(b)).map((b) => ({ id: b.id, type: b.type, open: U.siteOpen(b), health: b.health, progress: b.progress, need: U.needOf(b), crew: U.crewOf(b.id), incoming: b.incoming, siteWood: b.siteWood, dir: hutFrame(b).dir }));
        const own = U.list.filter((u) => u.village === PLAYER_VILLAGE && u.type === 0 && u.state === 0);
        return { sites, self: own.filter((u) => u.self).length, carriers: own.filter((u) => u.carrier).length, forSite: own.filter((u) => u.forSite).length, idle: U.workCounts(PLAYER_VILLAGE).idle };
      },
      setBusy: (v: number, on: boolean) => world.issue({ kind: 'setBusy', village: v, on }),
      setup: (v: number, huts: number, kinN: number, wood: number) => world.issue({ kind: 'setupVillage', village: v, huts, kin: kinN, wood }),
      addWood: (v: number, n: number) => {
        const p = world.units.piles[v];
        if (p) world.woods.addStart(p.id, v & 3, n);
      },
      /** The interface: start placing (the ghost follows the mouse), turn it, select a Hut, the settings menu. */
      startPlacing: (facing = 0, type = HUT) => {
        build.startHut(type);
        ghost.facing = facing;
      },
      stopPlacing: () => build.stop(),
      ghost: () => ghost.last,
      selectHut: (id: number) => {
        kin.selected.clear();
        build.hutId = id;
      },
      settings: (on: boolean) => settingsMenu.show(on),
      ruleTimes: () => ({ ...ruleTimes, avg: ruleTimes.n ? ruleTimes.ms / ruleTimes.n : 0 }),
      resetRuleTimes: () => Object.assign(ruleTimes, { ms: 0, n: 0, worst: 0 }),
      groupSet: () => orders.groupSet,
      groundRedo: () => groundRedoLog,
      /** Shows every Hut at its rules progress at once (the drawn progress normally eases in; for screenshots). */
      snapHuts: () => huts.snap(),
      /**
       * Step 10a, tools: the four lodges round village 0 (plots found ring by ring, 9 cells apart from each other and
       * the buildings there): finished at once, or as sites the nearest idle Kin build (with 60 wood and Busy on).
       */
      placeLodges: (finish: boolean) => {
        const v = PLAYER_VILLAGE;
        const c = world.terrain.villages[v];
        const taken = world.buildings.list.map((b) => ({ i: b.i, j: b.j }));
        const out: { type: number; i: number; j: number; facing: number }[] = [];
        for (const type of [LODGE_SHIELD, LODGE_EMBER, LODGE_TRUTH, LODGE_SHADE]) {
          let done = false;
          for (let ring = 6; ring <= 30 && !done; ring++)
            for (let a = 0; a < 8 * ring && !done; a++) {
              const side = Math.trunc(a / (2 * ring)), k = a % (2 * ring);
              const [di, dj] = side === 0 ? [ring, -ring + k] : side === 1 ? [ring - k, ring] : side === 2 ? [-ring, ring - k] : [-ring + k, -ring];
              const pi = c.i + di, pj = c.j + dj;
              if (taken.some((p) => Math.max(Math.abs(p.i - pi), Math.abs(p.j - pj)) < 7)) continue;
              // Facing the village middle (the nearest of the 8 ways).
              const facing = (((Math.round(Math.atan2(-dj, -di) / (Math.PI / 4)) % 8) + 8) % 8);
              if (world.units.canPlaceHut(v, c.face, pi, pj, facing, type) !== 'ok') continue;
              // A finished lodge is placed outright (no Kin fell the plot's trees first): it needs a clear plot.
              if (finish && world.buildings.check(c.face, pi, pj, facing, false, type).result !== 'ok') continue;
              if (finish) world.issue({ kind: 'place', face: c.face, i: pi, j: pj, facing, progress: 1000, type });
              else world.issue({ kind: 'placeHut', village: v, face: c.face, i: pi, j: pj, facing, ids: [], type });
              taken.push({ i: pi, j: pj });
              out.push({ type, i: pi, j: pj, facing });
              done = true;
            }
        }
        if (!finish) {
          const p = world.units.piles[v];
          if (p) world.woods.addStart(p.id, v & 3, 60);
          world.issue({ kind: 'setBusy', village: v, on: true });
        }
        return out;
      },
      /** The middle of the lodges (a direction), and one lodge's direction by type. */
      lodgeCentre: () => {
        const s = [0, 0, 0];
        for (const b of world.buildings.list) if (isLodge(b.type)) hutFrame(b).dir.forEach((x, k) => (s[k] += x));
        const n = Math.hypot(s[0], s[1], s[2]) || 1;
        return s.map((x) => x / n);
      },
      lodgeDir: (type: number) => {
        const b = world.buildings.list.find((x) => x.type === type);
        return b ? hutFrame(b).dir : null;
      },
      /** Lodges finished so far. */
      lodgesDone: () => world.buildings.list.filter((b) => isLodge(b.type) && b.progress >= PROGRESS_FULL).length,
      /** Tools: the rules run this many times as fast (the build video); 1 is normal. */
      setSpeed: (n: number) => {
        simSpeed = Math.max(0, Math.min(16, n));
      },
      /** Step 11a, tools: run the rules n ticks at once (the software-GPU shots, where a frame takes seconds), and the
       *  fireballs in the air now. */
      runTicks: (n: number) => {
        for (let k = 0; k < n; k++) stepWorld();
      },
      ballsInAir: () => world.units.balls.length,
      /** The building sites the ground rules see (main thread), and the trampled-earth value at a direction. */
      earth: (dir: number[]) => ({ sites: buildingSites().length / 10, at: earthMask(dir[0], dir[1], dir[2], homeDirs) }),
      /** Step 10b, tools: training, warriors and practice dummies. */
      war: {
        lodges: () => world.buildings.list.filter((b) => isLodge(b.type)).map((b) => {
          const q = world.units.queueOf(b.id);
          return { id: b.id, type: b.type, ready: world.units.lodgeReady(b), dir: hutFrame(b).dir, fwd: hutFrame(b).fwd, line: q ? [...q.ids] : [], need: q?.need ?? 0, got: q?.got ?? 0, off: !!q?.off, made: q?.made ?? 0, rally: q?.rally ? [...q.rally] : null };
        }),
        units: () => world.units.list.filter((u) => u.village === PLAYER_VILLAGE && u.type !== CALLER).map((u) => ({ id: u.id, role: u.role, order: u.order, inside: u.inside, walking: u.walking, drill: u.drill, hold: u.hold, sneak: u.sneak, disguisedAs: u.disguisedAs, lodge: u.lodge, p: [...u.p] })),
        counts: () => ({ war: world.units.warCounts(PLAYER_VILLAGE), kin: world.units.kinPop[PLAYER_VILLAGE], housing: world.units.housing[PLAYER_VILLAGE] }),
        dummies: () => world.units.dummies.map((d) => ({ id: d.id, kind: d.kind, hit: d.hit, char: d.char, sitUntil: d.sitUntil, p: [...d.p] })),
        placeDummy: (dir: number[], kind = DUMMY_STRAW) => world.issue({ kind: 'placeDummy', target: toSphere(new THREE.Vector3(dir[0], dir[1], dir[2])), dummy: kind }),
        select: (ids: number[]) => {
          build.hutId = -1;
          kin.selected.clear();
          for (const id of ids) kin.selected.add(id);
        },
        /** The order input as the player uses it: a right-click (or a click with a mode waiting) at a screen point. */
        orderAt: (x: number, y: number, mode: OrderMode | null = null) => orders.orderAt(x, y, false, mode),
        key: (code: string, shift = false) => window.dispatchEvent(new KeyboardEvent('keydown', { code, shiftKey: shift, bubbles: true })),
        train: () => build.train(),
        stats: () => ({ dummies: dummies.count, fire: kin.fire.count, fireballs: kin.fire.fireballs }),
      },
    },
    villages: Array.from({ length: villageCount() }, (_, i) => villageDir(i).toArray()),
    /** Step 62: the Watcher Heads (direction, the spell it shows, spells given since it woke, asleep until tick). */
    /** Step 64: the Hall of the First Ones (direction, where she kneels, per tribe: prayer, used, blessed id). */
    /** Step 65, tools: the Sky Stone (dir, work done, hatched) and the Starwyrms. */
    sky: () => {
      const S = world.units.sky;
      return S ? { dir: new THREE.Vector3(S.p[0], S.p[1], S.p[2]).normalize().toArray(), work: S.work, hatchedAt: S.hatchedAt, releasedBy: S.releasedBy, wyrms: world.units.wyrms.map((w) => ({ id: w.id, p: [...w.p], foe: w.foe, kills: w.kills })) } : null;
    },
    hall: () => {
      const H = world.units.hall, k = world.units.hallKneel();
      return H && k ? { dir: new THREE.Vector3(H.p[0], H.p[1], H.p[2]).normalize().toArray(), kneel: [k[0], k[1], k[2]], prayer: [...H.prayer], used: [...H.used], blessed: [...H.blessed] } : null;
    },
    /** Step 280, tools: the Spirit Springs. */
    springs: () => world.units.springs.list.map((s) => ({ dir: new THREE.Vector3(s.p[0], s.p[1], s.p[2]).normalize().toArray(), p: [...s.p], turn: s.turn, holder: world.units.springs.holder(s), grip: s.grip, praying: [...s.praying] })),
    heads: () => world.units.heads.list.map((h) => ({ dir: new THREE.Vector3(h.p[0], h.p[1], h.p[2]).normalize().toArray(), spell: world.units.heads.showing(h), done: h.done, sleepUntil: h.sleepUntil })),
    /** Tools: screen pixel (x, y) of a ground point (direction, height m), and whether it faces the camera. */
    project: (dir: number[], h = 0) => {
      const c = cam.rig.camera;
      const p = new THREE.Vector3(dir[0], dir[1], dir[2]).normalize();
      const n = p.clone();
      p.multiplyScalar(PLANET_RADIUS + h);
      const facing = n.dot(c.position.clone().sub(p)) > 0;
      p.project(c);
      return { x: ((p.x + 1) / 2) * innerWidth, y: ((1 - p.y) / 2) * innerHeight, facing };
    },
    terrainPending: () => terrain.pending + ground.pending + rocks.pending,
    /** Step 5b: ground cover (grass density knob 0.25..1) and rocks. */
    ground: {
      counts: () => ({ ...ground.counts, ...rocks.counts, boulders: rocks.boulderCount }),
      setDensity: (d: number) => ground.setDensity(d),
      density: () => ground.densityKnob,
      boulderDir: (k: number) => rocks.boulderDir(k),
      boulders: () => ({ count: world.boulders.count, kind: Array.from(world.boulders.kind), diamCm: Array.from(world.boulders.diamCm) }),
    },
    /** Places for screenshots: highest peak and a cliff coast near village 0 (directions). */
    landmarks: () => findLandmarks(world, heightField),
    /** Step 81: up to n planted trees of a species (unit directions), for close-up shots. */
    treeDirs: (sp: number, n = 8) => {
      const t = world.trees, out: number[][] = [];
      for (let k = 0; k < t.count - t.wild && out.length < n; k++) {
        if (t.species[k] !== sp) continue;
        const x = t.pos[k * 3], y = t.pos[k * 3 + 1], z = t.pos[k * 3 + 2], l = Math.hypot(x, y, z);
        out.push([x / l, y / l, z / l]);
      }
      return out;
    },
    /** Step 79: where the desert's mesas, dry stream beds (their middle) and oases are (unit directions). */
    desertInfo: () => {
      const d = world.terrain.desert;
      const dir = (f: number, i: number, j: number): number[] => { const v = [0, 0, 0]; cubeToDir(f, i, j, v); return v; };
      if (!d) return null;
      return {
        mesas: d.mesas.map((m) => ({ dir: dir(m.face, m.ci, m.cj), r: m.rCells, top: m.topCm })),
        wadis: d.wadis.map((w) => { const k = w.points[w.points.length >> 1]; return { dir: dir(w.face, k % (GRID_N + 1), Math.floor(k / (GRID_N + 1))), n: w.points.length }; }),
        oases: d.oases.map((o) => ({ dir: dir(o.face, o.ci, o.cj), r: o.rCells, level: o.levelCm })),
        // Step 87: the Singing Dune (centre, downwind step) and the salt pans.
        dune: d.singing ? { dir: dir(d.singing.face, d.singing.ci, d.singing.cj), down: dir(d.singing.face, d.singing.ci + d.singing.di, d.singing.cj + d.singing.dj), crest: d.singing.crest.length } : null,
        pans: d.saltPans.map((p) => ({ dir: dir(p.face, p.ci, p.cj), r: p.rCells, level: p.levelCm })),
      };
    },
    /** Step 82, tools: the jungle's stone towers, and a few swamp spots (shallow jungle water). */
    jungleInfo: () => {
      const jg = world.terrain.jungle;
      if (!jg) return null;
      const dir = (f: number, i: number, j: number): number[] => { const v = [0, 0, 0]; cubeToDir(f, i, j, v); return v; };
      const swamps: number[][] = [];
      for (let f = 0; f < 6 && swamps.length < 6; f++)
        for (let k = 0; k < world.terrain.heights[f].length && swamps.length < 6; k += 37) {
          const h = world.terrain.heights[f][k];
          if (h < 0 && h >= -60 && world.terrain.map.kind[f][k] === 2) swamps.push(dir(f, k % (GRID_N + 1), Math.floor(k / (GRID_N + 1))));
        }
      return {
        towers: jg.towers.map((t) => ({ dir: dir(t.face, t.ci, t.cj), r: t.rCells, top: t.topCm })), swamps, swampPoints: jg.swampPoints,
        // Step 87: the jungle's landmarks.
        spires: jg.spires ? [{ dir: dir(jg.spires.face, jg.spires.ci, jg.spires.cj) }] : [],
        fig: jg.fig ? [{ dir: dir(jg.fig.face, jg.fig.ci, jg.fig.cj), door: jg.fig.door }] : [],
        logs: jg.logs.map((l) => ({ dir: dir(l.face, l.ci + ((l.di * l.cells) >> 1), l.cj + ((l.dj * l.cells) >> 1)) })),
        roots: jg.roots.map((r) => ({ dir: dir(r.face, r.ci, r.cj) })),
        flowers: jg.flowers.map((f) => ({ dir: dir(f.face, f.ci, f.cj) })),
      };
    },
    /** Step 84, tools: the savanna's granite outcrops and waterholes. */
    /** Step 88, tools: where the boulders of one kind lie (one per group). */
    marksOf: (kind: number) => marksOf(kind),
    savannaInfo: () => {
      const sv = world.terrain.savanna;
      if (!sv) return null;
      const dir = (f: number, i: number, j: number): number[] => { const v = [0, 0, 0]; cubeToDir(f, i, j, v); return v; };
      return {
        outcrops: sv.outcrops.map((o) => ({ dir: dir(o.face, o.ci, o.cj), r: o.rCells, top: o.topCm })),
        waterholes: sv.waterholes.map((o) => ({ dir: dir(o.face, o.ci, o.cj), r: o.rCells, level: o.levelCm })),
        // Step 88: Table Rock (and the foot of its ramp), the Great Waterhole, termite towers and rock piles.
        table: sv.tableRock ? [{ dir: dir(sv.tableRock.face, sv.tableRock.ci, sv.tableRock.cj), ramp: dir(sv.tableRock.face, sv.tableRock.ci + sv.tableRock.di * 26 - sv.tableRock.dj * 12, sv.tableRock.cj + sv.tableRock.dj * 26 + sv.tableRock.di * 12) }] : [],
        great: sv.great ? [{ dir: dir(sv.great.face, sv.great.ci, sv.great.cj) }] : [],
        termites: marksOf(14),
      };
    },
    /** Step 86, tools: the tundra's frozen lakes (lake centres on Frostmoor), its highest ridge points, and a crack. */
    tundraInfo: () => {
      const ice = world.terrain.ice;
      if (!ice) return null;
      const dir = (f: number, i: number, j: number): number[] => { const v = [0, 0, 0]; cubeToDir(f, i, j, v); return v; };
      const S1 = GRID_N + 1;
      const lakes: { dir: number[]; n: number }[] = [];
      for (const lake of world.terrain.lakes.list) {
        let si = 0, sj = 0, n = 0;
        for (const k of lake.points) if (ice.frozen(lake.face, k)) { si += k % S1; sj += Math.floor(k / S1); n++; }
        if (n > 6) lakes.push({ dir: dir(lake.face, Math.round(si / n), Math.round(sj / n)), n });
      }
      lakes.sort((a, b) => b.n - a.n);
      const ridges: { dir: number[]; h: number }[] = [];
      for (let f = 0; f < 6; f++)
        for (let k = 0; k < S1 * S1; k += 37) if (world.terrain.map.kind[f][k] === 4 && world.terrain.heights[f][k] > 900) ridges.push({ dir: dir(f, k % S1, Math.floor(k / S1)), h: world.terrain.heights[f][k] });
      ridges.sort((a, b) => b.h - a.h);
      // Low moor below the snow line, away from the villages' floors.
      const moor: { dir: number[]; h: number }[] = [];
      for (let f = 0; f < 6; f++)
        for (let k = 0; k < S1 * S1; k += 53) {
          const h = world.terrain.heights[f][k];
          if (world.terrain.map.kind[f][k] === 4 && h > 350 && h < 800 && world.terrain.wet(f, k) > 0) moor.push({ dir: dir(f, k % S1, Math.floor(k / S1)), h });
        }
      // Step 88: the tundra's landmarks.
      const td = world.terrain.tundra;
      const ff = td?.frozenFalls, gl = td?.glacier;
      return {
        lakes, ridges: ridges.slice(0, 12), moor: moor.filter((_m, i) => i % 7 === 3).slice(0, 12),
        falls: ff ? [{ dir: dir(ff.face, ff.ci + ff.di * 4, ff.cj + ff.dj * 4), front: dir(ff.face, ff.ci + ff.di * 18 + ff.dj * 5, ff.cj + ff.dj * 18 - ff.di * 5) }] : [],
        glacier: gl ? [{ dir: dir(gl.face, gl.ci + gl.di * 4, gl.cj + gl.dj * 4), front: dir(gl.face, gl.ci, gl.cj), sea: dir(gl.face, gl.ci - gl.di * 14 + gl.dj * 7, gl.cj - gl.dj * 14 - gl.di * 7) }] : [],
        tusks: (td?.tusks ?? []).map((t) => ({ dir: dir(t.face, t.ci, t.cj) })),
        ice: marksOf(15),
        spikes: marksOf(16),
      };
    },
    /** Step 94, tools: Emberleaf's streams and pools, meadows and woods, one tree of each of its species, the leaves drawn. */
    emberInfo: () => {
      if (!kindMap?.hasEmber) return null;
      const dir = (f: number, i: number, j: number): number[] => { const v = [0, 0, 0]; cubeToDir(f, i, j, v); return v; };
      const S1 = GRID_N + 1;
      const on = (f: number, k: number): boolean => world.terrain.map.kind[f][k] === EMBERLEAF;
      const flats: { dir: number[]; h: number }[] = [];
      for (let f = 0; f < 6; f++)
        for (let k = 0; k < S1 * S1; k += 37) {
          const h = world.terrain.heights[f][k];
          if (on(f, k) && h > 200 && h < 1200) flats.push({ dir: dir(f, k % S1, Math.floor(k / S1)), h });
        }
      const trees: Record<string, number[][]> = { emberwood: [], goldenoak: [], copperbeech: [] };
      const tl = world.trees;
      for (let t = 0; t < tl.count; t++) {
        const key = tl.species[t] === EMBERWOOD ? 'emberwood' : tl.species[t] === GOLDENOAK ? 'goldenoak' : tl.species[t] === COPPERBEECH ? 'copperbeech' : '';
        if (key && trees[key].length < 400) trees[key].push(dir(tl.face[t], tl.i[t], tl.j[t]));
      }
      return {
        streams: (world.terrain.rivers).map((r) => ({ line: r.path.map((k) => dir(r.face, k % S1, Math.floor(k / S1))), surface: r.surface })),
        pools: world.terrain.lakes.list.filter((l) => l.level > 0).map((l) => ({ dir: dir(l.face, l.ci, l.cj), level: l.level })),
        flats: flats.filter((_f, i) => i % 9 === 4).slice(0, 30), trees, leaves: leafFall.counts,
        // Step 95: the landmarks.
        elder: isElder(tl) ? dir(tl.face[tl.old], tl.i[tl.old], tl.j[tl.old]) : null,
        hollows: (world.terrain.ember?.hollows ?? []).map((m) => dir(m.face, m.ci, m.cj)), rings: (world.terrain.ember?.rings ?? []).map((m) => dir(m.face, m.ci, m.cj)),
      };
    },
    /** Step 98, tools: Saltshore's village beaches, stretches of open beach, dunes, rock shelves, and trees of each species. */
    saltInfo: () => {
      const shore = world.terrain.shore;
      if (!shore) return null;
      const dir = (f: number, i: number, j: number): number[] => { const v = [0, 0, 0]; cubeToDir(f, i, j, v); return v; };
      const S1 = GRID_N + 1, FP = S1 * S1;
      type Spot = { dir: number[]; h: number; strip: number; sea: number[] };
      const open: Spot[] = [], dunes: Spot[] = [], shelves: Spot[] = [];
      for (let f = 0; f < 6; f++) {
        const H = world.terrain.heights[f];
        for (let j = 6; j < S1 - 6; j++)
          for (let i = 6; i < S1 - 6; i++) {
            const k = j * S1 + i, c = shore.coastCm[f * FP + k];
            if (world.terrain.map.kind[f][k] !== SALTSHORE || k % 11) continue;
            const st = shore.strip?.[f * FP + k] ?? 1024;
            const gi = shore.coastCm[f * FP + k - 3] - shore.coastCm[f * FP + k + 3], gj = shore.coastCm[f * FP + k - 3 * S1] - shore.coastCm[f * FP + k + 3 * S1], l = Math.hypot(gi, gj) || 1;
            const spot = { dir: dir(f, i, j), h: H[k], strip: st, sea: dir(f, i + (gi / l) * 5, j + (gj / l) * 5) };
            if (c > 200 && c < 700 && st > 900 && H[k] > 20 && H[k] < 110) open.push(spot);
            if (H[k] > 280 && c > 1000 && c < 2600 && st > 800) dunes.push(spot);
            if (c > 0 && c < 900 && st > 230 && st < 430 && H[k] > 20) shelves.push(spot);
          }
      }
      const trees: Record<string, number[][]> = { saltpalm: [], sighwood: [], drumleaf: [] };
      const tl = world.trees;
      for (let t = 0; t < tl.count; t++) {
        const key = tl.species[t] === SALTPALM ? 'saltpalm' : tl.species[t] === SIGHWOOD ? 'sighwood' : tl.species[t] === DRUMLEAF ? 'drumleaf' : '';
        if (key && trees[key].length < 400) trees[key].push(dir(tl.face[t], tl.i[t], tl.j[t]));
      }
      /** Step 99: its landmarks, each with the direction a few cells along its axis. */
      const markSpots = (): Record<string, { dir: number[]; ahead: number[] }[]> | null => {
        const M = world.terrain.shoreMarks;
        if (!M) return null;
        const at = (m: { face: number; ci: number; cj: number; di: number; dj: number } | null): { dir: number[]; ahead: number[] }[] => (m ? [{ dir: dir(m.face, m.ci, m.cj), ahead: dir(m.face, m.ci + m.di * 5, m.cj + m.dj * 5) }] : []);
        return { bar: at(M.bar), rest: at(M.rest), shells: M.shells.flatMap(at), pools: M.pools.flatMap(at), corals: M.corals.flatMap(at) };
      };
      const some = (a: Spot[], n: number): Spot[] => a.filter((_s, i) => i % Math.max(1, Math.floor(a.length / n)) === 0).slice(0, n);
      return {
        beaches: shore.beaches.map((b) => ({ dir: dir(b.face, b.ci, b.cj), village: b.village, out: b.out })),
        marks: markSpots(),
        open: some(open, 60), dunes: some(dunes, 60), shelves: some(shelves, 40), trees,
      };
    },
    /** Step 96, tools: Stonecrown's tarns, high open ground, terrace walls, and trees of each of its species. */
    stoneInfo: () => {
      if (!kindMap?.hasStone) return null;
      const dir = (f: number, i: number, j: number): number[] => { const v = [0, 0, 0]; cubeToDir(f, i, j, v); return v; };
      const S1 = GRID_N + 1;
      const flats: { dir: number[]; h: number }[] = [], walls: { dir: number[]; h: number; drop: number; down: number[] }[] = [];
      for (let f = 0; f < 6; f++) {
        const H = world.terrain.heights[f];
        for (let j = 4; j < S1 - 4; j++)
          for (let i = 4; i < S1 - 4; i++) {
            const k = j * S1 + i;
            if (world.terrain.map.kind[f][k] !== STONECROWN) continue;
            if (k % 37 === 0 && H[k] > 600) flats.push({ dir: dir(f, i, j), h: H[k] });
            for (const [a, b] of [[2, 0], [0, 2], [-2, 0], [0, -2]]) {
              const drop = H[k] - H[k + a + b * S1];
              if (drop > 650 && drop < 900) { walls.push({ dir: dir(f, i, j), h: H[k], drop, down: dir(f, i + a, j + b) }); break; }
            }
          }
      }
      walls.sort((a, b) => b.drop - a.drop);
      const PC = world.terrain.highland?.perch, GO = world.terrain.gorge, BL = world.boulders;
      const rocks = (kind: number): { dir: number[]; tall: number; wide: number }[] => {
        const out: { dir: number[]; tall: number; wide: number }[] = [];
        for (let b = 0; b < BL.count; b++) if (BL.kind[b] === kind) out.push({ dir: dir(BL.face[b], BL.i[b], BL.j[b]), tall: BL.liftCm[b], wide: BL.diamCm[b] });
        return out;
      };
      const trees: Record<string, number[][]> = { windpine: [], cragberry: [], knotwood: [] };
      const tl = world.trees;
      for (let t = 0; t < tl.count; t++) {
        const key = tl.species[t] === WINDPINE ? 'windpine' : tl.species[t] === CRAGBERRY ? 'cragberry' : tl.species[t] === KNOTWOOD ? 'knotwood' : '';
        if (key && trees[key].length < 400) trees[key].push(dir(tl.face[t], tl.i[t], tl.j[t]));
      }
      return {
        tarns: (world.terrain.highland?.tarns ?? []).map((l) => ({ dir: dir(l.face, l.ci, l.cj), r: l.rCells, level: l.levelCm })),
        flats: flats.filter((_f, i) => i % 7 === 3).slice(0, 40), walls: walls.slice(0, 60), trees,
        // Step 97: the landmarks.
        perchAt: PC ? [{ dir: dir(PC.face, PC.ci, PC.cj), top: PC.topCm, out: dir(PC.face, PC.ci + PC.di * 9, PC.cj + PC.dj * 9) }] : [],
        gorgeAt: GO ? [{ dir: dir(GO.face, GO.ci, GO.cj), along: dir(GO.face, GO.ci + Math.round((GO.dx * 8) / 1024), GO.cj + Math.round((GO.dy * 8) / 1024)), floor: GO.floorCm }] : [],
        stackAt: rocks(KIND_STACK), carvedAt: rocks(KIND_CARVED),
      };
    },
    /** Step 92, tools: the Ashlands' cones, vents, warm pools, ash flats and one tree of each Ashlands species. */
    /** Step 93, tools: hold the Ashlands' steam jets mid-blast. */
    ashJetHold: (on: boolean) => { ashMarks.hold = on; },
    ashInfo: () => {
      const A = world.terrain.ash;
      if (!A) return null;
      const dir = (f: number, i: number, j: number): number[] => { const v = [0, 0, 0]; cubeToDir(f, i, j, v); return v; };
      const S1 = GRID_N + 1;
      const flats: { dir: number[]; h: number }[] = [];
      for (let f = 0; f < 6; f++)
        for (let k = 0; k < S1 * S1; k += 37) {
          if (world.terrain.map.kind[f][k] !== ASHLANDS) continue;
          const h = world.terrain.heights[f][k];
          if (h > 120 && h < 600) flats.push({ dir: dir(f, k % S1, Math.floor(k / S1)), h });
        }
      const trees: Record<string, number[][]> = { charred: [], cinderpine: [], ashfig: [] };
      const tl = world.trees;
      for (let t = 0; t < tl.count; t++) {
        const sp = tl.species[t];
        const key = sp === CHARRED ? 'charred' : sp === CINDERPINE ? 'cinderpine' : sp === ASHFIG ? 'ashfig' : '';
        if (key && trees[key].length < 8) trees[key].push(dir(tl.face[t], tl.i[t], tl.j[t]));
      }
      const marks = (kind: number): { dir: number[] }[] => {
        const out: { dir: number[] }[] = [];
        // (One per cluster: skip boulders of the same kind within 4 cells of the last one listed.)
        let last = [-1, 0, 0];
        for (let k = 0; k < world.boulders.count; k++) {
          if (world.boulders.kind[k] !== kind) continue;
          const f = world.boulders.face[k], i = world.boulders.i[k], j = world.boulders.j[k];
          if (last[0] === f && Math.abs(last[1] - i) + Math.abs(last[2] - j) < 5) continue;
          last = [f, i, j];
          out.push({ dir: dir(f, i, j) });
        }
        return out;
      };
      const pools = world.terrain.lakes.list.filter((l) => l.level > 0 && !l.lava && world.terrain.map.kind[l.face][l.cj * S1 + l.ci] === ASHLANDS).map((l) => ({ dir: dir(l.face, l.ci, l.cj), level: l.level }));
      return {
        flowPoints: A.flowPoints,
        cones: A.cones.map((c) => ({ dir: dir(c.face, c.ci, c.cj), rCells: c.rCells, topCm: c.topCm })),
        vents: A.vents.map((v) => ({ dir: dir(v.face, v.i, v.j) })),
        pools, flats: flats.filter((_f, i) => i % 9 === 4).slice(0, 12), trees,
        // Step 93: the landmarks.
        calderaAt: A.caldera ? [{ dir: dir(A.caldera.face, A.caldera.ci, A.caldera.cj), lavaCm: A.caldera.lavaCm, rCells: A.caldera.rCells }] : [],
        springsAt: world.terrain.hotSprings ? [{ dir: dir(world.terrain.hotSprings.face, world.terrain.hotSprings.ci, world.terrain.hotSprings.cj) }] : [],
        jetAt: A.jets.map((n) => ({ dir: dir(A.vents[n].face, A.vents[n].i, A.vents[n].j) })),
        spireAt: marks(KIND_OBSIDIAN),
        tubeAt: marks(KIND_TUBE),
      };
    },
    /** Step 90, tools: the fen's pools (black water), its mud and its edges (reed beds), and one tree of each swamp species. */
    mireInfo: () => {
      if (!world.terrain.mire) return null;
      const dir = (f: number, i: number, j: number): number[] => { const v = [0, 0, 0]; cubeToDir(f, i, j, v); return v; };
      const S1 = GRID_N + 1;
      const pools: { dir: number[]; h: number }[] = [], mud: { dir: number[]; h: number }[] = [];
      for (let f = 0; f < 6; f++)
        for (let k = 0; k < S1 * S1; k += 29) {
          if (world.terrain.map.kind[f][k] !== MIREFEN) continue;
          const h = world.terrain.heights[f][k];
          if (h < -20 && h > -60) pools.push({ dir: dir(f, k % S1, Math.floor(k / S1)), h });
          else if (h > 15 && h < 80) mud.push({ dir: dir(f, k % S1, Math.floor(k / S1)), h });
        }
      const trees: Record<string, number[][]> = { willow: [], drowned: [], cypress: [] };
      const tl = world.trees;
      for (let t = 0; t < tl.count; t++) {
        const sp = tl.species[t];
        const key = sp === WEEPWILLOW ? 'willow' : sp === DROWNED ? 'drowned' : sp === BOGCYPRESS ? 'cypress' : '';
        if (key && trees[key].length < 8) trees[key].push(dir(tl.face[t], tl.i[t], tl.j[t]));
      }
      const tarns = world.terrain.lakes.list.filter((l) => l.level > 0 && world.terrain.map.kind[l.face][l.cj * S1 + l.ci] === MIREFEN).map((l) => ({ dir: dir(l.face, l.ci, l.cj), level: l.level }));
      const M = world.terrain.mire, H = world.terrain.hollow;
      const marks = {
        lagoonAt: M.lagoon ? [{ dir: dir(M.lagoon.face, M.lagoon.ci, M.lagoon.cj) }] : [],
        hollowAt: H ? [{ dir: dir(H.face, H.ci, H.cj) }] : [],
        potAt: M.pots.map((p) => ({ dir: dir(p.face, p.i, p.j) })),
        lightAt: M.lights.map((p) => ({ dir: dir(p.face, p.i, p.j) })),
        stumpAt: [] as { dir: number[] }[],
      };
      for (let k = 0; k < world.boulders.count; k++) if (world.boulders.kind[k] === KIND_BOGOAK) marks.stumpAt.push({ dir: dir(world.boulders.face[k], world.boulders.i[k], world.boulders.j[k]) });
      return { ...world.terrain.mire, ...marks, tarns, pools: pools.filter((_p, i) => i % 9 === 4).slice(0, 12), mud: mud.filter((_m, i) => i % 9 === 4).slice(0, 12), trees };
    },
    groundSpots: () => findGroundSpots(heightField, villageDirs),
    /** Speed check: fly forward continuously (null stops), and zoom smoothly to an altitude. */
    autopilot: (a: { screensPerSecond: number; turnPerSecond: number } | null) => {
      autopilot = a;
    },
    zoomTo: (altitude: number) => cam.rig.setTargetAltitude(altitude),
    /** Tools: the right-drag tilt offset, degrees (+ looks more towards the horizon). */
    setTiltOffset: (deg: number) => {
      cam.rig.target.tiltOffset = cam.rig.current.tiltOffset = deg;
    },
    setGroundTextures: (on: boolean) => terrain.setTextured(on),
    /** Time of day at home, hours 0-24 (the day cycle keeps running if it was on). */
    setTimeOfDay: (hours: number) => {
      setClock(hours, 0);
    },
    /** Step 8: "evening into night" (the Y key), and the rules' clock (s, rate). */
    playEvening: () => {
      day.evening = true;
      setClock(16.5, RATE_EVENING);
    },
    /** Step 8, tools: set the clock to an hour and a rate (game seconds per tick; 0 holds). */
    setClock: (hours: number, rate: number) => {
      day.evening = false;
      setClock(hours, rate);
    },
    clock: () => ({ s: world.clock.s, rate: world.clock.rate }),
    timeOfDay: () => day.hour,
    /** Tools only: the sun's shadow cascades, for tuning. */
    shadows: csm,
    /** Speed check: switch effects on or off to measure their cost. */
    setEffects: (e: Partial<Effects> & { fireLight?: boolean; fireShadow?: boolean; mist?: boolean; campfire?: boolean; shadows?: boolean; haze?: boolean; sea?: boolean; trees?: boolean; treeShadows?: boolean; grass?: boolean; plants?: boolean; rocks?: boolean; cliffs?: boolean; buildings?: boolean; units?: boolean; callers?: boolean }) => {
      if (e.fireLight !== undefined) fireOn.light = e.fireLight;
      if (e.fireShadow !== undefined) fireOn.shadow = e.fireShadow;
      if (e.mist !== undefined) fireOn.mist = e.mist;
      if (e.campfire !== undefined) campFx.group.visible = e.campfire;
      if (e.grass !== undefined) ground.grass.mesh.visible = ground.blades.mesh.visible = e.grass;
      if (e.plants !== undefined) ground.plants.mesh.visible = ground.big.visible = e.plants;
      if (e.rocks !== undefined) rocks.group.visible = e.rocks;
      if (e.buildings !== undefined) huts.group.visible = e.buildings;
      if (e.units !== undefined) kin.group.visible = e.units;
      if (e.callers !== undefined) callers.group.visible = e.callers;
      if (e.cliffs !== undefined) terrain.setCliffs(e.cliffs);
      if (e.trees !== undefined) trees.group.visible = e.trees;
      if (e.treeShadows !== undefined) for (const o of trees.group.children) o.castShadow = e.treeShadows;
      if (e.shadows !== undefined) sun.castShadow = e.shadows;
      if (e.sea !== undefined) sea.mesh.visible = e.sea;
      if (e.haze !== undefined) {
        scene.fogNode = e.haze ? atmosphere.fogNode : null;
      }
      post.setEffects(e);
    },
    seed: world.seed,
    /** Step 8: the evening and night (fire light, the campfire's shadow, effects), for tools. */
    night: {
      fireLights: () => ({ ...fireLights.stats, shadow: fireShadow.on, shadowWeight: fireShadow.weight }),
      fx: () => campFx.counts,
      grade: () => ({ exposure: renderer.toneMappingExposure, mu: upV.copy(cam.camera.position).normalize().dot(sunV), mist: mistU.amount.value, hour: day.hour }),
      campFx,
      fuel: (key: number, f: number) => fuel.set(key, f),
    },
    /** Step 6b: buildings (Huts). */
    huts: {
      stats: () => ({ ...huts.stats, ...huts.fx.counts }),
      list: () => world.buildings.list.map((b) => ({ id: b.id, type: b.type, face: b.face, i: b.i, j: b.j, facing: b.facing, size: b.size, state: b.state, progress: b.progress, health: b.health, fire: b.fire, levelM: b.levelCm / 100, ...hutFrame(b) })),
      frames: () => huts.frames(),
      models: () => huts.models.map((row) => row.map((m) => ({ opaque: m.opaque.triangles, cutout: m.cutout.triangles, decal: m.decal.triangles }))),
      view: (v: Partial<HutViewState>) => viewer?.panel.set(v),
      /** Step 10a, tools: the building the viewer shows (its frame). */
      viewed: () => {
        if (!viewer) return null;
        const t = viewer.panel.state.building;
        const sp = viewer.spot();
        const b = world.buildings.list.find((x) => (t === 0 ? x.type === HUT : x.type === t) && (t === 1 || t === 2 ? true : x.i === sp.i && x.j === sp.j));
        return b ? { id: b.id, type: b.type, ...hutFrame(b) } : null;
      },
      spawn: (n: number, seed?: number) => spawnHuts(world, n, seed),
      issue: (cmd: Parameters<typeof world.issue>[0]) => world.issue(cmd),
      check: (face: number, i: number, j: number, facing: number) => world.buildings.check(face, i, j, facing).result,
      /** Step 242, tools: plots near the player's village across a join of the planet's faces, and on slopes. */
      hardSpots: () => {
        const U = world.units, g = U.graph, at = U.villagePos(PLAYER_VILLAGE), row = GRID_N + 1, near: number[] = [];
        for (let p = 0; p < g.count; p++) near.push(p);
        near.sort((a, b) => g.d2(a, at) - g.d2(b, at));
        const out: { name: string; type: number; face: number; i: number; j: number; facing: number; dir: number[] }[] = [];
        for (const [name, type, facing, slope] of [['join-hut', HUT, 0, 0], ['join-hut-slant', HUT, 1, 0], ['join-lodge', LODGE_SHIELD, 2, 0], ['slope-hut', HUT, 2, 1], ['slope-lodge', LODGE_SHIELD, 0, 1]] as const)
          for (const p of near) {
            const s = { face: g.face[p], i: g.idx[p] % row, j: Math.trunc(g.idx[p] / row), facing }, l = Math.hypot(g.pos[p * 3], g.pos[p * 3 + 1], g.pos[p * 3 + 2]);
            const c = world.buildings.check(s.face, s.i, s.j, facing, false, type);
            const dir = [0, 1, 2].map((k) => g.pos[p * 3 + k] / l);
            if (c.result !== 'ok' || !(slope ? U.slopeAt(s.face, s.i, s.j, facing, type) : c.cells.some((q) => q < 0) || c.cells.some((q) => q >= GRID_N))) continue;
            if (out.some((o) => (o.dir[0] - dir[0]) ** 2 + (o.dir[1] - dir[1]) ** 2 + (o.dir[2] - dir[2]) ** 2 < 0.02)) continue;
            out.push({ name, type, ...s, dir });
            break;
          }
        return out;
      },
      stages: STAGE_STARTS,
      setPlacing: (on: boolean) => {
        placing = on;
        help.style.display = on ? '' : 'none';
      },
      setPointer: (x: number, y: number) => {
        pointer.x = x;
        pointer.y = y;
      },
    },
    /** Trees: counts, drawn-as-mesh counts, and one tree's base (tools find forest edges with it). */
    trees: {
      counts: trees.counts,
      total: trees.total,
      drawn: () => ({ near: trees.nearCount, mid: trees.midCount, rebuilds: trees.rebuilds }),
      treeAt: (k: number) => trees.treeAt(k),
      /** Tools: felled/fallen trees drawn as specials right now, and the fallen-tree state of one tree. */
      /** Tools: the beast bones mesh (centre, radius, vertices, in the scene). */
      blowholeHold: (sec: number | null) => { blowholeView.hold = sec; },
      geyserHold: (sec: number | null) => { hotView.hold = sec; },
      bones: () => { const m = bonesView.group.children[0] as THREE.Mesh | undefined; return m ? { c: m.geometry.boundingSphere?.center.toArray(), r: m.geometry.boundingSphere?.radius, n: m.geometry.attributes.position.count, inScene: !!bonesView.group.parent, visible: m.visible } : null; },
      fallen: (k: number) => ({ shown: fell.shown, state: world.woods.state[k], logs: world.woods.logs[k], giant: world.trees.giant[k] }),
      findSpot: (kind: 'edge' | 'grove', near: number[], facing: number[] | null = null) => trees.findSpot(kind, near, facing),
      /** Tools: the crown top over a direction (m above sea level), as the camera sees it, and the ground there. */
      canopyAt: (d: number[]) => {
        const l = Math.hypot(d[0], d[1], d[2]);
        return { canopy: trees.canopyHeight(d[0] / l, d[1] / l, d[2] / l), ground: heightField.groundDir(d[0] / l, d[1] / l, d[2] / l) };
      },
      /** Tools: the sun's direction (world, unit) right now. */
      sunDir: () => sunV.toArray(),
      /** Tools only (the inside-the-forest screenshot): let the eye go below the crowns. */
      setCanopyClearance: (on: boolean) => setCanopyHeight(on ? (x, y, z) => trees.canopyHeight(x, y, z) : () => -Infinity),
      /** Tools: a band of rows of the impostor atlas (colour or normal), RGBA8 as base64, for the texture sheet. */
      atlas: async (which: 'colour' | 'normal', y: number, rows: number) => {
        const rt = which === 'colour' ? trees.atlas.colour : trees.atlas.normal;
        const px = (await renderer.readRenderTargetPixelsAsync(rt, 0, y, rt.width, rows)) as Uint8Array;
        let s = '';
        for (let i = 0; i < px.length; i += 0x8000) s += String.fromCharCode(...px.subarray(i, i + 0x8000));
        return { width: rt.width, height: rt.height, data: btoa(s) };
      },
    },
    /** Tools: log slow shader/pipeline builds (over 0.5 ms each): what is built when, to find first-use hitches. */
    buildLog: () => {
      const r = renderer as unknown as { _nodes: { getForRender: (o: unknown) => unknown }; _pipelines: { getForRender: (o: unknown, p?: unknown) => unknown } };
      const log: { what: string; part: string; ms: number; frame: number }[] = [];
      const name = (o: { object?: THREE.Object3D; material?: THREE.Material }): string => {
        const parts: string[] = [];
        for (let x: THREE.Object3D | null | undefined = o.object; x && parts.length < 3; x = x.parent) if (x.name) parts.push(x.name);
        return `${parts.join('<') || o.object?.type} [${o.material?.type} ${o.material?.name ?? ''}]`;
      };
      for (const [key, part] of [['_nodes', 'node'], ['_pipelines', 'pipeline']] as const) {
        const tgt = r[key];
        const orig = tgt.getForRender.bind(tgt);
        tgt.getForRender = (o: unknown, p?: unknown) => {
          const t0 = performance.now();
          const res = orig(o, p);
          const ms = performance.now() - t0;
          if (ms > Number((window as unknown as { __blMin?: number }).__blMin ?? 0.5)) log.push({ what: name(o as never), part, ms: Math.round(ms * 10) / 10, frame: framesDrawn });
          return res;
        };
      }
      return log;
    },
    /** True once the first frames are drawn: they build every pipeline (the Kin warm-up), which can take a few seconds
     *  on a cold shader cache, and tools must not time them (step 7b2). */
    get ready() {
      return framesDrawn >= 8;
    },
  };

  /** Animation viewer, each frame before the Kin update: where the person stands, which way it faces, what it plays. */
  const viewerFrame = (uv: UnitViewer, dt: number): void => {
    const v = uv.panel.state;
    const centre = v.spot ? uv.slope : uv.flat;
    const up = new THREE.Vector3(centre[0], centre[1], centre[2]).normalize();
    // Huts never stand on the viewer's spots (the village scene spawns them round the village).
    if (world.tick < 40)
      for (const b of world.buildings.list) {
        if (uv.removed?.has(b.id)) continue;
        const d = hutFrame(b).dir;
        for (const sp of [uv.flat, uv.slope]) {
          const s2 = new THREE.Vector3(sp[0], sp[1], sp[2]).normalize();
          if (s2.dot(new THREE.Vector3(d[0], d[1], d[2])) > Math.cos(14 / R)) {
            (uv.removed ??= new Set()).add(b.id);
            world.issue({ kind: 'remove', id: b.id });
            break;
          }
        }
      }
    // Face along the slope's fall line on the slope spot (so the IK has work), north-ish on the flat.
    const fwd = new THREE.Vector3(0, 1, 0).addScaledVector(up, -up.y);
    if (v.spot) {
      const e = 0.002;
      const gx = new THREE.Vector3(1, 0, 0).addScaledVector(up, -up.x).normalize();
      const gz = new THREE.Vector3().crossVectors(up, gx);
      const h = (t: THREE.Vector3) => heightField.groundDir(t.x, t.y, t.z);
      const grad = gx.clone().multiplyScalar(h(up.clone().addScaledVector(gx, e)) - h(up.clone().addScaledVector(gx, -e))).add(gz.clone().multiplyScalar(h(up.clone().addScaledVector(gz, e)) - h(up.clone().addScaledVector(gz, -e))));
      if (grad.lengthSq() > 1e-12) fwd.copy(grad).cross(up);
    }
    fwd.normalize().applyAxisAngle(up, (v.facing * Math.PI) / 180);
    const [kind, name] = v.anim.split(':');
    const caller = v.unit > 0;
    const body = caller ? 4 : v.body;
    const gaitSpeed = (clip: string): number => {
      if (caller) return callers.clipSpeed(clip === 'run' ? 'run' : 'walk');
      return kin.manifest.clips.find((c) => c.name === clip)?.speeds[body] ?? 0;
    };
    // Speed: the legacy clip slider (tools), a gait at its natural speed (no foot slide), or standing still.
    let speed = 0;
    let clipName = 'auto';
    const kinClips = kin.manifest.clips.filter((c) => !c.name.endsWith('+carry'));
    if (v.clip > 0 && !caller) {
      clipName = kinClips[v.clip - 1].name;
      speed = v.speed;
    } else if (kind === 'move') speed = name === 'stand' ? v.speed : gaitSpeed(name === 'run' ? 'run' : 'walk');
    else if (kind === 'clip') {
      clipName = name;
      speed = gaitSpeed(name);
    }
    // Walking round a 4 m circle: the person moves (heading along the circle) and the camera follows.
    let at = up;
    if (v.path === 1 && kind === 'move' && speed > 0.05) {
      const RAD = 4;
      uv.angle += (speed / RAD) * dt * v.rate;
      const side = new THREE.Vector3().crossVectors(up, fwd).normalize();
      const off = fwd.clone().multiplyScalar(Math.cos(uv.angle)).addScaledVector(side, Math.sin(uv.angle));
      at = up.clone().addScaledVector(off, RAD / R).normalize();
      fwd.copy(fwd.clone().multiplyScalar(-Math.sin(uv.angle)).addScaledVector(side, Math.cos(uv.angle)));
    } else if (kind === 'move' && speed > 0.05) uv.angle = 0;
    const heading = fwd.addScaledVector(at, -fwd.dot(at)).normalize().toArray();
    if (caller) {
      kin.viewer = null;
      callers.viewer = { dir: at.toArray(), heading, tribe: v.tribe, clip: null, speed, masks: v.unit === 2 };
    } else {
      callers.viewer = null;
      const look = { ...kinLook(1), body, man: body < 4, skin: v.skin, hair: v.hair, hairTone: v.hairTone, beard: body < 4 ? v.beard : 0, neck: 0, tint: 0.3, idle: 0, idlePhase: 0, stride: 1, swing: 1, stoop: 0, manner: 0, nod: 0.5, necklace: true, pouch: true, furPiece: body < 4, paint: true };
      kin.viewer = { dir: at.toArray(), heading, look, tribe: v.tribe, clip: clipName, speed, carrying: v.carry === 1, ik: v.ik === 1, lod: v.lod - 1, role: v.role };
    }
  };
  /** Held actions: started once, they stay on (a stance, the palms' fire, a chant, her channel or prayer). */
  const HELD = new Set(['guard', 'flame', 'chant', 'channel', 'prayer']);
  /** Animation viewer, after the Kin update: start, replay and loop the picked action. */
  const viewerActions = (uv: UnitViewer, dt: number): void => {
    const v = uv.panel.state;
    const [kind, name] = v.anim.split(':');
    if (uv.panel.replay) {
      uv.panel.replay = false;
      uv.restart = true;
    }
    if (uv.restart) {
      uv.restart = false;
      const freed = kin.resetPerson(-1, v.unit > 0 ? 0 : v.role);
      if (freed.length) world.issue({ kind: 'wander', ids: freed, on: true });
      callers.stopAct(-1);
      uv.held = '';
      uv.wait = 0.15;
      uv.pending = kind === 'act' || kind === 'caller';
    }
    if (v.unit === 0) kin.setSneak(-1, kind === 'move' && name === 'sneak');
    uv.wait -= dt;
    if (uv.wait > 0) return;
    // The action's target: a point on the ground 10 m in front (a fireball's, a cast's).
    const viewed = kin.viewer ?? callers.viewer;
    const target = (): THREE.Vector3 | null => {
      if (!viewed) return null;
      const d = new THREE.Vector3().fromArray(viewed.dir).normalize();
      const t = d.clone().addScaledVector(new THREE.Vector3().fromArray(viewed.heading), 10 / R).normalize();
      return t.multiplyScalar(R + heightField.groundDir(t.x, t.y, t.z));
    };
    const start = (): void => {
      if (kind === 'act') roleAct(-1, name, target());
      else if (kind === 'caller') callers.play(-1, name, target());
      uv.held = HELD.has(name) ? name : '';
      uv.pending = false;
    };
    if (uv.pending) {
      start();
      uv.wait = 0.5;
      return;
    }
    if ((kind !== 'act' && kind !== 'caller') || uv.held || v.loop !== 1) return;
    const done = kind === 'act' ? kin.actionDone(-1) : (callers.info(-1)?.act ?? null) === null;
    if (!done) return;
    // A short rest between repeats, so the end and the start of the action both read.
    uv.wait = 0.8;
    uv.pending = true;
  };

  // Step 219: what stands on land never seen is not drawn, and spells and fires only where the tribe sees now (animals: wildView.inSight).
  const magic = [spellView.bolts.group, tideWater.group, blessView.group, combatFx.mesh, dizzyFx.mesh, birthFx.mesh, campFx.group, kin.fx.group, kin.fire.group, callers.fx.mesh, callers.aura.group];
  // Step 236: looked at before every frame, so a piece made during a match is never drawn unveiled (each is done once).
  budget.register('Fog over spells', 0.1);
  const veilMagic = (): void => {
    for (const o of magic) offDepth(o);
    offDepth(spellView.passing.group);
    offDepth(stormView.group);
    if (fogMap) for (const o of magic) hideInFog(o, fogMap.cube, 'live', true);
  };
  const veil = (): void => {
    veilMagic();
    if (!fogMap) return;
    for (const v of [waterfallView, reedView, springView, hotView, desertMarks, jungleMarks, plainsMarks, mireMarks, ashVents, ashMarks, emberMarks, stoneMarks, shoreMarks, rocks, groveView, bonesView, archView, oldGiantView, blowholeView, needleView, headView, spiritSprings, hallView])
      if (v) hideInFog(v.group, fogMap.cube, 'unknown');
    hideInFog(skyView.group, fogMap.cube, 'unknown');
  };
  veil();
  await loading.stage('light');
  // Step 14a: pipelines built during load, not on the first flight (not on the software GPU: minutes there).
  // (?warmup=1: there too, for tools/check-casts.mjs.)
  let warmed = false;
  if (software ? params.get('warmup') === '1' : params.get('warmup') !== '0') {
    spellView.quake.photo = spellView.mountain.photo = new GroundPhoto(renderer, terrain.group);
    spellView.prepare();
    tideWater.prepare();
    veil();
    const ms = await warmPipelines(scene, async () => {
      await post.compile(renderer);
    });
    warmed = true;
    (window as unknown as { __warmupMs?: number }).__warmupMs = Math.round(ms);
  }

  // Step 102: a saved match is played forward to where it was left, behind the loading screen.
  if (savedGame && screens) {
    resuming = true;
    const replay = new MatchReplay(world, savedGame.record, () => beginMatch(savedGame.level), stepWorld);
    recorder.restart();
    while (!replay.done) {
      const until = performance.now() + 40;
      replay.run(() => performance.now() > until);
      loading.replay(replay.progress, clockOf(world.tick));
      await new Promise((r) => setTimeout(r));
    }
    resuming = false;
    if (replay.differs) {
      // An update changed the rules since: the same orders no longer give the same match.
      dropMatch();
      loading.fail(new Error('It was saved before an update that changed the rules.'), 'This match cannot be continued.', 'Back to the title', () => { location.href = leaveUrl(); });
      return;
    }
    savedGame.groups.forEach((g, k) => (orders.groups[k] = g));
    if (savedGame.view) cam.setView({ dir: savedGame.view.dir as [number, number, number], altitude: savedGame.view.altitude });
    settingsMenu.setBusy(!!world.units.busy[me]);
    screens.setSpeed(savedGame.speed);
    screens.setPaused(true);
  } else if (net) {
    budget.register('Online', 0.2);
    netGame = new OnlineGame(world, net, setup);
    netGame.measure = (fn) => budget.measure('Rival', fn);
    if (weatherLevel !== WEATHER_OFF && !gfx.simple) post.addClouds(atmosphere, seeThrough.over, groundCube);
    mapPanel.el.classList.add('live');
  } else if (matchMode) {
    // Step 15b: the match begins at once; its clock starts when the loading screen has gone (matchRate).
    if (screens && setup.speed !== 1) screens.setSpeed(setup.speed);
    beginMatch(aiLevel);
  }
  /** The rules' pace: 0 behind the loading screen and while paused; else the chosen game speed. */
  const matchRate = (): number => (net ? (net.running ? net.start.speed : 0) : !screens ? 1 : loading.shown || screens.paused || controlsOpen() ? 0 : screens.speedX);
  let savedAt = performance.now();
  addEventListener('pagehide', () => keepMatch(true));

  // Step 109: see-through particles (rain, snow, sand, steam, spray) stay out of the depth picture: the haze, the clouds
  // and the soft shading read it, and showed each one's square card.
  scene.traverse((o) => {
    const m = o as THREE.Mesh, mat = m.material as THREE.Material | undefined;
    if (!m.isMesh || Array.isArray(mat) || !mat?.transparent || mat.depthWrite || m.layers.mask !== 1) return;
    if ((m.geometry as THREE.InstancedBufferGeometry).isInstancedBufferGeometry || (m as THREE.InstancedMesh).isInstancedMesh) m.layers.set(CUTOUT_LAYER);
  });
  /**
   * Step 160: online the loading screen stays until everyone's game is ready; and it comes back while a match is played
   * forward to the present (after a refresh, or a tab that slept).
   */
  const loadedOnline = (): void => {
    if (framesDrawn === LOADED_FRAMES) net!.markLoaded();
    if (framesDrawn < LOADED_FRAMES) return;
    if (net!.replaying && (loading.shown || net!.behind > 300)) {
      loading.show();
      loading.replay(net!.progress, clockOf(world.tick));
    } else if (!net!.begun && loading.shown && !netMatch!.session.done) loading.wait(netMatch!.waiting);
    else if (loading.shown && !net!.replaying) loading.done();
  };
  const emptyMeshes = new EmptyMeshes(scene);
  renderer.setAnimationLoop((time: number) => {
    framesDrawn++;
    if (framesDrawn === LOADED_FRAMES) spellView.prepared();
    // (Things made since: a grove, a landmark.)
    if (framesDrawn % 90 === 0) veil();
    // Step 103: the first frames build what the warm-up left; then the loading screen goes.
    if (net) loadedOnline();
    else if (framesDrawn === LOADED_FRAMES) loading.done();
    const now = time;
    const rawDt = last < 0 ? 16.67 : now - last;
    const dt = duel ? duel.dt(rawDt) : rawDt;
    last = now;
    const dts = Math.min(dt, 100) / 1000;

    const t0 = performance.now();
    let ticks = 0;
    if (net) {
      // Step 160: the ticks whose turns are here (far behind: as many as fit, until the match is caught up with).
      ticks = net.frame(performance.now());
      const tms = performance.now() - t0;
      if (ticks) {
        ruleTimes.ms += tms;
        ruleTimes.n += ticks;
        if (!net.replaying && tms / ticks > ruleTimes.worst) ruleTimes.worst = tms / ticks;
      }
      accumulator = net.alpha * TICK_MS;
      budget.measure('Online', () => { netMatch!.session.pump(); netMatch!.update(performance.now(), endShown); });
    } else accumulator += Math.min(dt, 250) * simSpeed * matchRate();
    while (!net && accumulator >= TICK_MS && ticks < MAX_TICKS_PER_FRAME) {
      const tt = performance.now();
      stepWorld();
      const tms = performance.now() - tt;
      ruleTimes.ms += tms;
      ruleTimes.n++;
      if (tms > ruleTimes.worst) ruleTimes.worst = tms;
      accumulator -= TICK_MS;
      ticks++;
    }
    if (!net && ticks === MAX_TICKS_PER_FRAME) accumulator = 0;
    // Step 102: the match is kept every minute (without a checksum, which would cost the frame a few ms).
    if (ticks && now - savedAt > 60000) {
      savedAt = now;
      keepMatch(false);
    }
    // Step 160: while the match is played forward to the present nothing is drawn: it is over much sooner.
    if (net?.replaying && framesDrawn > LOADED_FRAMES) return;
    const alpha = accumulator / TICK_MS; // interpolation factor for rendering between ticks
    void alpha;
    budget.report('Game rules and interface', performance.now() - t0);

    // The animation viewer's play speed slows the people (and their fire), nothing else.
    const unitDt = unitViewer ? dts * unitViewer.panel.state.rate : dts;
    budget.measure('Units', () => {
      const tA = performance.now();
      if (unitViewer) viewerFrame(unitViewer, dts);
      kinUnits.length = 0;
      callerUnits.length = 0;
      for (const u of world.units.list) (u.type === CALLER ? callerUnits : kinUnits).push(u);
      kin.setDummies(world.units.dummies, world.tick);
      // Step 13b: the Spiritcallers first (their stones take the first lights; the Kin's view then draws them).
      // Step 16a: a Spiritcaller aboard a vessel stands on its floor.
      vesselView.targets(world.units.vessels, world.tick, alpha);
      callers.perched.clear();
      for (const u of callerUnits)
        if (u.vessel) {
          const st = vesselView.seat(u.vessel, u.vSeat);
          if (st) callers.perched.set(u.id, { dir: st.dir, groundM: st.groundM });
        } else if (u.onTower) {
          // Step 54: up on a Watch Tower's platform.
          const b = world.buildings.byId(u.tower);
          if (b) callers.perched.set(u.id, onPlatform(b));
        }
      budget.measure('Spiritcaller', () => callers.update(callerUnits, world.tick, alpha, cam.camera, unitDt));
      kin.reservedLights = callers.nearLights;
      // Step 159: under a Mist Veil: the player's own go half see-through, others fade away (kin.ts), then are hidden.
      // (The player's own fade into the mist once the pack is round them.)
      for (const [id, from] of spellView.veiledFrom) {
        const own = world.units.byId(id)?.tribe === PLAYER_VILLAGE % 4;
        if (!own || world.tick - from >= 5) kin.veiled.set(id, own);
      }
      for (const id of kin.veiled.keys()) if (!spellView.veiledFrom.has(id)) kin.veiled.delete(id);
      kin.called.clear();
      for (const [id, g] of spellView.call.glow) kin.called.set(id, g);
      spellView.zapped(kin.zapped);
      kin.fevered.clear();
      for (const u of world.units.list) if (u.feverT > world.tick) kin.fevered.set(u.id, spellView.feverPaint(u.id, u.feverT, world.tick + alpha));
      kin.shades.clear();
      for (const m of [kin.stepping, callers.stepping]) {
        m.clear();
        for (const [id, b] of spellView.stepping) m.set(id, b);
      }
      kin.held.clear();
      for (const [id, b] of spellView.drake.held) kin.held.set(id, b);
      for (const u of world.units.list) if (u.phantomT && u.type !== CALLER) { const own = u.village === PLAYER_VILLAGE, t = (world.tick + alpha - (u.phantomT - LAND.host.ticks)) / 10; kin.shades.set(u.id, { own, t, ...shadeNow(u.id, own, t, LAND.host.ticks / 10 - t) }); }
      // Step 14c: people the player cannot see now are not drawn.
      if (fogMap) {
        const tribe = PLAYER_VILLAGE % 4;
        kin.hidden.clear();
        callers.hidden.clear();
        for (const u of world.units.list)
          if (u.tribe !== tribe || u.role === ROLE_WANDERER) if (!world.vision.sees(tribe, u.point) || (world.units.hiddenFrom(u, tribe) && !spellView.veilClosing(u.id))) (u.type === CALLER ? callers.hidden : kin.hidden).add(u.id);
      }
      // Step 14d: warriors on a Watch Tower stand on its platform.
      kin.perched.clear();
      for (const u of kinUnits)
        if (u.onTower) {
          const b = world.buildings.byId(u.tower);
          if (b) kin.perched.set(u.id, onPlatform(b));
        }
      // Step 16a: people aboard a canoe or balloon row or stand in their places, facing along it.
      for (const u of kinUnits)
        if (u.vessel) {
          const st = vesselView.seat(u.vessel, u.vSeat);
          const f = vesselView.frame.get(u.vessel);
          if (st && f) kin.perched.set(u.id, { dir: st.dir, groundM: st.groundM, row: vesselView.row(u.vessel, u.vSeat, world.tick + alpha), face: st.dir.clone().add(new THREE.Vector3(f.fwd[0], f.fwd[1], f.fwd[2]).multiplyScalar(4 / R)).normalize().multiplyScalar(R) });
        }
      // The Food web: those who work a Storehouse are seen at it; a trader carries a pole with two baskets, and paddles over water.
      foodWorkers.update(world, kinUnits, sunV);
      foodWorkers.jetties(world, kinUnits, alpha);
      kin.spears = foodWorkers.spears;
      for (const [id, at] of foodWorkers.onJetty) kin.perched.set(id, at);
      tradeBoats.update(kinUnits, world.tick, alpha, (u) => !kin.hidden.has(u.id));
      kin.yokes.clear();
      for (const u of kinUnits) if (u.way) kin.yokes.add(u.id);
      for (const [id, at] of tradeBoats.seats) kin.perched.set(id, at);
      kin.extraRings = callers.rings(kin.selected);
      kin.sunDir.copy(sunV);
      kin.struck = world.units.struck;
      kin.leaders = callers.leaders(callerUnits);
      kin.update(kinUnits, world.tick, alpha, cam.camera, unitDt);
      budget.measure('Units through cover', () => {
        seeThrough.begin(cam.camera.position);
        if (seeThrough.enabled && !viewMode && !unitView) {
          const c = cam.camera;
          seeThrough.gain.value = 0.9 / Math.max(0.5, renderer.toneMappingExposure);
          seeThrough.pixel.value = (2 * Math.tan((c.fov * Math.PI) / 360)) / Math.max(1, innerHeight);
          // Only people the player can see now (those in the fog are left out by the views' own lists).
          kin.forShown((id, feet, tribe) => !spellView.stepping.get(id)?.y && !kin.shades.get(id)?.y && seeThrough.add(feet, 1, tribe, kin.selected.has(id) ? 1 : 0.85));
          for (const u of callerUnits) {
            if (u.state !== ALIVE || callers.hidden.has(u.id)) continue;
            const f = callers.feetOf(u.id);
            if (f && !spellView.stepping.get(u.id)?.y) seeThrough.add(f, 1.55, u.tribe, 1);
          }
        }
        seeThrough.end();
      });
      budget.measure('Vessel rings', () => {
        vesselRings.begin();
        if (kin.selected.size || build.hutId >= 0) orders.vessel = 0;
        const VS = world.units.vessels;
        if (VS.list.length && !viewMode && !unitView) {
          const chosen = orders.chosenVessels(), boards = new Set<number>();
          for (const u of world.units.list) if (u.board && u.village === PLAYER_VILLAGE && u.state === ALIVE) boards.add(u.board);
          for (const id of new Set([...chosen, ...boards])) {
            const f = vesselView.frame.get(id), v = VS.byId(id);
            if (f && v && v.gone < 0) vesselRings.add(f, boards.has(id), now / 1000);
          }
          if (orders.vessel && !(VS.byId(orders.vessel)?.gone === -1)) orders.vessel = 0;
        } else orders.vessel = 0;
        vesselRings.end();
      });
      budget.measure('Tribe rings', () => {
        tribeRings.begin();
        if (tribeRings.enabled && !viewMode && !unitView) {
          // (Step 258: someone only knocked over keeps their ring.)
          kin.forShown((id, feet, tribe) => { if (!kin.selected.has(id)) tribeRings.add(feet, tribe); }, true);
          for (const u of callerUnits) {
            if (!inFight(u) || callers.hidden.has(u.id) || kin.selected.has(u.id)) continue;
            const f = callers.feetOf(u.id);
            if (f) tribeRings.add(f, u.tribe, 1.25);
          }
        }
        tribeRings.end();
      });
      combatFx.body = kin.fireBody;
      combatFx.update(world.units.balls, world.units.impacts, world.tick, alpha, cam.camera, unitDt);
      budget.report('Fight fire', combatFx.ms);
      razeFx.update(world, cam.camera, unitDt);
      budget.report('Broken buildings', razeFx.ms);
      dizzyFx.update(world.units.list, (u) => world.units.hpMax(u), (id, out) => kin.headOf(id, out) ?? callers.headOf(id, out), cam.camera, now / 1000);
      budget.report('Dizzy stars', dizzyFx.ms);
      budget.measure('Territory border', () => drawBorder(now / 1000));
      budget.report('spiritcaller-people', callers.peopleMs);
      kin.computePoses(renderer);
      budget.report('Ragdolls', kin.ragdollMs + kin.newMs.falls);
      budget.report('people-crowd', kin.newMs.crowd - kin.newMs.falls);
      budget.report('people-near', people.nearMs);
      budget.report('people-props', Math.max(0, kin.newMs.props - people.nearMs));
      if (unitViewer) viewerActions(unitViewer, unitDt);
      unitTimes.animMs += performance.now() - tA;
    });
    budget.measure('Dummies', () => dummies.update(world.units.dummies, unitDt));
    budget.report('Spirit light', callers.stats.lightMs);
    budget.report('Fire', kin.fireMs);
    if (autopilot) {
      cam.rig.moveBy(0, cam.rig.screenGroundSpan() * autopilot.screensPerSecond * dts);
      cam.rig.rotateBy(autopilot.turnPerSecond * dts);
    }
    budget.measure('Game rules and interface', () => cam.update(duel ? Math.min(rawDt, 100) / 1000 : dts));
    duel?.pose(cam.camera, Math.min(rawDt, 100) / 1000);
    if (camOverride) {
      // Step 7d, tools: a fixed camera (shots of the Spiritcaller from any angle).
      const c = cam.camera;
      c.position.fromArray(camOverride.pos);
      c.up.fromArray(camOverride.up);
      c.lookAt(new THREE.Vector3().fromArray(camOverride.target));
      c.near = 0.05;
      c.updateProjectionMatrix();
      c.updateMatrixWorld(true);
    }
    const viewed = kin.viewer ?? callers.viewer;
    if (unitViewer && viewed) {
      // Orbit camera round the viewer's person (overrides the game camera after its update).
      const v = unitViewer.panel.state;
      const up = new THREE.Vector3().fromArray(viewed.dir).normalize();
      const fwd = new THREE.Vector3().fromArray(viewed.heading);
      const right = new THREE.Vector3().crossVectors(up, fwd);
      const feet = up.clone().multiplyScalar(R + heightField.groundDir(up.x, up.y, up.z));
      const a = (v.yaw * Math.PI) / 180;
      const c = cam.camera;
      c.position.copy(feet).addScaledVector(up, v.height).addScaledVector(fwd, Math.cos(a) * v.dist).addScaledVector(right, Math.sin(a) * v.dist);
      c.up.copy(up);
      // Close in, aim at eye height (face shots; hers stand higher); further out, at the middle of the body.
      const aim = THREE.MathUtils.lerp(Math.min(1.7, v.height), Math.min(0.95, v.height * 0.8), THREE.MathUtils.smoothstep(v.dist, 1.2, 3)) * (kin.viewer ? 1 : SPIRIT_SCALE);
      c.lookAt(feet.clone().addScaledVector(up, aim));
      c.near = 0.05;
      c.far = 2000;
      c.updateProjectionMatrix();
      c.updateMatrixWorld(true);
    }
    const tTerrain = performance.now();
    const created0 = terrain.meshesCreated;
    budget.measure('Terrain', () => terrain.update(cam.camera));
    const terrainMs = performance.now() - tTerrain;
    kin.setSun(sunV, sunColour);
    if (lastSeen) {
      for (const k of lastSeen.treeNews) trees.setUnknown(k, false);
      lastSeen.treeNews.length = 0;
      budget.report('What was last seen', ticks ? lastSeen.ms : 0);
    }
    budget.measure('Felling', () => fell.update(shown, alpha, cam.camera, dts));
    budget.measure('Blowholes', () => blowholeView.update(world.tick, alpha, cam.camera));
    budget.measure('Hot springs', () => hotView.update(world.tick, alpha, now / 1000, cam.camera));
    budget.measure('Desert landmarks', () => desertMarks.update(now / 1000, cam.camera));
    budget.measure('Jungle landmarks', () => jungleMarks.update(now / 1000, cam.camera));
    budget.measure('Mire landmarks', () => mireMarks.update(now / 1000, cam.camera, sunV));
    budget.measure('Ash vents', () => ashVents.update(now / 1000, cam.camera));
    budget.measure('Ash landmarks', () => ashMarks.update(now / 1000, cam.camera));
    budget.measure('Falling leaves', () => leafFall.update(dts, cam.camera));
    budget.measure('Wildlife', () => {
      // People the player can't see now don't scare anything (no hints through the fog).
      wildView.setPeople(world.units.list.length, (out) => {
        let n = 0;
        for (const u of world.units.list) {
          if (kin.hidden.has(u.id) || callers.hidden.has(u.id)) continue;
          const l = Math.hypot(u.p[0], u.p[1], u.p[2]) || 1;
          out[n * 3] = u.p[0] / l;
          out[n * 3 + 1] = u.p[1] / l;
          out[n * 3 + 2] = u.p[2] / l;
          n++;
        }
        return n;
      });
      wildView.enabled = wildOn && !unitViewer;
      wildView.brain.lite = !!gfx.simple;
      wildView.brain.herds = world.units.food.on;
      wildView.update(dts, cam.camera, cam.rig.focus, cam.rig.altitude, cam.rig.screenGroundSpan(), sunV);
      // Step 81: heat haze over the far land when the camera looks at desert by day, fading out as it climbs.
      if (kindMap?.hasDesert) {
        const f = cam.rig.focus;
        const q = dirToFace(f.x, f.y, f.z, heatFace);
        const day = Math.min(1, Math.max(0, (sunV.dot(upV.copy(f).normalize()) - 0.15) / 0.3));
        const low = Math.min(1, Math.max(0, (140 - cam.rig.altitude) / 80));
        heatU.strength.value = kindMap.desertAt(q.face, q.s, q.t) * day * low;
      }
      // Step 83: jungle mist when the camera is low over jungle: thicker in the dawn, dusk and night air.
      if (kindMap?.hasJungle) {
        const f = cam.rig.focus;
        const q = dirToFace(f.x, f.y, f.z, heatFace);
        const sunUp = sunV.dot(upV.copy(f).normalize());
        const day = Math.min(1, Math.max(0, (sunUp + 0.05) / 0.35));
        const low = Math.min(1, Math.max(0, (180 - cam.rig.altitude) / 120));
        jungleMistU.strength.value = kindMap.jungleAt(q.face, q.s, q.t) * low * (0.3 - 0.12 * Math.min(1, Math.max(0, (sunUp - 0.2) / 0.4)));
        jungleMistU.colour.value.setRGB(0.05 + 0.5 * day, 0.07 + 0.55 * day, 0.09 + 0.5 * day);
      }
      // Step 90: the fen's low mist when the camera is low over swamp: thickest at dawn, dusk and night, thin at noon.
      if (kindMap?.hasMire) {
        const f = cam.rig.focus;
        const q = dirToFace(f.x, f.y, f.z, heatFace);
        const sunUp = sunV.dot(upV.copy(f).normalize());
        const day = Math.min(1, Math.max(0, (sunUp + 0.05) / 0.35));
        // (From above the fen the mist would whiten the whole swamp: it shows only with the camera down near the ground.)
        const low = Math.min(1, Math.max(0, (45 - cam.rig.altitude) / 30));
        fenMistU.strength.value = kindMap.mireAt(q.face, q.s, q.t) * low * (1 + 0.6 * mireRain) * (0.42 - 0.22 * Math.min(1, Math.max(0, (sunUp - 0.15) / 0.45)));
        fenMistU.colour.value.setRGB(0.035 + 0.42 * day, 0.045 + 0.46 * day, 0.05 + 0.44 * day);
      }
    });
    budget.measure('Waterfalls', () => waterfallView.update(now / 1000, cam.camera));
    budget.measure('Orders', () => {
      orders.update(dts);
      if (!viewMode && !unitView) {
        lookForFood();
        build.update(orders.pointer);
      }
    });
    if (!viewMode && !unitView) budget.measure('Region glow', () => lightRegions(dts));
    budget.measure('Trees', () => {
      sunColour.copy(sun.color).multiplyScalar(sun.intensity);
      trees.update(cam.camera, sunV, sunColour);
    });
    budget.measure('Grass', () => ground.updateGrass(cam.camera, sunV, sunColour));
    budget.measure('Plants', () => ground.updatePlants(cam.camera));
    budget.measure('Rocks', () => rocks.update(cam.camera));
    budget.measure('Food groves', () => groveView.update(cam.camera.position));
    budget.measure('Herds', () => herdView.update(dts, cam.camera.position));
    budget.measure('Shoals', () => shoalView.update(cam.camera.position, performance.now() / 1000));
    budget.measure('Watcher Heads', () => {
      headView.update(now / 1000, dts);
      hallView?.update(now / 1000, dts);
    });
    budget.measure('Spirit Springs', () => {
      spiritSprings.me = PLAYER_VILLAGE;
      spiritSprings.update(now / 1000, dts, cam.camera);
    });
    budget.measure('Buildings', () => {
      // A plot placed or a record removed: redo the ground (levelled plot, trampled earth) and the grass round it.
      // Step 9b: placing or removing a plot only changes the trampled earth; levelling (now step by step) changes
      // the heights in a small region: only that region is re-read, at most every 1.5 s.
      const B = shown.buildings;
      const layoutNew = B.layoutVersion !== layoutSeen;
      const groundNew = B.edits.length !== editsSeen;
      // Step 203: trade trails worn deeper or fading, looked at every few seconds.
      if (now - trailsAt > 4000 && groundBooted) {
        trailsAt = now;
        const G = world.units.graph;
        const inSight = (d: readonly number[]): boolean => {
          const p = onSphere(d.map((c) => Math.round(c * 1e6)));
          return world.vision.sees(playerTribe, G.nearest(p, G.locate(p)));
        };
        trailsNew = trails.update(world.units.food.trails, (village, d) => !fogMap || village === PLAYER_VILLAGE || inSight(d)) || trailsNew;
        yards = hutSites(shown);
        routeMarks.update(trails.drawn(), `${world.terrain.version}.${B.edits.length}.${B.layoutVersion}`);
      }
      if (layoutNew || trailsNew || (groundNew && now - groundAt > 1500)) {
        const all = hutSpots(shown);
        const sites = trails.withSites(hutSites(shown));
        let spots: { x: number; y: number; z: number; r: number }[] = [];
        const tg = performance.now();
        // The first build (while loading, every plot at once) is not a frame cost: kept out of the budget.
        if (!groundBooted) {
          groundBooted = true;
          spots = all;
          terrain.refresh(B.plotPoints, sites, all);
        } else budget.measure('Ground redo', () => {
          if (groundNew) {
            // One box per face round the new edits.
            const box = new Map<number, number[]>();
            for (let k = editsSeen; k < B.edits.length; k++) {
              const e = B.edits[k];
              const bx = box.get(e.face);
              if (!bx) box.set(e.face, [e.i0, e.j0, e.i1, e.j1]);
              else bx.splice(0, 4, Math.min(bx[0], e.i0), Math.min(bx[1], e.j0), Math.max(bx[2], e.i1), Math.max(bx[3], e.j1));
            }
            const d = [0, 0, 0];
            // Step 242: by a join of the faces the whole height field is read again: once, not once a face.
            const near = [...box.values()].some(([i0, j0, i1, j1]) => i0 < 6 || j0 < 6 || i1 > GRID_N - 6 || j1 > GRID_N - 6);
            for (const [face, [i0, j0, i1, j1]] of box) {
              cubeToDir(face, (i0 + i1) / 2, (j0 + j1) / 2, d);
              const r = Math.hypot(i1 - i0, j1 - j0) * 0.5 * ((Math.PI / 2) * R / GRID_N) + 16;
              const h = R + heightField.groundDir(d[0], d[1], d[2]);
              const spot = [{ x: d[0] * h, y: d[1] * h, z: d[2] * h, r }];
              if (!near) terrain.refreshRegion(B.plotPoints, sites, spot, face, i0, j0, i1, j1);
              spots.push(spot[0]);
            }
            if (near) terrain.refresh(B.plotPoints, sites, spots);
            // Trees and rocks on the banks go up or down with them.
            for (const s of spots) {
              trees.reground(s.x, s.y, s.z, s.r);
              rocks.reground(s.x, s.y, s.z, s.r, (a, b, c) => heightField.groundDir(a, b, c));
            }
          }
          if (trailsNew) {
            const worn = trails.spots.splice(0).map((s) => {
              const k = 1 + heightField.groundDir(s.x / R, s.y / R, s.z / R) / R;
              return { x: s.x * k, y: s.y * k, z: s.z * k, r: s.r };
            });
            spots.push(...worn);
            if (!layoutNew) terrain.refreshSites(sites, worn);
            trailsNew = false;
          }
          if (layoutNew) {
            // Plots placed or removed since: their trampled earth.
            const ids = new Set<number>();
            B.list.forEach((b, k) => {
              ids.add(b.id);
              if (!spotById.has(b.id)) spots.push(all[k]);
            });
            for (const [id, p] of spotById) if (!ids.has(id)) spots.push(p);
            terrain.refreshSites(sites, spots);
          }
        });
        groundRedoLog.push({ ms: Math.round((performance.now() - tg) * 100) / 100, region: groundNew, layout: layoutNew, spots: spots.length, t: Math.round(now) });
        if (groundRedoLog.length > 40) groundRedoLog.shift();
        spotById.clear();
        B.list.forEach((b, k) => spotById.set(b.id, all[k]));
        layoutSeen = B.layoutVersion;
        editsSeen = B.edits.length;
        groundAt = now;
        for (const p of spots) {
          ground.invalidate(p.x, p.y, p.z, p.r + 8);
          rocks.invalidate(p.x, p.y, p.z, p.r + 8);
        }
      }
      const v = viewer?.panel.state;
      const override = v ? {
        size: v.size, fromSize: v.size > 0 && v.grown ? v.size - 1 : -1, progress: Math.min(1, v.progress), finished: v.progress >= 1,
        damage: v.damage, fire: v.fire, ruinS: v.ruin, tribe: v.tribe, use: v.use,
      } : undefined;
      const shownHuts = hutTargets(shown, villageList, alpha, override, (x, y, z) => heightField.groundDir(x, y, z), (id) => !lastSeen || lastSeen.isNow(id));
      for (const t of vesselPreview) shownHuts.push(t);
      for (const t of vesselView.targets(world.units.vessels, world.tick, alpha)) {
        // (Step 219: a canoe or balloon of others only while it is seen.)
        const v = fogMap ? world.units.vessels.byId(-1000000 - t.key) : undefined;
        if (!v || v.village === PLAYER_VILLAGE || world.vision.sees(playerTribe, v.point)) shownHuts.push(t);
      }
      shownHuts.push(...tradeBoats.targets);
      huts.sync(shownHuts);
      // Step 9b: a newborn steps out of the door: people standing near sometimes wave.
      const bl = world.units.births;
      if (bl.length && bl[bl.length - 1].tick > birthSeen) {
        for (const bt of newBirths(bl, birthSeen, world.tick)) {
          const hb = world.units.building(bt.hut);
          if (!hb || (lastSeen && !lastSeen.isNow(hb.id))) continue;
          const site = world.units.info(hb), dv = site.door, mid = site.c;
          birthAt.set(dv[0], dv[1], dv[2]).normalize();
          birthAt.multiplyScalar(R + heightField.groundDir(birthAt.x, birthAt.y, birthAt.z));
          kin.waveNear(birthAt, 12);
          // (Embers and light: out of the doorway to where the newborn stands, and up past the roof. A Storehouse is an open court: from its edge.)
          birthMid.set(mid[0], mid[1], mid[2]).normalize();
          birthMid.multiplyScalar(R + heightField.groundDir(birthMid.x, birthMid.y, birthMid.z));
          const top = huts.roofTop(birthMid, birthFrom) ? birthFrom.distanceTo(birthMid) : 4;
          if (hb.type === STOREHOUSE || !huts.homeDoor(birthMid, hb.size === 2 ? 5.4 : 3.3, birthFrom)) birthFrom.copy(birthMid).sub(birthAt).setLength(1.6).add(birthAt);
          birthFx.born(birthFrom, birthAt, world.units.villageOfSite(hb) % 4, top);
        }
        birthSeen = bl[bl.length - 1].tick;
      }
      if (viewer) huts.snap();
      huts.quakes = spellView.quake.shakers;
      huts.update(cam.camera, dts, sunV);
      huts.fx.setLight(Math.min(1, Math.max(0, (sunV.dot(upV.copy(cam.camera.position).normalize()) + 0.1) / 0.3)));
      if (placing) ghost.update(world, cam.screenToGround(pointer.x, pointer.y));
    });
    budget.report('Cliffs', 0);
    // The sea follows the camera (its grid is recentred under it each frame).
    budget.measure('Sea', () => sea.update(cam.camera, now / 1000));
    budget.measure('Lakes', () => { lakeView.update(); inlandMap.update(now); });

    // Time of day: sun, moon, stars; then the atmosphere tables and the shadow cascades for this view.
    if (skyRun.frame) { if (skyRun.on) day.hour = matchHour(world.tick, alpha, skyRun.shift); }
    else if (world.tick >= day.pending) day.hour = ((world.clock.s + world.clock.rate * alpha) / 3600) % 24;
    budget.measure('Weather', () => updateWeather(dts, alpha));
    if (day.evening && world.clock.rate && world.clock.s >= 23 * 3600 && world.clock.s < 23.5 * 3600) {
      day.evening = false;
      setClock(23, 0);
    }
    budget.measure('Colour and effects', () => {
      sunV.fromArray(skyRun.frame ? frameSun(skyRun.frame, day.hour) : sunDirection(home, day.hour));
      moonV.fromArray(skyRun.frame ? frameMoon(skyRun.frame, day.hour) : moonDirection(home, day.hour));
      aimLight(sun, sunV);
      aimLight(moon, moonV);
      // Spell book batch 6: the Swallowed Sun dims the sunlight (and the exposure below) while it lasts.
      sun.tint.setScalar((1 - 0.92 * blessView.dark) * (1 - lookNum(GATHER_LOOK, 'gloom') * spellView.gather.gloom));
      sky.sunDir.copy(sunV);
      sky.moonDir.copy(moonV);
      fogU.sun.value.copy(sunV);
      gradeSun.value.copy(sunV.dot(cam.rig.focus) > -0.04 * cam.rig.focus.length() ? sunV : moonV);
      starQ.setFromAxisAngle(pole, starAngle(day.hour));
      starM.makeRotationFromQuaternion(starQ);
      atmosphere.uStarRot.value.setFromMatrix4(starM);
      atmosphere.update(renderer, cam.camera, sunV, moonV, now / 1000);
      if (skyRun.frame) {
        sunV.toArray(sunArr);
        cam.rig.focus.toArray(focusArr);
        const h = localHour(skyRun.frame, sunArr, focusArr);
        mapPanel.setDay(dayText(dayPart(sunArr, focusArr, h), h, weatherTest || world.weather.level !== WEATHER_OFF ? skyHere ?? skyState(coverAt(frontsNow, focusArr), coverAt(frontsSoon, focusArr)) : null));
      }
      // Exposure for the time of day where the camera looks: bright day, a lift at dusk, dark but readable night.
      // Step 8: the grade table by the sun's height (golden hour, sunset, blue hour, night); the eye adapts slowly.
      const mu = upV.copy(cam.camera.position).normalize().dot(sunV);
      const gr = gradeAt(mu);
      exposure += (gr.exposure * (1 - 0.45 * blessView.dark) * (1 - lookNum(MOUNTAIN_LOOK, 'gloom') * spellView.mountain.gloom) - exposure) * Math.min(1, dts * 0.6);
      renderer.toneMappingExposure = exposure;
      gradeU.shadows.value.set(...gr.shadows);
      gradeU.highs.value.set(...gr.highs);
      gradeU.sat.value = gr.sat;
      gradeU.gamma.value = gr.gamma;
      gradeU.moonlit.value = gr.moonlit;
      post.bloom.strength.value = gr.bloom;
      post.setAoRadius(Math.min(10, Math.max(1.2, cam.rig.altitude * 0.03)));
    });
    budget.measure('Shadows', () => {
      // The cascades see the Huts' shadow stand-ins (their own layer) as well as everything the view sees.
      for (const l of csm.lights) {
        const c = l.shadow?.camera;
        if (c) c.layers.mask = 1 | (1 << CUTOUT_LAYER) | (1 << SHADOW_LAYER);
      }
      // Cascades reach further as the camera climbs; at the far zoom they cover the visible planet.
      // (From the planet's size: at least 0.75 R, which covers the close-up view out past the horizon.)
      csm.maxFar = Math.min(cam.camera.far, Math.max(0.75 * R, cam.rig.altitude * 4 + 0.6 * R));
      // Terrain out of view towards the sun still casts into it (long shadows at sunrise and sunset).
      terrain.shadowReach.copy(sunV).multiplyScalar(sunV.dot(upV) > 0 ? Math.min(2 * R, csm.maxFar) : 0);
      if (csm.camera) {
        csm.updateFrustums();
        scaleShadowBias(csm, sunV.dot(upV));
      }
    });

    // Step 8: this frame's fire lights: the buildings', the Spiritcallers', the flames'. The nearest campfire gets the
    // shadowed light; the 32 nearest of the rest that can light the screen go to the GPU.
    budget.measure('Fire light', () => {
      fireSrc.length = 0;
      fireIdx.length = 0;
      const night = Math.min(1, Math.max(0, (0.1 - sunV.dot(upV.copy(cam.camera.position).normalize())) / 0.22));
      for (const [k, f] of fuel) fuel.set(k, Math.max(0.3, f - dts * 0.0025 * f));
      huts.fireSources(fireSrc, night, fuelOf);
      for (let k = 0; k < fireSrc.length; k++) if (fireSrc[k].range > 9.5 && fireSrc[k].g < fireSrc[k].r * 0.6) fireIdx.push(k);
      budget.measure('Nomad camps', () => nomadCamps.update(cam.camera, dts, night));
      nomadCamps.lights(fireSrc);
      fireSrc.push(...callers.spiritLights);
      kin.fire.lights(fireSrc);
      combatFx.lights(fireSrc);
      budget.measure('Sky Stone', () => skyView.update(now / 1000, dts, fogMap ? world.units.wyrms.filter((w) => inSight({ x: w.p[0], y: w.p[1], z: w.p[2] })) : world.units.wyrms, world.tick, fireSrc));
      // Step 21: the Kin's hand torches and the posts and braziers (the nearest get real light; the rest glow).
      budget.measure('Torches', () => {
        kin.torchLights(fireSrc);
        const pt = PLAYER_VILLAGE % 4, g = world.units.graph;
        const pid = (t: { face: number; i: number; j: number }): number => g.idOf[t.face][pointIndex(t.i, t.j)];
        torchPosts.sync(lastSeen?.torches.list ?? world.torches.list, world.torches.version + (lastSeen?.torchVersion ?? 0), world.tick,
          () => true,
          (t) => !fogMap || t.tribe === pt || world.vision.sees(pt, pid(t)));
        torchPosts.update(night, now / 1000);
        torchPosts.lights(fireSrc, night);
      });
      // Step 12a: the land spells (ground redo, sea, effects, lava and its light).
      budget.measure('Spells', () => {
        spellTest?.update();
        spellShop?.update();
        arena?.update();
        duel?.update();
        spellInput.update(now);
        showEasedGround();
        if (lastSeen?.lateSea.length) {
          const d = [0, 0, 0];
          for (const e of lastSeen.lateSea.splice(0)) {
            cubeToDir(e.face, (e.i0 + e.i1) / 2, (e.j0 + e.j1) / 2, d);
            spellView.rebake([...d], Math.hypot(e.i1 - e.i0, e.j1 - e.j0) * 0.5 * ((Math.PI / 2) * R / GRID_N) + 10);
          }
        }
        spellView.threads = build.fireThreads();
        spellView.fxRate = simSpeed * matchRate();
        // Step 258: a Spiritcaller has fallen, or is back.
        const { fallen, returned } = passings.update();
        if (!net?.replaying) {
          for (const f of fallen) {
            spellView.fell(f);
            farewell.fell(f);
            if (!f.seen) continue;
            kin.moved(spellView.atSea(f.at), f.village % 4, f.by < 0 ? -1 : f.by % 4);
            const top = callers.crystalOf(f.id);
            if (top) kin.fx.burst('chip', top, 26, null, 3.4);
          }
          for (const r of returned) {
            spellView.returned(r);
            farewell.returned(r);
            if (r.seen) callers.play(r.id, 'appear');
          }
        }
        farewell.update(dts * spellView.fxRate);
        spellView.update(now, dts, world.tick, fireSrc, Math.min(1, accumulator / TICK_MS));
        tideWater.update(world.units.spells.tides, world.tick, Math.min(1, accumulator / TICK_MS));
        blessView.update(dts, world.tick, fireSrc);
        budget.measure('Births', () => birthFx.update(dts, cam.camera, fireSrc));
        greatBanner.update();
        // Spell book: trees Wildwood grew (spare places in the tree list), growing to full size.
        const grown = shown.woods.grown;
        if (grown.length) {
          for (const k of grown) trees.wild(k, world.trees, world.woods.since[k] < 50 ? -1e6 : now / 1000); // (step 247: a start's own wood stands full grown)
          grown.length = 0;
        }
        trees.growWild(now / 1000);
      });
      // Step 219: a fire out of sight lights nothing (its place in the list stays, others are found by their number).
      if (fogMap) {
        for (let k = 0; k < fireSrc.length; k++) if (!inSight(fireSrc[k])) fireSrc[k] = NO_FIRE;
        for (let k = fireIdx.length - 1; k >= 0; k--) if (fireSrc[fireIdx[k]] === NO_FIRE) fireIdx.splice(k, 1);
      }
      // Measured from the camera itself: close views get the shadow, the mid zoom (70 m up) does not need it.
      const strikeSun = spellView.spear.sun;
      fireShadow.flash = fireOn.shadow ? strikeSun : null;
      if (strikeSun && !fireOn.shadow) fireSrc.push(strikeSun);
      if (fireOn.shadow) fireShadow.update(cam.camera.position, fireSrc, fireIdx, now / 1000);
      else {
        fireShadow.light.intensity = 0;
        fireShadow.light.shadow.autoUpdate = false;
        fireShadow.on = false;
      }
      if (fireOn.light) fireLights.update(cam.camera, fireSrc, now / 1000);
      else fireLights.update(cam.camera, [], 0);
    });
    budget.report('Fire shadow', 0);
    if (!viewMode && !unitView) budget.measure('Hover outline', () => hoverOutline());
    if (!viewMode && !unitView) {
      budget.measure('World marks', () => updateMarks(dts));
      budget.measure('Food signs', () => foodSigns.update(sources, now / 1000));
      updateMapPanel(now / 1000);
      combatUi.update(cam.camera, now / 1000);
      budget.report('Attack pings', combatUi.ms);
      mapMarkers.night = Math.min(1, Math.max(0, (0.06 - sunV.dot(upV.copy(cam.camera.position).normalize())) / 0.16));
      mapMarkers.update(cam.camera, now / 1000);
      budget.report('Map markers', mapMarkers.ms);
    }
    budget.register('Mist', 0.3);
    budget.measure('Mist', () => {
      // Step 8: ground mist from dusk; moonlit when the moon is up; warm round the campfire with the shadowed light.
      const up = upV.copy(cam.camera.position).normalize();
      const mu = up.dot(sunV);
      mistU.amount.value = fireOn.mist ? Math.min(1, Math.max(0, (0.06 - mu) / 0.16)) : 0;
      const mUp = Math.max(0, up.dot(moonV));
      mistU.moon.value.set(0.005 + 0.011 * mUp, 0.0065 + 0.014 * mUp, 0.011 + 0.022 * mUp);
      const hs = fireShadow.index >= 0 ? fireSrc[fireShadow.index] : null;
      if (hs) mistU.fire.value.set(hs.x, hs.y, hs.z, fireShadow.weight);
      else mistU.fire.value.w = 0;
    });
    budget.measure('Effects', () => {
      const night = Math.min(1, Math.max(0, (0.1 - sunV.dot(upV.copy(cam.camera.position).normalize())) / 0.22));
      const spots = huts.siteSpots(fuelOf);
      firesNow = (nomadCamps.fires.length ? [...spots.fires, ...nomadCamps.fires] : spots.fires).filter(inSight);
      campFx.update(cam.camera, firesNow, spots.totems.filter(inSight), night, fireSrc);
      // Heat shimmer over the campfire with the shadowed light, only close (fades out from 12 to 30 m away).
      const hs = fireShadow.index >= 0 ? fireSrc[fireShadow.index] : null;
      shimmerU.strength.value = 0;
      if (hs && fireOn.shimmer) {
        const c = cam.camera;
        const hp = new THREE.Vector3(hs.x, hs.y, hs.z);
        const up = hp.clone().normalize();
        const dist = hp.distanceTo(c.position);
        const air = hp.clone().addScaledVector(up, 0.9).project(c);
        const top = hp.clone().addScaledVector(up, 2.2).project(c);
        if (air.z < 1 && dist < 30) {
          shimmerU.at.value.set(air.x * 0.5 + 0.5, air.y * 0.5 + 0.5);
          shimmerU.radius.value = Math.max(0.01, Math.abs(top.y - air.y) * 0.5 * 0.55 + 0.01);
          shimmerU.aspect.value = c.aspect;
          shimmerU.strength.value = fireShadow.weight * Math.min(1, Math.max(0, (30 - dist) / 18));
        }
      }
      // Step 27b: Ember Rain's heat haze over its circle (wins over the campfire's while it is stronger); step 31: or
      // Fire Mountain's, whichever is stronger.
      const hz = spellView.mountain.haze.strength > spellView.embers.haze.strength ? spellView.mountain.haze : spellView.embers.haze;
      if (fireOn.shimmer && hz.strength > shimmerU.strength.value && inSight(hz.at)) {
        const c = cam.camera;
        const up = hz.at.clone().normalize();
        const air = hz.at.clone().project(c), top = hz.at.clone().addScaledVector(up, hz.height).project(c);
        if (air.z < 1) {
          shimmerU.at.value.set(air.x * 0.5 + 0.5, air.y * 0.5 + 0.5);
          shimmerU.radius.value = Math.max(0.02, Math.abs(top.y - air.y) * 0.5 * 0.8 + 0.02);
          shimmerU.aspect.value = c.aspect;
          shimmerU.strength.value = hz.strength;
        }
      }
    });
    const tRender = performance.now();
    passCounts.draws = 0;
    passCounts.tris = 0;
    // Spirit Bolt's thump: the camera shakes for a moment where a bolt crashes down (only while drawing this frame).
    boltShake = Math.max(boltShake * Math.exp(-dts * 9), spellView.bolts.shake);
    spellView.bolts.shake = 0;
    // Sky Spear's crack: sharper and shorter than the bolt's thump; its white flash over the whole screen.
    spearShake = Math.max(spearShake * Math.exp(-dts * 18), spellView.spear.shake);
    spellView.spear.shake = 0;
    // Fire Mountain's rumble, heave and blast (slower to settle than the bolt's thump).
    mountainShake = Math.max(mountainShake * Math.exp(-dts * 6), spellView.mountain.shake);
    spellView.mountain.shake = 0;
    // Earthshake's rolling shake: slow swaying waves (not a jitter) that fade as it ends.
    quakeShake = Math.max(quakeShake * Math.exp(-dts * 2.5), spellView.quake.shake);
    spellView.quake.shake = 0;
    quakeRollT += dts;
    const shakeAmp = Math.max(boltShake, spearShake, mountainShake, quakeShake * 0.25);
    const fl = spellView.spear.flash;
    if (fl !== flashShown) {
      flashShown = fl;
      // (Below 0: a blink of darkness.)
      flashEl.style.background = fl < 0 ? '#04030c' : '#f4f0ff';
      flashEl.style.mixBlendMode = fl < 0 ? 'normal' : 'screen';
      flashEl.style.opacity = Math.abs(fl) > 0.005 ? Math.abs(fl).toFixed(3) : '0';
    }
    let shakeOff = shakeAmp > 0.004 ? new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(shakeAmp * 2) : null;
    if (quakeShake > 0.004) {
      const q = quakeShake * 0.6, t = quakeRollT;
      const roll = new THREE.Vector3(Math.sin(t * 5.3) + 0.5 * Math.sin(t * 11.7 + 1), Math.sin(t * 4.1 + 2) + 0.4 * Math.sin(t * 9.3), Math.sin(t * 6.2 + 4) * 0.6).multiplyScalar(q);
      shakeOff = shakeOff ? shakeOff.add(roll) : roll;
    }
    if (shakeOff) cam.camera.position.add(shakeOff);
    budget.measure('Fog over spells', veilMagic);
    if (framesDrawn > LOADED_FRAMES) emptyMeshes.hide();
    // (Where everything stands is worked out once, not again for each pass: nothing moves while a frame is drawn.)
    scene.updateMatrixWorld();
    scene.matrixWorldAutoUpdate = false;
    const casters = warmed && framesDrawn < LOADED_FRAMES ? showCasters(scene) : null;
    post.render();
    casters?.();
    if (shakeOff) cam.camera.position.sub(shakeOff);
    scene.matrixWorldAutoUpdate = true;
    emptyMeshes.show();
    // Step 15b: the match clock and her return under the map; the end screen once someone has won.
    if (screens && world.match.sides.length) {
      const back = world.units.callerReturn(PLAYER_VILLAGE);
      mapPanel.setMatch(clockOf(world.tick), screens.speedX, back > 0 ? `Spiritcaller returns in ${Math.ceil(back / 10)} s` : back === 0 && !world.units.circleOf(PLAYER_VILLAGE) ? 'Build a Spirit Circle to bring your Spiritcaller back' : '');
      const M = world.match;
      const mine = M.sides.indexOf(PLAYER_VILLAGE);
      // Step 40: with more than one rival, your match ends when your side is out (the others play on behind it).
      const outAt = mine >= 0 && M.sides.length > 2 ? M.outAt[mine] : -1;
      if (net && outAt >= 0) net.defeated();
      // Word of a tribe that gave up (step 275), lost its last Storehouse, has one again or fell (step 276) while the match
      // goes on. (It leads home, not to a village you may not know.)
      for (const v of M.sides) {
        const now1 = M.conceded.includes(v) ? 'conceded' : M.isOut(v) ? 'is out of the match' : M.timeLeft(v, world.tick) >= 0 ? 'lost its last Storehouse' : '';
        const was = standings.get(v) ?? '';
        if (now1 === was) continue;
        standings.set(v, now1);
        if (v === PLAYER_VILLAGE || !M.on || net?.replaying) continue;
        alerts.tell(`${tribeName(v)} ${now1 || 'has a Storehouse again'}`, world.units.villagePos(PLAYER_VILLAGE), now / 1000);
      }
      if (net && M.endedAt >= 0 && !netEnded) {
        // (Shown again when the others finish, now with the way back to the lobby.)
        netEnded = true;
        endShown = false;
        net.ended(M.endedAt, M.winner >= 0 ? net.start.tribes.findIndex((t) => t.village === M.winner) : -1);
        netMatch!.session.forget();
      }
      if ((M.endedAt >= 0 || outAt >= 0) && !endShown && !net?.replaying) {
        endShown = true;
        if (!net) dropMatch(); // step 102: nothing left to continue
        const order = [mine, ...M.sides.map((_, k) => k).filter((k) => k !== mine)];
        sound.effect(M.winner === PLAYER_VILLAGE ? 'won' : 'lost');
        screens.showEnd({
          result: M.winner === PLAYER_VILLAGE ? 'win' : M.winner === -2 && outAt < 0 ? 'draw' : 'lose',
          ticks: outAt >= 0 && M.endedAt < 0 ? outAt : M.endedAt,
          rivals: M.sides.length - 1,
          goesOn: !!net && M.endedAt < 0,
          // (A win is by concession when the last side to go out gave up.)
          stores: M.winner === PLAYER_VILLAGE ? M.fell.some((v) => M.outAt[M.sides.indexOf(v)] === Math.max(...M.outAt)) : M.fell.includes(PLAYER_VILLAGE),
          conceded: M.winner === PLAYER_VILLAGE ? M.conceded.some((v) => M.outAt[M.sides.indexOf(v)] === Math.max(...M.outAt)) : M.conceded.includes(PLAYER_VILLAGE),
          names: order.map((k) => (netMatch ? netMatch.nameOf(M.sides[k]) : k === mine ? 'Your tribe' : M.sides.length > 2 ? named(TRIBE_NAMES[M.sides[k] % 4]) : 'Rival')),
          tallies: order.map((k) => M.tally[k]),
          tribes: order.map((k) => M.sides[k] % 4),
        });
      }
    }
    if (fogMap) {
      const tribe = PLAYER_VILLAGE % 4;
      const t0 = performance.now();
      if (fogMap.update(world.vision.version[tribe], world.vision.visible[tribe], world.vision.explored[tribe]) && now - fogMinimapAt > 2000) {
        fogMinimapAt = now;
        minimap.invalidate();
      }
      budget.report('Fog', performance.now() - t0);
    }
    if (!viewMode && !unitView) {
      alerts.update(now / 1000);
      budget.measure('Hints', () => updateHints(now));
      if (world.tick >= findsTick + 5 || world.tick < findsTick) {
        findsTick = world.tick;
        budget.measure('Scout finds', () => lookForFinds(now / 1000));
      }
    }
    if (matchMode && !viewMode && !unitView) budget.measure('Sound', () => { tellSound(now); tellEffects(); });
    updateInspect();
    if (minimap.el.isConnected) {
      minimap.update(cam.rig.up.toArray(), cam.rig.forward.toArray(), footprint, mapDots, now);
      budget.report('Minimap', minimap.big ? 0 : minimap.ms);
      budget.report('Big map', minimap.big ? minimap.ms : 0);
    }
    const renderMs = performance.now() - tRender;
    stats.terrainChunks = terrain.drawn;
    stats.terrainPending = terrain.pending;
    stats.ground = `grass ${ground.counts.grass}+${ground.counts.blades} blades, plants ${ground.counts.plants}, boulders ${rocks.boulderCount} (${rocks.counts.near} near), stones ${rocks.counts.stones}`;
    stats.buildings = huts.stats.huts ? `huts ${huts.stats.huts} (${huts.stats.draws} draws, ${(huts.stats.triangles / 1000).toFixed(0)}k tris)` : '';
    stats.units = world.units.list.length || kin.viewer ? `kin ${world.units.list.length}: close ${kin.stats.posed} IK + ${kin.stats.close}, mid ${kin.stats.mid}, far ${kin.stats.far}, stand-ins ${kin.stats.standIns} (${kin.stats.draws} draws, ${(kin.stats.triangles / 1000).toFixed(0)}k tris)` : '';
    stats.trees = `trees ${trees.counts[0]} pine, ${trees.counts[1]} birch (${trees.nearCount} near, ${trees.midCount} mid)`;
    stats.drawCalls = passCounts.draws;
    stats.triangles = passCounts.tris;
    stats.shadowDraws = renderer.info.render.drawCalls - passCounts.draws;
    stats.shadowTriangles = renderer.info.render.triangles - passCounts.tris;
    if (gpuInfo.timestamps) {
      renderer.resolveTimestampsAsync('render').then((ms) => {
        if (typeof ms === 'number' && ms > 0) stats.gpuMs = ms;
      });
    }

    // Frame breakdown for the speed check's hitch report (only while recording, so normal play allocates nothing).
    const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
    stats.detail = !stats.isRecording ? null : {
      cpuMs: performance.now() - t0,
      terrainMs,
      renderMs,
      uploads: terrain.uploads,
      newMeshes: terrain.meshesCreated - created0,
      heapMB: mem ? mem.usedJSHeapSize / 1048576 : 0,
      altitude: cam.rig.altitude,
      programs: renderer.info.memory.programs,
    };
    stats.frame(now, dt);
    checkSlow(now, dt);
    budget.measure('Game rules and interface', () => overlay.update(now));
    budget.endFrame();
  });
}

/** Tool-only: finds a snowy peak and a cliff coast near village 0, as unit directions. */
function findLandmarks(world: World, hf: HeightField): { peak: number[]; cliff: number[]; cliffSea: number[]; village0Sea: number[] } {
  const info = world.terrain.info();
  const d = [0, 0, 0];
  cubeToDir(info.highest.face, info.highest.i, info.highest.j, d);
  const peak = [...d];
  // Cliff: the steepest drop into the sea within 400 m of village 0; also the sea direction from village 0.
  const v0 = villageDir(0);
  let best = 0;
  let cliff = v0.toArray() as number[];
  let cliffSea = cliff;
  let sx = 0, sy = 0, sz = 0;
  const v = world.terrain.villages[0];
  for (let dj = -140; dj <= 140; dj += 2) {
    for (let di = -140; di <= 140; di += 2) {
      const s = v.i + di;
      const t = v.j + dj;
      if (s < 2 || t < 2 || s > GRID_N - 2 || t > GRID_N - 2) continue;
      cubeToDir(v.face, s, t, d);
      const h = hf.smooth(v.face, s, t);
      if (h < 0 && di * di + dj * dj < 50 * 50) {
        sx += d[0] - v0.x;
        sy += d[1] - v0.y;
        sz += d[2] - v0.z;
      }
      const drop = h - Math.min(hf.smooth(v.face, s + 2, t), hf.smooth(v.face, s - 2, t), hf.smooth(v.face, s, t + 2), hf.smooth(v.face, s, t - 2));
      if (h > 6 && drop > best && di * di + dj * dj > 30 * 30) {
        best = drop;
        cliff = [...d];
        // Direction of the sea below it.
        const lo = [[2, 0], [-2, 0], [0, 2], [0, -2]].reduce((a, b) => (hf.smooth(v.face, s + b[0], t + b[1]) < hf.smooth(v.face, s + a[0], t + a[1]) ? b : a));
        cubeToDir(v.face, s + lo[0] * 4, t + lo[1] * 4, d);
        cliffSea = [...d];
      }
    }
  }
  return { peak, cliff, cliffSea, village0Sea: [v0.x + sx, v0.y + sy, v0.z + sz] };
}

/**
 * For the ground close-up screenshots: the nearest spot to village 0 where each material clearly dominates
 * (a patch about 10 m across), using the same placement rules as the terrain material.
 */
function findGroundSpots(hf: HeightField, villages: number[]): Record<string, number[] | null> {
  const cell = ((Math.PI / 2) * R) / GRID_N;
  const v0 = villageDir(0);
  const d = [0, 0, 0];
  const weightsAt = (f: number, s: number, t: number): number[] => {
    const h = hf.smooth(f, s, t);
    const gx = (hf.smooth(f, s + 1, t) - hf.smooth(f, s - 1, t)) / (2 * cell);
    const gy = (hf.smooth(f, s, t + 1) - hf.smooth(f, s, t - 1)) / (2 * cell);
    const c = 1 / Math.sqrt(1 + gx * gx + gy * gy);
    cubeToDir(f, s, t, d);
    return materialWeights(numOps, h, c, forestMask(d[0], d[1], d[2], villages), villageMask(d[0], d[1], d[2], villages));
  };
  const out: Record<string, number[] | null> = {};
  for (const [name, m] of [['grass', MAT.grass], ['sand', MAT.sand], ['forest', MAT.forest], ['rock', MAT.rock]] as const) {
    let best: number[] | null = null;
    let bestDist = Infinity;
    for (let f = 0; f < 6; f++) {
      for (let t = 4; t <= GRID_N - 4; t += 2) {
        for (let s = 4; s <= GRID_N - 4; s += 2) {
          cubeToDir(f, s, t, d);
          const dist = (d[0] - v0.x) ** 2 + (d[1] - v0.y) ** 2 + (d[2] - v0.z) ** 2;
          if (dist >= bestDist) continue;
          // The spot and four points around it (6 m away; 3 m for narrow beaches) must all be this material.
          const k = m === MAT.sand ? 1 : 2;
          let ok = true;
          for (const [a, b] of [[0, 0], [k, 0], [-k, 0], [0, k], [0, -k]]) {
            if (weightsAt(f, s + a, t + b)[m] < (m === MAT.rock || m === MAT.sand ? 0.8 : 0.9)) {
              ok = false;
              break;
            }
          }
          if (!ok) continue;
          bestDist = dist;
          cubeToDir(f, s, t, d);
          best = [...d];
        }
      }
    }
    out[name] = best;
  }
  return out;
}

/** Unit viewer: the flattest dry spot within 40 m of a village (direction). */
function findFlatSpot(hf: HeightField, near: number[]): number[] {
  return scanSpot(hf, near, (h, slope) => (h > 1 ? -slope : -Infinity));
}
/** Unit viewer: a dry spot within 60 m of a village with a slope near 20 degrees (for the foot IK). */
function findSlopeSpot(hf: HeightField, near: number[]): number[] {
  return scanSpot(hf, near, (h, slope) => (h > 1 ? -Math.abs(slope - 0.36) : -Infinity));
}
function scanSpot(hf: HeightField, near: number[], score: (h: number, slope: number) => number): number[] {
  const c = new THREE.Vector3(near[0], near[1], near[2]).normalize();
  const a = new THREE.Vector3(0, 1, 0).cross(c).normalize();
  if (a.lengthSq() < 0.5) a.set(1, 0, 0);
  const b = new THREE.Vector3().crossVectors(c, a);
  let best = c.toArray() as number[], bs = -Infinity;
  const e = 1 / R;
  const g = (v: THREE.Vector3) => hf.groundDir(v.x, v.y, v.z);
  for (let y = -50; y <= 50; y += 2.5)
    for (let x = -50; x <= 50; x += 2.5) {
      const d = c.clone().addScaledVector(a, x / R).addScaledVector(b, y / R).normalize();
      const h = g(d);
      const sx = (g(d.clone().addScaledVector(a, e)) - g(d.clone().addScaledVector(a, -e))) / 2;
      const sy = (g(d.clone().addScaledVector(b, e)) - g(d.clone().addScaledVector(b, -e))) / 2;
      const s = score(h, Math.hypot(sx, sy)) - Math.hypot(x, y) * 0.0005;
      if (s > bs) {
        bs = s;
        best = d.toArray();
      }
    }
  return best;
}

boot().catch((err) => {
  console.error(err);
  loading.fail(err);
});

/** Step 7c: a sparring dummy (a post with a crossbar and a bound bundle of straw for a head). */
function makeDummy(): THREE.Group {
  const g = new THREE.Group();
  const wood = new THREE.MeshStandardNodeMaterial({ color: 0x6e5236, roughness: 0.9 });
  const straw = new THREE.MeshStandardNodeMaterial({ color: 0xb59a5e, roughness: 1 });
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 1.7, 7), wood);
  post.position.y = 0.85;
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.9, 6), wood);
  bar.rotation.z = Math.PI / 2;
  bar.position.y = 1.3;
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.2, 0.55, 8), straw);
  body.position.y = 1.15;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 6), straw);
  head.position.y = 1.6;
  for (const m of [post, bar, body, head]) {
    m.castShadow = true;
    g.add(m);
  }
  g.name = 'sparring-dummy';
  return g;
}

/** The animation viewer's state between frames. */
interface UnitViewer {
  panel: UnitPanel;
  flat: number[];
  slope: number[];
  /** Start the picked animation from the top (a new pick or "Play again"). */
  restart: boolean;
  /** An action is due to start once the wait is over. */
  pending?: boolean;
  /** The held action that is on ('' none). */
  held: string;
  wait: number;
  /** Where on the walking circle the person is (radians). */
  angle: number;
  /** Huts taken off the viewer's spots. */
  removed?: Set<number>;
}
