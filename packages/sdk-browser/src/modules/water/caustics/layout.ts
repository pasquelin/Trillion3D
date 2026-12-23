import { WATER_LEVELS_FORMAT } from '../ripples/layout.ts'

/**
 * THE CAUSTIC MAP: what the waves make of the sun's light under the water. An array texture of two square windows of the
 * rest surface round the camera, the near one and one `CAUSTIC_FAR_SCALE` times wider, each holding in its four channels
 * the pattern at four depths (`CAUSTIC_SLICES`). A texel holds the share of the sun's light its floor receives: 1 under
 * a flat surface, and 1 on average under any.
 *
 * A window is laid in the coordinates of the rest surface, a floor point carried back along the mean refracted ray
 * (`shear`): from one depth to the next the pattern then moves by the waves' slope alone, so two depths blend into one
 * image, not two.
 */
export const CAUSTIC_MAP_FORMAT = WATER_LEVELS_FORMAT
/** Texels a side of a window, and the levels it is read at. */
export const CAUSTIC_MAP_SIDE = 512
export const CAUSTIC_MAP_LEVELS = 4
export const CAUSTIC_WINDOWS = 2
/** The depths a window may hold, as shares of the deepest: an image draws those the floor it shows lies between. */
export const CAUSTIC_SLICES = [0.125, 0.25, 0.5, 1] as const
/** The samples of a texel the map is drawn with: a fold thinner than a texel is a line, not a row of dots. */
export const CAUSTIC_SAMPLES = 4
/** The map's texture, and the one its samples are drawn in, a window at a time: what they are made and counted by. */
export const CAUSTIC_MAP_TEXTURE = {
  size: [CAUSTIC_MAP_SIDE, CAUSTIC_MAP_SIDE, CAUSTIC_WINDOWS],
  format: CAUSTIC_MAP_FORMAT,
  mipLevelCount: CAUSTIC_MAP_LEVELS,
}
export const CAUSTIC_SAMPLES_TEXTURE = {
  size: [CAUSTIC_MAP_SIDE, CAUSTIC_MAP_SIDE],
  format: CAUSTIC_MAP_FORMAT,
  sampleCount: CAUSTIC_SAMPLES,
}
/** Quads a side of the drawn surface, and its width over the window's: the light that comes in from beside it. The fine ripples
 *  ask for as many: of the contrast their traced rays give two metres down, 0.84, the map holds 0.55, and 0.21 by half of them. */
export const CAUSTIC_QUADS = 256
export const CAUSTIC_DOMAIN = 1.15
export const CAUSTIC_FAR_SCALE = 3
/** A wave is drawn by the quads it spans: whole from the second of these counts, not at all under the first, where the
 *  grid would turn it into facets. */
export const CAUSTIC_WAVE_QUADS = [2.5, 4] as const
/** Metres across the near window seen from up close: it widens as the camera leaves the water. */
export const CAUSTIC_NEAR_WIDTH = 12
/** Water's index of refraction. */
export const WATER_INDEX = 1.333

/** The bindings of the draw of the map, the last two in the draw that adds the ripples alone, and of what the image shows of it. */
export const CAUSTIC_DRAW_BINDINGS = { map: 0, waves: 1, reach: 2, images: 3, sampler: 4 } as const
export const CAUSTIC_REACH_BINDINGS = { map: 0, view: 1, depth: 2, reach: 3 } as const

/** The floats of the map's uniform (`CausticMap` in WGSL), and where each part starts. */
export const CAUSTIC_MAP_AT = {
  slices: 0,
  windows: 4,
  sun: 12,
  shear: 16,
  waves: 18,
  slide: 20,
  perMetre: 24,
  strength: 25,
} as const
export const CAUSTIC_MAP_FLOATS = 28
/** The same of the view's (`CausticView`). */
export const CAUSTIC_VIEW_AT = {
  toScene: 0,
  foot: 16,
  eye: 20,
  pixel: 22,
  level: 24,
  fade: 25,
  size: 26,
  rect: 28,
  camera: 32,
  feet: 36,
} as const
/** The basins of one level a view's pattern is laid in, a dry ground between them. */
export const CAUSTIC_FEET = 4
export const CAUSTIC_VIEW_FLOATS = 36 + 4 * CAUSTIC_FEET

/** What an image draws of the map (`reach`), in words: from the first a window's indirect draw, then the slices its instances take,
 *  then the slices drawn, a bit each, then the images each slice is still drawn for, then the count of the images read. */
export const CAUSTIC_REACH_AT = { slices: 8, used: 16, kept: 18, turn: 26 } as const
export const CAUSTIC_REACH_WORDS = 27
/** The words of a draw's arguments, and the vertices of a row of the grid, a strip. */
export const CAUSTIC_DRAW_WORDS = 4
export const CAUSTIC_ROW_VERTICES = 2 * (CAUSTIC_QUADS + 1)
/** The first vertex of the far window's draw: it tells the vertex stage the window, which an indirect draw's first
 *  instance may not. */
export const CAUSTIC_WINDOW_VERTEX = 65536
/** Pixels a side of the squares one pixel is read in to find the depths an image shows, another at each image: every one once in
 *  `CAUSTIC_REACH_STEP`² images. */
export const CAUSTIC_REACH_STEP = 8
/** The images a slice is drawn for once seen: two rounds of a square, so that what one pixel shows stays lit. */
export const CAUSTIC_REACH_KEPT = 2 * CAUSTIC_REACH_STEP ** 2
