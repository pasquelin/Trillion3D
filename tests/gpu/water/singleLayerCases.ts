// What the single-layer water proof draws and predicts from: shared by its page, which builds the worlds, and the test,
// which works out each case's expected pixels from the same numbers.
import { linearToSrgb8 } from '../../../packages/math/src/color/color.ts'

type Rgb = readonly [number, number, number]

/** The opaque floor: an unlit colour (linear), at height 0. */
export const FLOOR = { color: [0.6, 0.5, 0.4] as Rgb, height: 0 }

/** The water: a plane at `height`, pure water — no base material over it (`opacity` 0), no scattering — absorbing
 *  `absorption` per centimetre, polished. */
export const WATER = { height: 2, absorption: [0.002, 0.001, 0.0005] as Rgb, roughness: 0.05 }

/** The pane over the water's centre: an unlit colour, half its light through. */
export const PANE = { color: [0.9, 0.2, 0.2] as Rgb, opacity: 0.5, height: 4, half: 0.5 }

/** The exclusion volume: a box over the water from `from` to `to` along x (its right side in the view), as deep as the
 *  floor, a metre above and below the surface. */
export const VOLUME = { from: 0.3, to: 30 }

/** The page's background, black. */
export const BACKGROUND = '#000000'

/** A case: whether the world holds the volume; the pane, with its fog worked out per pixel or per vertex, or none; and
 *  whether the trace layers fold the transparents in (`hizFoldTransparents`), which has the front pass drawn. */
export interface WaterCase {
  name: string
  volume: boolean
  pane: 'none' | 'pixel' | 'vertex'
  fold: boolean
}

/** (a) the water alone; (b) cut by the volume; (c) under a pane, the front pass drawn with the volume in the world;
 *  (d) beside a pane whose fog is laid per vertex (the programs' vertex stage then lays the fog). */
export const CASES: readonly WaterCase[] = [
  { name: 'alone', volume: false, pane: 'none', fold: false },
  { name: 'volume', volume: true, pane: 'none', fold: false },
  { name: 'pane', volume: true, pane: 'pixel', fold: true },
  { name: 'fogged', volume: false, pane: 'vertex', fold: false },
]

/**
 * The water seen straight down, as its volume works it out (`waterVolume`, `modules/water/waterVolumeWgsl.ts`): what lies
 * behind — the floor — through the water's depth along the view and through the fall from the floor up to the surface,
 * each `exp(-absorption · d)`, `d` the height in centimetres; nothing scattered, no base material, the reflection off
 * (`singleLayerWaterReflection: 'disabled'`). The sun's highlight of a surface this polished is under a millionth there.
 */
const water = FLOOR.color.map(
  (c, i) => c * Math.exp(-2 * WATER.absorption[i] * (WATER.height - FLOOR.height) * 100),
)

/** The pixels each part of a case shows, in 8-bit sRGB: the water, the floor where the volume cuts the water, the pane
 *  over the water (blended over it in linear light). */
export const EXPECTED = {
  water: water.map(linearToSrgb8),
  floor: FLOOR.color.map(linearToSrgb8),
  pane: PANE.color.map((c, i) => linearToSrgb8(PANE.opacity * c + (1 - PANE.opacity) * water[i])),
}

/** Display levels a pixel may round to on a channel. */
export const TOLERANCE = 3
