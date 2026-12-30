/**
 * Step 147: art in public/ that no part of the game asks for any more (older outfits, unused detail levels and bump maps).
 * It stays in the repositories and on the dev server; vite.config.ts leaves it out of the published site, which GitHub
 * Pages limits to 1 GB. A build stops if one of these is on the match's list (src/render/matchFiles.json); use an old
 * piece again: take it off here.
 */
export const LEFT_OUT = [
  // Older outfits: the first Shieldbearers, Emberthrower (u4), Spiritcaller (u7) and Wanderers (u8).
  /^people\/(man|woman)_(shield|shield2|wander|wander_lo|spirit_lo)\.json$/, /^people\/man_spirit\.json$/,
  /^people\/(man|woman)_\w+_wander\./, /^people\/u(4|7|7b|8)_/, /^people\/u7s_(band|cryst)\./,
  // Pieces of later art that were not used.
  /^people\/u10_(band|fBar|fGreen|fGrey|fSmall\d|horn_\w+?)(_n)?\./, /^people\/u10L_(band|f[12467]|mask|side)(_n)?\./,
  /^people\/u10O_(band|tufts)(_n)?\./, /^people\/u10S_(band|snake_[fs])(_n)?\./,
  /^people\/u3_feathers(_n)?\./, /^people\/u5_(drum|rattle)_n\./, /^people\/u_(wraps_[cn]|shield_face)\./,
  /^people\/(man|woman)_(lash|teeth)\./, /^people\/today\.jpg$/,
  // The shared warriors' clothes and building cloths from before every tribe had its own: only ?proof=0 (dev server) asks
  // for them. (u3_legwrap, u5_drum, u5_rattle and the bodies are still worn.)
  /^people\/(man|woman)_(ember|shade|shield3|truth)(_lo)?\.json$/, /^people\/(man|woman)_(body|head)_c_ember\.jpg$/,
  /^people\/u3_(harness|necklace|pouch|sash|skirt)(_n)?\./, /^people\/u5_(boot|cuff|feathers|poncho|robe|sleeve|yoke)(_n)?\./, /^people\/u(6|9)_/,
  /^textures\/kit-decals\.png$/,
  // Step 249: single feathers nobody wears (the staffs carry u10S_f0, f1, f4 and u10O_f2, f5, f8), a list only the tools read.
  /^people\/u10S_f[3567](_n)?\./, /^people\/u10O_f[1367](_n)?\./, /^textures\/kit-decals\.json$/,
  // Detail levels and bump maps that are not drawn.
  /^people\/Hair_\w+_LOD0\./, /^people\/(Hair_S_LowPonytail_Group0_LOD3|Beard_S_Full_Group0_LOD2)\./,
  /^textures\/(plants|unitcards)-normal\.bc5$/,
];

/** Is this file (its path on the site) left out of the published site? */
export const leftOut = (path) => LEFT_OUT.some((r) => r.test(path));
