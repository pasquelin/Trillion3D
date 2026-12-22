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
export const CAUSTIC_MAP_FORMAT: GPUTextureFormat = 'rgba16float'
/** Texels a side of a window, and the levels it is read at. */
export const CAUSTIC_MAP_SIDE = 512
export const CAUSTIC_MAP_LEVELS = 4
export const CAUSTIC_WINDOWS = 2
/** The depths a window holds, as shares of the deepest. */
export const CAUSTIC_SLICES = [0.12, 0.3, 0.6, 1] as const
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
/** Quads a side of the drawn surface, and its width over the window's: the light that comes in from beside it. */
export const CAUSTIC_QUADS = 160
export const CAUSTIC_DOMAIN = 1.25
export const CAUSTIC_FAR_SCALE = 4
/** Metres across the near window seen from up close: it doubles as the camera leaves the water. */
export const CAUSTIC_NEAR_WIDTH = 12
/** Water's index of refraction. */
export const WATER_INDEX = 1.333

/** The bindings of the draw of the map, of its levels and of the lay into the sun's mask. */
export const CAUSTIC_DRAW_BINDINGS = { map: 0, waves: 1 } as const
export const CAUSTIC_LEVEL_BINDINGS = { finer: 0, coarser: 1 } as const
export const CAUSTIC_LAY_BINDINGS = {
  map: 0,
  view: 1,
  depth: 2,
  caustics: 3,
  linear: 4,
  sunMask: 5,
} as const

/** The floats of the map's uniform (`CausticMap` in WGSL), and where each part starts. */
export const CAUSTIC_MAP_AT = { slices: 0, windows: 4, sun: 12, shear: 16, waves: 18 } as const
export const CAUSTIC_MAP_FLOATS = 20
/** The same of the lay's (`CausticView`). */
export const CAUSTIC_VIEW_AT = {
  toScene: 0,
  foot: 16,
  eye: 20,
  pixel: 22,
  level: 24,
  fade: 25,
  size: 26,
  rect: 28,
  layer: 32,
} as const
export const CAUSTIC_VIEW_FLOATS = 36
