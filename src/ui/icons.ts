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
/** A standing figure. */
export const ICON_KIN = svg(`<circle cx="12" cy="5.5" r="2.6"/><path d="M12 8.5v7M7.5 11.5l4.5-2 4.5 2M9 21l3-5.5 3 5.5"/>`);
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
