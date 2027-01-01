/**
 * Step 272 (Elliott, 2026-12-31): the game's own names. The code, the rules and the tests keep their English words; what the
 * player reads goes through `named` (words), `namedHtml` (markup) or `glossOf` (the small English line under a name) as it is put
 * on the screen. The names and what they mean: https://claude.ai/artifact/1FsH2ATnFFjGLbXBa51gWP
 *
 * A new thing with a name gets a line in NAMES (and GLOSS), and new places that show words must use `named`.
 * Never put a player's own name through it. "Plain names" in Settings brings the English back (?names=plain or ?names=ours
 * for one visit); it holds from the next load, so everything made at the start agrees. Outside a browser: English.
 */
import { settings } from './settings';

/** English (one, and more than one if it differs), our name (the same for one and many), and the small English line. */
const NAMES: readonly (readonly [english: string, ours: string, gloss?: string])[] = [
  // People.
  ['Kin', 'Miruen', 'villagers'],
  ['Shieldbearer|Shieldbearers', 'Gorven', 'shield warrior'],
  ['Emberthrower|Emberthrowers', 'Keshven', 'fire thrower'],
  ['Truthsinger|Truthsingers', 'Onaven', 'truth singer'],
  ['Shade|Shades', 'Nukven', 'spy'],
  ['Spiritcaller|Spiritcallers|Shaman|Shamans', 'Eyaven', 'shaman'],
  ['Wanderer|Wanderers', 'Yovari', 'wild people'],
  // Tribes.
  ['Bison', 'Dombru', 'bison'],
  ['Lion|Lions', 'Raharu', 'lion'],
  ['Serpent|Serpents', 'Shessik', 'serpent'],
  ['Owl|Owls', 'Huvai', 'owl'],
  // Buildings and vehicles.
  ['Hut|Huts', 'Mirutala', 'home'],
  ['Storehouse|Storehouses', 'Samatala', 'storehouse'],
  ['Shieldbearer lodge', 'Gortala', 'shield lodge'],
  ['Emberthrower lodge', 'Keshtala', 'fire lodge'],
  ['Truthsinger lodge', 'Onatala', 'singer lodge'],
  ['Shade lodge', 'Nuktala', 'spy lodge'],
  ['Spirit Circle|Spirit Circles', 'Eyatala', 'spirit circle'],
  ['Dock|Docks', 'Luntala', 'dock'],
  ['Balloon Hut|Balloon Huts', 'Vaitala', 'balloon maker'],
  ['Watch Tower|Watch Towers', 'Senvai', 'watch tower'],
  ['Campfire|Campfires|campfire|campfires', 'Keshona', 'campfire'],
  ['Canoe|Canoes|canoe|canoes', 'Lunaylo', 'canoe'],
  ['Balloon|Balloons|balloon|balloons', 'Vayalo', 'balloon'],
  // Food, mana and ancient sites.
  ['Food Source|Food Sources', 'Samadom', 'food source'],
  ['Berries|Berry grove|Berry groves|berry grove|berry groves', 'Pilusama', 'berry grove'],
  ['Hunting ground|Hunting grounds|hunting ground|hunting grounds', 'Brosama', 'hunting ground'],
  ['Fishing water|Fishing ground|Fishing grounds|fishing ground|fishing grounds', 'Lunsama', 'fishing ground'],
  ['mana|Mana', 'Eyune', 'mana'],
  ['Watcher Head|Watcher Heads', 'Sendom', 'stone head'],
  ['Spirit Spring|Spirit Springs', 'Eyalun', 'spirit spring'],
  ['Hall of the First Ones|Hall', 'Orutala', 'ancient hall'],
  ['Sky Stone', 'Vaidom', 'sky stone'],
  ['Starwyrm|Starwyrms', 'Vaivrai', 'sky beast'],
  // Spells: the word she shouts (voices.ts).
  ['Spirit Bolt', 'Zhek', 'spirit bolt'],
  ['Sky Spear', 'Vairak', 'sky spear'],
  ['Ember Rain', 'Vaikeshu', 'ember rain'],
  ['Fire Mountain', 'Keshadomba', 'fire mountain'],
  ['Earthshake', 'Dododom', 'earthshake'],
  ['Level Ground', 'Hessadom', 'level ground'],
  ['Rising Path', 'Lunando', 'rising path'],
  ["Sea's Hunger", 'Lungro', "sea's hunger"],
  ['Whirlwind', 'Weowesh', 'whirlwind'],
  ['Stinging Swarm', 'Zizikee', 'stinging swarm'],
  ['Wasting Fever', 'Gheshle', 'wasting fever'],
  ['Mist Veil', 'Fulumey', 'mist veil'],
  ['Trance Song', 'Onalena', 'trance song'],
  ['War Fever', 'Hargara', 'war fever'],
  ['Spirit Ward', 'Goruba', 'spirit ward'],
  ['Call of Kin', 'Mirulay', 'call of kin'],
  ['Shadow Host', 'Nukmirura', 'shadow host'],
  ['Night Drake', 'Nukavrai', 'night drake'],
  ['Spirit Step', 'Eeyan', 'spirit step'],
  ['Last Gathering', 'Eya Miru Ona', 'last gathering'],
  // Terrains (their plain words stand beside them in the setup already: PLAIN in planetChoices.ts).
  ['Greenwood', 'Oshudom', 'woods'],
  ['Sunscar', 'Sharadom', 'desert'],
  ['Greenwild', 'Zizidom', 'jungle'],
  ['Goldgrass', 'Weodom', 'savanna'],
  ['Frostmoor', 'Kivadom', 'tundra'],
  ['Mirefen', 'Fuludom', 'swamp'],
  ['Ashlands', 'Keshdom', 'volcanic'],
  ['Emberleaf', 'Ambradom', 'autumn woods'],
  ['Stonecrown', 'Gordom', 'highlands'],
  ['Saltshore', 'Lunadom', 'beaches'],
];

const OURS = new Map<string, string>(), GLOSS = new Map<string, string>();
for (const [english, ours, gloss] of NAMES) for (const e of english.split('|')) {
  OURS.set(e, ours);
  if (gloss) GLOSS.set(e, gloss);
}
// (Longest first: "Balloon Hut" before "Hut". An "a" or "an" before a name goes along, to fit the new one.)
const FIND = new RegExp(`\\b(?:(an?|An?)( ))?(${[...OURS.keys()].sort((a, b) => b.length - a.length).join('|')})\\b`, 'g');

/** English words with the names in our own language. */
export const toOurs = (text: string): string => text.replace(FIND, (_, a: string | undefined, gap: string | undefined, name: string) => {
  const ours = OURS.get(name)!;
  return a ? `${a[0]}${/^[AEIO]/.test(ours) ? 'n' : ''}${gap}${ours}` : ours;
});
/** The same for markup: only what is read (between the tags, and their title and aria-label), never a class or a path. */
export const htmlToOurs = (html: string): string => html.split(/(<[^>]*>)/).map((part) => (part.startsWith('<')
  ? part.replace(/\b(title|aria-label)="([^"]*)"/g, (_, k: string, v: string) => `${k}="${toOurs(v)}"`) : toOurs(part))).join('');
/** The small English line for a thing by its English name ('' if it has none of our names). */
export const glossIn = (english: string): string => GLOSS.get(english) ?? '';

const asked = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('names');
/** Whether the player reads our names in this visit. */
export const OUR_NAMES = typeof document !== 'undefined' && (asked ? asked !== 'plain' : !settings.plainNames);

// (Some words are put up every frame: the last ones are remembered.)
const known = new Map<string, string>();
function kept(key: string, text: string, make: (t: string) => string): string {
  let out = known.get(key + text);
  if (out === undefined) {
    if (known.size > 2000) known.clear();
    known.set(key + text, (out = make(text)));
  }
  return out;
}
export const named = (text: string): string => (OUR_NAMES && text ? kept('t', text, toOurs) : text);
export const namedHtml = (html: string): string => (OUR_NAMES && html ? kept('h', html, htmlToOurs) : html);
export const glossOf = (english: string): string => (OUR_NAMES ? glossIn(english) : '');
/**
 * Step 296: a hint's words as markup: {Hut} is a name with what it means behind it, "Mirutala (home)" ({Hut|Huts}: the
 * meaning of the first, the words of the second), [F2] a key. With plain names only the name.
 */
export function taughtHtml(text: string, ours = OUR_NAMES): string {
  const means: string[] = [];
  const marked = text.replace(/\{([^}|]+)(?:\|([^}]+))?\}/g, (_, name: string, words?: string) => { means.push(ours ? glossIn(name) : ''); return `${words ?? name}\u0001`; });
  return (ours ? toOurs(marked) : marked).replace(/\u0001/g, () => { const m = means.shift(); return m ? ` <i>(${m})</i>` : ''; }).replace(/\[([^\]]+)\]/g, '<kbd>$1</kbd>');
}
/** The small line as markup, to stand under a name. */
export const glossHtml = (english: string): string => (glossOf(english) ? `<small class="gloss">${glossOf(english)}</small>` : '');
