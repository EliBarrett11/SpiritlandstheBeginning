/**
 * Step 9a: the interface's icons and cursors, drawn in code (there is no interface art yet: a later art pass replaces
 * them here, in one place). Simple carved shapes in the warm bone colour of the panels' text.
 */
const INK = '#ead6ae';
const DARK = '#24170f';

const svg = (body: string, size = 24): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="${INK}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

/** A stack of three log ends. */
export const ICON_WOOD = svg(
  `<circle cx="7" cy="16" r="3.6"/><circle cx="17" cy="16" r="3.6"/><circle cx="12" cy="8.2" r="3.6"/>` +
    `<circle cx="7" cy="16" r="1.2"/><circle cx="17" cy="16" r="1.2"/><circle cx="12" cy="8.2" r="1.2"/>`,
);
/** Step 189: an hourglass (how long it takes). */
export const ICON_TIME = svg(`<path d="M6.5 3.5h11M6.5 20.5h11M8 3.5c0 5 3 6 4 8.5 1-2.5 4-3.5 4-8.5M8 20.5c0-5 3-6 4-8.5 1 2.5 4 3.5 4 8.5"/>`);
/** A standing figure. */
export const ICON_KIN = svg(`<circle cx="12" cy="5.5" r="2.6"/><path d="M12 8.5v7M7.5 11.5l4.5-2 4.5 2M9 21l3-5.5 3 5.5"/>`);
/** Step 241: your Spiritcaller: a figure in a crown of feathers, with a staff. */
export const ICON_CALLER = svg(`<circle cx="10.5" cy="8.2" r="2.4"/><path d="M8.2 6.2L6.4 3M10.5 5.5V2M12.8 6.2L14.6 3M10.5 10.8v5.4M6.8 13.6l3.7-1.6 7.5 1.2M7 21.5l3.5-5.3 3.5 5.3M18 6.5v15"/><circle cx="18" cy="5" r="1.4"/>`);
/** A figure with a small rest mark (z) by its head. */
export const ICON_IDLE = svg(`<circle cx="10" cy="6" r="2.6"/><path d="M10 9v6.5M6.5 12l3.5-1.6 3.5 1.6M7.5 21l2.5-5.5 2.5 5.5"/><path d="M16 3.5h4l-4 4h4" stroke-width="1.4"/>`);
/** Orders: footprints toward a ring. */
export const ICON_MOVE = svg(`<ellipse cx="17" cy="17" rx="5" ry="2.6"/><path d="M5 5.5l2.2 2.2M8.5 9l2.2 2.2M12 12.5l2 2"/>`);
/** A stone axe. */
export const ICON_CHOP = svg(`<path d="M6 20L17 6"/><path d="M13.5 4.2c2.6-1.4 5.8-.4 6.6 2.4l-4.6 3.6-3.6-2.8z" fill="${INK}" fill-opacity=".25"/>`);
/** An open hand: halt. */
export const ICON_STOP = svg(`<path d="M8 13V6.5a1.4 1.4 0 0 1 2.8 0V12M10.8 11V4.6a1.4 1.4 0 0 1 2.8 0V11M13.6 11V5.6a1.4 1.4 0 0 1 2.8 0V12M16.4 12V8.4a1.4 1.4 0 0 1 2.8 0v5.2c0 4-2.6 6.8-6.4 6.8-2.6 0-4.2-1.2-5.6-3.4L5 13.4a1.4 1.4 0 0 1 2.3-1.6L8 13"/>`);
/** A hut with smoke: back to village life. */
export const ICON_LIFE = svg(`<path d="M3.5 19.5L12 7.5l8.5 12z"/><path d="M10 19.5v-4h4v4"/><path d="M12 7.5c-.8-1.6.6-2.4 0-4" stroke-width="1.3"/>`);

/** A cursor from an SVG (hot spot in px). */
const cursor = (body: string, hx: number, hy: number, fallback: string): string =>
  `url("data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="32" height="32" fill="none" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`,
  )}") ${hx} ${hy}, ${fallback}`;

/** Over the ground with Kin selected: a ring to walk to. */
export const CURSOR_MOVE = cursor(
  `<ellipse cx="16" cy="20" rx="9" ry="4.6" stroke="${DARK}" stroke-width="4"/><ellipse cx="16" cy="20" rx="9" ry="4.6" stroke="${INK}" stroke-width="2"/>` +
    `<path d="M16 4v12" stroke="${DARK}" stroke-width="4"/><path d="M16 4v12" stroke="${INK}" stroke-width="2"/>`,
  16, 20, 'crosshair',
);
/** Over a tree with Kin selected: the stone axe. */
export const CURSOR_CHOP = cursor(
  `<path d="M5 28L21 8" stroke="${DARK}" stroke-width="5"/><path d="M5 28L21 8" stroke="#c9a878" stroke-width="2.6"/>` +
    `<path d="M17 5.5c3.6-2 8-.6 9 3.4l-6.4 5-5-3.9z" fill="#8f8a80" stroke="${DARK}" stroke-width="1.8"/>`,
  4, 28, 'pointer',
);

/** Step 9b: a small round Hut (the build bar's Hut). */
export const ICON_HUT = svg(`<path d="M3 19.5c0-6 4-10.5 9-10.5s9 4.5 9 10.5z"/><path d="M10.2 19.5v-4.2a1.8 1.8 0 0 1 3.6 0v4.2"/><path d="M9 9.6L12 4l3 5.6" stroke-width="1.3"/>`);
/** Step 9b: a mallet: building. */
export const ICON_BUILD = svg(`<path d="M5 20l8.5-8.5"/><rect x="11.5" y="3.5" width="9" height="5.5" rx="1.2" transform="rotate(45 16 6.25)" fill="${INK}" fill-opacity=".25"/>`);
/** Step 9b: later buildings (greyed in the build bar): a long lodge, a shrine stone, a lookout. */
export const ICON_LODGE = svg(`<path d="M2.5 18.5c1-5 4.5-8.5 9.5-8.5s8.5 3.5 9.5 8.5z"/><path d="M6 18.5v-3M18 18.5v-3"/>`);
export const ICON_SHRINE = svg(`<path d="M8 20.5l1-13 3-3 3 3 1 13z"/><path d="M5.5 20.5h13"/><circle cx="12" cy="11" r="1.6"/>`);
export const ICON_LOOKOUT = svg(`<path d="M8 21l2-12M16 21l-2-12M9.2 14h5.6"/><path d="M6.5 9h11l-5.5-5z"/>`);
/** Step 9b: settings (a carved disc with notches). */
export const ICON_SETTINGS = svg(`<circle cx="12" cy="12" r="3.2"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/>`);
/** Step 9b: a cradle (births). */
export const ICON_BIRTH = svg(`<path d="M4 12h16c0 4.4-3.6 7-8 7s-8-2.6-8-7z"/><circle cx="9.5" cy="9" r="2"/><path d="M6 21l2-2M18 21l-2-2"/>`);

/** Step 9b: over a Hut site with Kin selected: the mallet. */
export const CURSOR_BUILD = cursor(
  `<path d="M5 28L17 16" stroke="${DARK}" stroke-width="5"/><path d="M5 28L17 16" stroke="#c9a878" stroke-width="2.6"/>` +
    `<rect x="15" y="3" width="13" height="8" rx="2" transform="rotate(45 21.5 7)" fill="#9a7b58" stroke="${DARK}" stroke-width="1.8"/>`,
  4, 28, 'pointer',
);

// ---------------------------------------------------------------- step 10b: warriors and their orders
/** A round shield with a spear behind it: the Shieldbearer. */
export const ICON_SHIELD = svg(`<path d="M18.5 3.5L6 20.5"/><path d="M17 3l3-.5-.5 3"/><circle cx="11" cy="13" r="5.6" fill="${INK}" fill-opacity=".22"/><circle cx="11" cy="13" r="1.4"/>`);
/** An open palm with a flame over it: the Emberthrower. */
export const ICON_EMBER = svg(`<path d="M5 15.5c2 3.6 5 5 7 5s5-1.4 7-5"/><path d="M12 13.5c-3 0-4.2-2.6-3.2-5 .6 1 1.4 1.4 2 1.2-.6-2.6.6-5 2.8-6.2-.4 2 1 3.2 2 4.6 1.2 1.8.6 5.4-3.6 5.4z" fill="${INK}" fill-opacity=".3"/>`);
/** A drum and a rattle: the Truthsinger. */
export const ICON_SINGER = svg(`<ellipse cx="10" cy="9.5" rx="6" ry="2.4"/><path d="M4 9.5v6c0 1.4 2.7 2.4 6 2.4s6-1 6-2.4v-6"/><path d="M8 12.5l2 4 2-4"/><circle cx="18.6" cy="5" r="2" fill="${INK}" fill-opacity=".3"/><path d="M17.4 6.6l-2 3.2"/>`);
/** A hooded head, eyes in shadow: the Shade. */
export const ICON_SHADE = svg(`<path d="M5 20.5c0-7 2.6-12 7-16.5 4.4 4.5 7 9.5 7 16.5"/><path d="M8.5 13.5c1-2.6 2.2-4 3.5-4s2.5 1.4 3.5 4c-1 1.2-2.2 1.8-3.5 1.8s-2.5-.6-3.5-1.8z" fill="${INK}" fill-opacity=".3"/>`);
/** Crossed spears: warriors in all. */
export const ICON_WARRIOR = svg(`<path d="M4 20L20 4M20 20L4 4"/><path d="M17.5 3.5L20.5 3.5 20.5 6.5M6.5 3.5L3.5 3.5 3.5 6.5"/>`);
/** A spear point striking: Attack. */
export const ICON_ATTACK = svg(`<path d="M4 20l9-9"/><path d="M13 11l2.2-6.5L20 4l-.5 4.8L13 11z" fill="${INK}" fill-opacity=".25"/><path d="M6 14.5l3.5 3.5"/>`);
/** Footprints into a spear point: Attack-move. */
export const ICON_AMOVE = svg(`<path d="M3.5 7l2 2M7 10.5l2 2"/><path d="M11 14.5l3-3"/><path d="M14 11.5l2-5.5 4.5-1.5-1.5 4.5z" fill="${INK}" fill-opacity=".25"/>`);
/** A ring with a shield in it: Guard. */
export const ICON_GUARD = svg(`<ellipse cx="12" cy="18" rx="8.5" ry="3"/><path d="M12 3.5l5 2v4.5c0 3.2-2.2 5.2-5 6.2-2.8-1-5-3-5-6.2V5.5z" fill="${INK}" fill-opacity=".2"/>`);
/** Feet planted on a line: Stand ground. */
export const ICON_HOLD = svg(`<path d="M3.5 19.5h17"/><path d="M8 19.5v-6.5M16 19.5v-6.5M8 13l4-6 4 6"/><circle cx="12" cy="5" r="1.8"/>`);
/** A face and a mask beside it: Disguise. */
export const ICON_DISGUISE = svg(`<path d="M4 7c3-1.6 6-1.6 9 0 0 5-2 9-4.5 9S4 12 4 7z"/><path d="M6.5 9.5h1.5M9.5 9.5H11"/><path d="M14 9c2.2-.8 4.2-.6 6 .4 0 4.4-1.6 7.6-4 8.1"/>`);
/** Step 154: an open eye: Lookout. */
export const ICON_EYE = svg(`<path d="M2.5 12c5-7.5 14-7.5 19 0-5 7.5-14 7.5-19 0z"/><circle cx="12" cy="12" r="3"/>`);
/** Step 246: an eye over a trail that winds away: Auto-Scout. */
export const ICON_SCOUT = svg(`<path d="M4 8c4.5-5.5 11.5-5.5 16 0-4.5 5.5-11.5 5.5-16 0z"/><circle cx="12" cy="8" r="2.2"/><path d="M5 20.5c3.5 0 3-3.5 6.5-3.5s3 3.5 6.5 3.5" stroke-dasharray="2.4 2.2"/><path d="M17.5 17.8l2.6 2.7-2.6 1.8"/>`);
/** Step 154: a target in a ring: Mark. */
export const ICON_MARK = svg(`<circle cx="12" cy="12" r="6.5"/><circle cx="12" cy="12" r="1.6"/><path d="M12 2.5v5M12 16.5v5M2.5 12h5M16.5 12h5"/>`);
/** A crouched figure: Sneak. */
export const ICON_SNEAK = svg(`<circle cx="15" cy="6" r="2.2"/><path d="M13.5 8.3L9 12.5l4.5 1.5-1.5 6.5M9 12.5l-3.5 5M15 10l3 3"/>`);
/** A figure stepping through a door: Train. */
export const ICON_TRAIN = svg(`<path d="M4 20.5V8.5c0-3 3.6-5 8-5s8 2 8 5v12"/><circle cx="12" cy="9.5" r="1.8"/><path d="M12 11.5v4.5M9.5 13.5l2.5-1 2.5 1M10 20.5l2-4.5 2 4.5"/>`);
/** A banner pole: Rally point. */
export const ICON_RALLY = svg(`<path d="M7 21V3.5"/><path d="M7 4h11l-3 3.5 3 3.5H7" fill="${INK}" fill-opacity=".25"/><ellipse cx="7" cy="21" rx="3.5" ry="1"/>`);
/** 13a-fix: over your finished lodge with Kin selected: the lodge's arch with a figure going in (right-click trains). */
export const CURSOR_TRAIN = cursor(
  `<path d="M5 28V14c0-5 5-8.5 11-8.5s11 3.5 11 8.5v14" stroke="${DARK}" stroke-width="4.5"/><path d="M5 28V14c0-5 5-8.5 11-8.5s11 3.5 11 8.5v14" stroke="${INK}" stroke-width="2.2"/>` +
    `<circle cx="16" cy="14" r="2.4" fill="#f0c070" stroke="${DARK}" stroke-width="1.4"/><path d="M16 17v5M13 28l3-6 3 6" stroke="${DARK}" stroke-width="3.6"/><path d="M16 17v5M13 28l3-6 3 6" stroke="#f0c070" stroke-width="1.8"/>`,
  16, 16, 'pointer',
);
/** Step 212: over a canoe or balloon the selected people can climb into: an arrow down into a hull. */
export const CURSOR_BOARD = cursor(
  `<path d="M4 19c3 6 7 8 12 8s9-2 12-8" stroke="${DARK}" stroke-width="4.8"/><path d="M4 19c3 6 7 8 12 8s9-2 12-8z" fill="#f0c070" fill-opacity=".35" stroke="${INK}" stroke-width="2.2"/>` +
    `<path d="M16 4v14M11 13l5 5.5 5-5.5" stroke="${DARK}" stroke-width="4.8"/><path d="M16 4v14M11 13l5 5.5 5-5.5" stroke="#f0c070" stroke-width="2.4"/>`,
  16, 19, 'pointer',
);
/** A spear point cursor (attack a dummy / attack-move). */
export const CURSOR_ATTACK = cursor(
  `<path d="M6 26l11-11" stroke="${DARK}" stroke-width="4.5"/><path d="M17 15l3-9 7-1-1 7z" fill="${DARK}" stroke="${DARK}" stroke-width="2.5"/>` +
    `<path d="M6 26l11-11" stroke="${INK}" stroke-width="2"/><path d="M17 15l3-9 7-1-1 7z" fill="#c8643a" stroke="${INK}" stroke-width="1.2"/>`,
  27, 5, 'crosshair',
);

/** Step 12a: mana, a spirit flame (its tongue curling up from a bowl of light). */
export const ICON_MANA = svg(`<path d="M12 3.5c2.8 3.2 5 5.8 5 9a5 5 0 0 1-10 0c0-2 1-3.4 2.2-4.6.2 1.6.9 2.6 2 3.1-.6-2.6-.2-5 .8-7.5z"/><path d="M10.6 15.2a1.6 1.6 0 0 0 2.8 0" stroke-width="1.3"/>`);
/** Step 12a: Pray, a kneeling figure, hands raised. */
export const ICON_PRAY = svg(`<circle cx="12" cy="5" r="1.9"/><path d="M12 7.4v6.1l-3.6 2.3 4.3 3.7M12 13.5h4.2"/><path d="M12 9.4l-3.2-3.1M12 9.4l3.2-3.1"/>`);
/** Step 280: a Spirit Spring (a pool, its light rising). */
export const ICON_SPRING = svg(`<ellipse cx="12" cy="17" rx="8.5" ry="3.4"/><path d="M8.2 17c1.2-.9 2.5-.9 3.8 0s2.6.9 3.8 0" stroke-width="1.3"/><path d="M12 3c1.6 2.1 2.8 3.7 2.8 5.5a2.8 2.8 0 0 1-5.6 0C9.2 6.7 10.4 5.1 12 3z"/><path d="M6.5 8.5v2.6M17.5 8.5v2.6" stroke-width="1.3"/>`);
/** Step 11a: Set fire (a flame over a roof). */
export const ICON_FIRE = svg(`<path d="M3.5 20.5L12 13l8.5 7.5"/><path d="M12 11.5c-2.6 0-3.6-2.2-2.8-4.2.5.8 1.2 1.2 1.7 1-.5-2.2.5-4.2 2.4-5.3-.3 1.7.9 2.7 1.7 3.9 1 1.6.5 4.6-3 4.6z" fill="${INK}" fill-opacity=".3"/>`);
/** Step 16a: the Dock (a canoe on the water), the Balloon Hut (a balloon), and Land / get out (an arrow down to the ground). */
export const ICON_CANOE = svg(`<path d="M2.5 12.5c3 3.2 6 4.5 9.5 4.5s6.5-1.3 9.5-4.5"/><path d="M5 13.8h14"/><path d="M3 19c2 1 4 1 6 0s4-1 6 0 4 1 6 0"/><path d="M15 6l-4 9"/>`);
/** Step 144: food (a basket heaped with fruit), and the Storehouse (a barn with logs and a basket before it). */
/** Step 232: over a home, small and plain: no fire, no food (the line through them is part of the drawing). */
const MISSING = '<path d="M4.5 20.5L20.5 4.5" style="stroke:#1a0d05;stroke-width:4.6;stroke-opacity:.75"/><path d="M3.5 21.5L21 4" style="stroke:#ff9d62;stroke-width:1.9"/>';
export const ICON_NO_FIRE = svg(`<path d="M12.5 2.5c.6 4 5.5 6.200 5.500 11.500a6 6 0 0 1-12 0c0-2.600 1.400-4.200 2.600-5.600.4 1.500 1 2.300 2 2.600-.4-3 .2-6.200 1.900-8.500z" fill="${INK}" fill-opacity=".45" style="stroke-width:1.6"/>${MISSING}`);
export const ICON_NO_FOOD = svg(`<path d="M3.500 11h17l-2 8a2 2 0 0 1-2 1.500H7.500a2 2 0 0 1-2-1.500z" fill="${INK}" fill-opacity=".45" style="stroke-width:1.6"/><path d="M6.500 11a5.500 6.500 0 0 1 11 0" style="stroke-width:1.6"/>${MISSING}`);
export const ICON_FOOD = svg(`<path d="M4 11.5h16l-1.8 7a2 2 0 0 1-2 1.5H7.8a2 2 0 0 1-2-1.5z"/><path d="M5 15.5h14" stroke-width="1.2"/><circle cx="8.6" cy="8.8" r="2.3" fill="${INK}" fill-opacity=".3"/><circle cx="15.4" cy="8.8" r="2.3" fill="${INK}" fill-opacity=".3"/><circle cx="12" cy="6" r="2.3" fill="${INK}" fill-opacity=".3"/>`);
export const ICON_STORE = svg(`<path d="M2.5 11.5L12 4l9.5 7.5"/><path d="M5 10.5v9.5h14v-9.5"/><path d="M8.5 20v-4h7v4"/><circle cx="10.2" cy="14.2" r="1.3"/><circle cx="13.8" cy="14.2" r="1.3"/>`);
/** Step 182: an antlered head (a herd), a basket and a log (goods on the ground), a fallen star cracking (the Sky Stone). */
export const ICON_HERD = svg(`<path d="M9 11.5c0 5 1.2 9 3 9s3-4 3-9c-1.6-1.4-4.4-1.4-6 0z" fill="${INK}" fill-opacity=".3"/><path d="M9.6 11C6.5 10.4 4.8 8 4.6 4M6.2 8.6L3 8M14.4 11c3.1-.6 4.8-3 5-7M17.8 8.6L21 8"/>`);
/** Step 251: an Outpost: a lookout with a path that leads away from it. */
export const ICON_TRADE = svg(`<path d="M4 13l1.6-7M12 13l-1.6-7M5 9.8h6"/><path d="M2.8 6.4h10.4L8 2.6z"/><path d="M8 15.5c0 3.4 4.6 1 6.6 2.6s-.6 3.4 3.9 3.2" stroke-dasharray="2.4 1.8"/><path d="M18.4 12.5l3.1 3.2-3.1 3.2"/>`);
export const ICON_GOODS = svg(`<path d="M3 11.5h10l-1.2 6.6a1.6 1.6 0 0 1-1.6 1.4H5.8a1.6 1.6 0 0 1-1.6-1.4z"/><path d="M4.4 11.5a3.6 3.6 0 0 1 7.2 0" stroke-width="1.4"/><circle cx="18" cy="16.4" r="3.2"/><circle cx="18" cy="16.4" r="1"/>`);
/** Step 209: a skin shelter and a fire: a camp of Wanderers. */
export const ICON_CAMP = svg(`<path d="M8.5 5L2.8 18.5h11.4z" fill="${INK}" fill-opacity=".25"/><path d="M7.2 3.2l1.3 1.8 1.3-1.8M8.5 12v6.5"/><path d="M18.4 11.2c1.9 2 2.9 3.5 2.9 5a2.9 2.9 0 0 1-5.8 0c0-1 .6-1.8 1.3-2.5.3.7.7 1 1.1 1.1.4-1.2.6-2.3.5-3.6z" fill="${INK}" fill-opacity=".45"/>`);
export const ICON_SKY = svg(`<path d="M12 3c3.6 2.8 5.6 6.6 5.6 10.4 0 4.2-2.4 7.1-5.6 7.1s-5.6-2.9-5.6-7.1C6.4 9.6 8.4 5.8 12 3z" fill="${INK}" fill-opacity=".2"/><path d="M12 6.5l-1.8 4 3.4 2.4-2.2 4.2"/>`);
export const ICON_BALLOON = svg(`<path d="M12 2.8c3.9 0 6.5 2.9 6.5 6.4 0 3.2-2.7 5.4-4.3 7.3h-4.4C8.2 14.6 5.5 12.4 5.5 9.2c0-3.5 2.6-6.4 6.5-6.4z"/><path d="M9.8 16.5l.6 2.2M14.2 16.5l-.6 2.2"/><rect x="9.5" y="18.7" width="5" height="2.6" rx=".6"/>`);
export const ICON_LAND = svg(`<path d="M12 3.5v11"/><path d="M7.5 10.5L12 15l4.5-4.5"/><path d="M3.5 19.5h17"/>`);
/** Step 102: patrol: two posts and the beat between them. */
export const ICON_PATROL = svg(`<circle cx="5" cy="16.5" r="2.2"/><circle cx="19" cy="16.5" r="2.2"/><path d="M6.5 12c2.5-4.5 8.5-4.5 11 0M15.2 11.4l2.6.8.7-2.7"/><path d="M9.5 16.5h5" stroke-dasharray="1.6 1.6"/>`);

/** Step 217: a spell's glyph (its 40 x 40 path) as an icon. */
export const glyphIcon = (d: string): string => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40" width="24" height="24" fill="none" stroke="${INK}" stroke-linecap="round" stroke-linejoin="round"><path stroke-width="2.9" d="${d}"/></svg>`;
/** Step 194: an icon at a size, in the colour of the words round it. */
export function ic(icon: string, px = 24): string {
  return icon.replace(/<svg /, '<svg class="ic" aria-hidden="true" ').replace(/width="\d+" height="\d+"/, `width="${px}" height="${px}"`).replace(/ stroke="#[0-9a-f]+"| stroke-width="1\.7"/g, '');
}
