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
