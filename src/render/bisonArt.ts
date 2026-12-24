/**
 * Tribe identities proof: the Bison tribe's painted cloths and marks in public/textures/kit-decals-bison.png (the building
 * kit's decal atlas with a second half below it), written by tools/tribeArt.mjs. id: the KIND.art piece (after hutKit's
 * DECAL ids). rect: x, y, w, h in px from the top left. No three.js here (the tool reads it too).
 */
export const BISON_ATLAS = [2048, 2048] as const;
export const BISON_ART = {
  door: { id: 5, rect: [0, 1028, 480, 960] },
  banner: { id: 6, rect: [500, 1028, 376, 1000] },
  skirt: { id: 7, rect: [900, 1028, 512, 512] },
  wall: { id: 8, rect: [900, 1560, 640, 400] },
  post: { id: 9, rect: [1430, 1028, 256, 512] },
  // Eight locks of bison fur (art/raw/u11/u11_locks.png): the medium ones, then the short ones.
  lock0: { id: 10, rect: [1700, 1028, 164, 232] },
  lock1: { id: 11, rect: [1874, 1028, 164, 232] },
  lock2: { id: 12, rect: [1700, 1270, 164, 232] },
  lock3: { id: 13, rect: [1874, 1270, 164, 232] },
  lock4: { id: 14, rect: [1700, 1512, 164, 128] },
  lock5: { id: 15, rect: [1874, 1512, 164, 128] },
  lock6: { id: 16, rect: [1700, 1650, 164, 128] },
  lock7: { id: 17, rect: [1874, 1650, 164, 128] },
} as const;
