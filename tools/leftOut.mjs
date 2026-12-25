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
  // Detail levels and bump maps that are not drawn.
  /^people\/Hair_\w+_LOD0\./, /^people\/(Hair_S_LowPonytail_Group0_LOD3|Beard_S_Full_Group0_LOD2)\./,
  /^textures\/(plants|unitcards)-normal\.bc5$/,
];

/** Is this file (its path on the site) left out of the published site? */
export const leftOut = (path) => LEFT_OUT.some((r) => r.test(path));
