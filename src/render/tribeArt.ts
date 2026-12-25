/**
 * Tribe identities proof: the tribes' painted cloths and marks in public/textures/kit-decals-tribes.png (the
 * building kit's decal atlas with a part below it for each tribe), written by tools/tribeArt.mjs. id: the KIND.art piece (after hutKit's
 * DECAL ids). rect: x, y, w, h in px from the top left. No three.js here (the tool reads it too).
 */
export const TRIBE_ATLAS = [2048, 5120] as const;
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
export const SERPENT_ART = {
  door: { id: 32, rect: [0, 3076, 480, 960] },
  banner: { id: 33, rect: [500, 3076, 376, 1000] },
  /** A length of the cloth that winds round the domes (it repeats). */
  skirt: { id: 34, rect: [900, 3076, 512, 512] },
  /** The longhouse's roof cloth. */
  ridge: { id: 35, rect: [900, 3600, 512, 470] },
  wall: { id: 36, rect: [1430, 3844, 600, 230] },
  /** A length of the carved snakes' scaled bodies: round it and along it (it repeats both ways). */
  post: { id: 37, rect: [1430, 3076, 256, 512] },
  // Eight thatch bundles cut like a snake's scales: the long ones, then the short ones.
  lock0: { id: 38, rect: [1700, 3076, 164, 232] },
  lock1: { id: 39, rect: [1874, 3076, 164, 232] },
  lock2: { id: 40, rect: [1700, 3318, 164, 232] },
  lock3: { id: 41, rect: [1874, 3318, 164, 232] },
  lock4: { id: 42, rect: [1700, 3560, 164, 128] },
  lock5: { id: 43, rect: [1874, 3560, 164, 128] },
  lock6: { id: 44, rect: [1700, 3698, 164, 128] },
  lock7: { id: 45, rect: [1874, 3698, 164, 128] },
} as const;
export const OWL_ART = {
  door: { id: 46, rect: [0, 4100, 480, 960] },
  banner: { id: 47, rect: [500, 4100, 376, 1000] },
  skirt: { id: 48, rect: [900, 4100, 512, 512] },
  /** The longhouse's roof cloth. */
  ridge: { id: 49, rect: [900, 4624, 512, 470] },
  /** A strip of cloth with eyes on it (the Huts' log walls go without). */
  wall: { id: 50, rect: [1430, 4870, 600, 230] },
  post: { id: 51, rect: [1430, 4100, 128, 512] },
  /** The round eye of painted hide that hangs beside the door. */
  eye: { id: 52, rect: [1430, 4622, 240, 240] },
  /** One long barred feather, its tip up (art/raw/u29/u29_pieces.png). */
  feather: { id: 53, rect: [1568, 4100, 120, 512] },
  // Eight bunches of owl feathers (art/raw/u26/u26_locks.png): four dark ones, then the same four bleached.
  lock0: { id: 54, rect: [1700, 4100, 164, 182] },
  lock1: { id: 55, rect: [1874, 4100, 164, 182] },
  lock2: { id: 56, rect: [1700, 4290, 164, 182] },
  lock3: { id: 57, rect: [1874, 4290, 164, 182] },
  lock4: { id: 58, rect: [1700, 4480, 164, 182] },
  lock5: { id: 59, rect: [1874, 4480, 164, 182] },
  lock6: { id: 60, rect: [1700, 4670, 164, 182] },
  lock7: { id: 61, rect: [1874, 4670, 164, 182] },
} as const;
/** Every tribe's pieces, in the tribes' order (the ids run on). */
export const TRIBE_ARTS = [BISON_ART, LION_ART, SERPENT_ART, OWL_ART] as const;
