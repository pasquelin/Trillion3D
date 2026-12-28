// A water body, its waves, a camera and a sun as the caustics' plan reads them, for the caustics' tests.
import { WaterSurface } from '../../../../../sdk-core/src/fluids/waterSurface.ts'
import type { WaterItem } from '../waterWaves.ts'
import type { CausticPlan } from './causticPlan.ts'
import { noFeet, type CausticView } from './causticBasins.ts'
import { CAUSTIC_MAP_FLOATS, CAUSTIC_VIEW_FLOATS } from './layout.ts'

/** Waves about the level `level`, `amplitude` metres high at most; two, whose lengths divide 12 m. */
export const wavesAt = (level: number, amplitude = 0.05) =>
  new WaterSurface({
    level,
    waves: [
      { direction: [1, 0], wavelength: 3, amplitude, steepness: 0.3 },
      { direction: [0, 1], wavelength: 2, amplitude: amplitude / 2, steepness: 0.2 },
    ],
  })

/** A drawn sheet of water over `bounds`, carried by `waves`. */
export const sheet = (
  bounds: readonly number[],
  waves: WaterSurface | null,
  depth?: number,
): WaterItem =>
  ({
    bounds,
    drawSource: { node: { waves, waterBody: depth === undefined ? null : { depth } } },
  }) as unknown as WaterItem

/** An empty plan to fill. */
export const emptyPlan = (): CausticPlan => ({
  map: new Float32Array(CAUSTIC_MAP_FLOATS),
  view: new Float32Array(CAUSTIC_VIEW_FLOATS),
  waves: new Float32Array(0),
  origin: new Float64Array(2),
  feet: noFeet(),
})

/** The projection of a square 90° view, depth reversed with no far plane. */
const PROJECTION = Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, -1, 0, 0, 0.1, 0)

/** A view of `items` from `eye`, straight down (−y ahead, −z up the image), under a slanting sun. */
export const lookDown = (
  items: readonly WaterItem[],
  eye: readonly [number, number, number] = [0, 4, 0],
  given: Partial<CausticView> = {},
): CausticView => ({
  items,
  cam: {
    eye: Float64Array.from(eye),
    view: Float64Array.of(1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, -eye[0], eye[2], -eye[1], 1),
    viewRelative: Float64Array.of(1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1),
    perspective: true,
  } as unknown as CausticView['cam'],
  projection: PROJECTION,
  sun: [0.48, -0.8, 0.36],
  width: 640,
  height: 640,
  fadeDepth: 12,
  ...given,
})
