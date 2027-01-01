import type { ThinWaterOptions } from '../../../../sdk-core/src/contracts/thinWaterOptions.ts'

/** One reading of the bed through the water (`waterRefraction.fixture.ts`): the camera, the water, the bed and what stands before it. */
export interface Shot {
  depth: number
  /** How far down the camera looks, in degrees. */
  pitch: number
  ior?: number
  /** How far the normal leans, in degrees, and to where about the vertical: 0 to the image's right, 90 toward the eye. */
  lean?: number
  turn?: number
  display?: readonly [number, number]
  scale?: number
  factor?: number
  flat?: boolean
  /** The place of the pixel in the image. */
  at?: readonly number[]
  /** A nearer object over the whole copy but the pixel itself. */
  hidden?: boolean
  /** The bed stands only from this column of the copy on: nothing lies behind the water before it. */
  bedFrom?: number
  /** An object before the water hides the copy from this column on. */
  hiddenFrom?: number
  /** Another one hides it before this column. */
  hiddenBefore?: number
  /** What the water absorbs, the same of each colour; none by default. */
  absorbs?: number
  /** A pole standing through the water, facing the camera: its place on the bed (x, z), how much farther right each metre up takes it,
   *  its half width and how high above the water it ends, metres, and half its depth away from the camera: a flat one unless said. */
  pole?: { x: number; z: number; lean: number; half: number; top: number; deep?: number }
  /** How high the camera stands over the water, metres. */
  eye?: number
  /** The share of the light the surface reflects, and the water's reflection technique (`WATER_REFLECTION_CODE`). */
  fresnel?: number
  /** The image holds a refraction mask, all of it refracted. */
  masked?: boolean
  /** How high the bumps of the bed rise, metres: a level bed unless said. */
  rough?: number
  /** The depth pyramid the image holds: the opaque scene's unless said, none, or one that holds the water too. */
  pyramid?: 'none' | 'water'
  /** The water reads the scene where it was lit, its depth as it is, with no copy of it. */
  tiled?: boolean
  /** The water's settings, their defaults unless said. */
  settings?: ThinWaterOptions
  reflection?: number
  /** The view of the lit image shown (`LIT_VIEW`), the image itself unless said. */
  view?: number
  /** How far right and down the image is shifted, in its pixels. */
  jitter?: readonly number[]
  /** How much the normal turns a metre, where the temporal pass takes the sample where the bed was read. */
  nearest?: number
  /** Whether the shading is the one that tells of the bed (`WATER_STEADY_BED`), unless said. */
  steady?: boolean
}
