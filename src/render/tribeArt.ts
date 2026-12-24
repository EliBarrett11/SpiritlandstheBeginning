/**
 * Tribe identities proof: the Bison's and Lion's painted cloths and marks in public/textures/kit-decals-tribes.png (the
 * building kit's decal atlas with a part below it for each tribe), written by tools/tribeArt.mjs. id: the KIND.art piece (after hutKit's
 * DECAL ids). rect: x, y, w, h in px from the top left. No three.js here (the tool reads it too).
 */
export const TRIBE_ATLAS = [2048, 3072] as const;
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
export const LION_ART = {
  door: { id: 18, rect: [0, 2052, 480, 960] },
  banner: { id: 19, rect: [500, 2052, 376, 1000] },
  skirt: { id: 20, rect: [900, 2052, 512, 512] },
  /** The longhouse's roof cloth: the same zigzag with a paw over each point. */
  ridge: { id: 21, rect: [900, 2580, 512, 470] },
  wall: { id: 22, rect: [1430, 2820, 600, 230] },
  /** Three claw gouges in the door stones. */
  post: { id: 23, rect: [1430, 2052, 256, 512] },
  // Eight locks of lion's mane (art/raw/u16/u16_locks.png): the medium ones, then the short ones.
  lock0: { id: 24, rect: [1700, 2052, 164, 232] },
  lock1: { id: 25, rect: [1874, 2052, 164, 232] },
  lock2: { id: 26, rect: [1700, 2294, 164, 232] },
  lock3: { id: 27, rect: [1874, 2294, 164, 232] },
  lock4: { id: 28, rect: [1700, 2536, 164, 128] },
  lock5: { id: 29, rect: [1874, 2536, 164, 128] },
  lock6: { id: 30, rect: [1700, 2674, 164, 128] },
  lock7: { id: 31, rect: [1874, 2674, 164, 128] },
} as const;
