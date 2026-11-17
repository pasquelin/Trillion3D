import {
  PAGED_SHADOW_UNIT_PER_CM,
  PAGED_SHADOW_LEVEL0_TEXELS,
  PAGED_SHADOW_PAGE_TEXELS,
} from '../../../lighting/shadows/pagedShadow/constants.ts'
import {
  CascadeSphere,
  cascadeCount,
  cascadeSphereAt,
  createCascadeRange,
  type SunCascadeSettings,
  type ViewCascadeSettings,
} from '../../../lighting/shadows/classic/cascadeSplits.ts'
import { sunLevelIndexOf } from './denseLevels.ts'
import { tileSide } from '../../../lighting/shadows/classic/atlas/atlasPlan.ts'
import { DEFAULT_SHADOW_BIAS } from '../../../../../sdk-core/src/scene/light/fields.ts'
import { NO_USER_BIAS, cascadeDrawBias, type DrawBiasSettings } from './atlas/drawBias.ts'
import type { DenseCamera, DenseSun } from './denseEntries.ts'

/**
 * A SUN'S CLASSIC CASCADES AS THE DENSE ENTRIES READ THEM (`denseEntries.ts`, `putSunCascades`): each cascade's bounding sphere, the tile
 * that holds it in the clipmap level its texels fit, and its draw bias, held by sun and worked out again only once what they come of moves.
 */

/** The sphere, the range and the bias a cascade is worked out with (`cascadeSphereAt`, `cascadeDrawBias`). */
const sphere = new CascadeSphere()
const range = createCascadeRange()
const drawn = { constant: 0, slope: 0, maxSlope: 0 }

/**
 * A sun's cascades as last worked out (`workSunCascades`), `count` of them, each its sphere's depth and radius (centimetres), its tile's side and its tile's bias, with
 * what they were worked from (`asked`, `SUN_ASKED` words, `sunAsked`): the same settings, view, field, levels, resolution and biases give the same cascades, read here again
 * — the camera's place and axis enter none of them.
 */
export interface SunCascades {
  readonly asked: Float64Array
  count: number
  depth: Float64Array
  radius: Float64Array
  side: Int32Array
  constant: Float64Array
  slope: Float64Array
  maxSlope: Float64Array
}
const heldCascades = new WeakMap<DenseSun, SunCascades>()
const SUN_ASKED = 19
/** What a sun's cascades are asked, worked before it is compared with what they were worked from. */
const sunAsking = new Float64Array(SUN_ASKED)

/** The held cascades of `sun`, made at its first frame. */
function heldCascadesOf(sun: DenseSun) {
  let held = heldCascades.get(sun)
  if (held) return held
  held = {
    asked: new Float64Array(SUN_ASKED).fill(NaN),
    count: 0,
    depth: new Float64Array(0),
    radius: new Float64Array(0),
    side: new Int32Array(0),
    constant: new Float64Array(0),
    slope: new Float64Array(0),
    maxSlope: new Float64Array(0),
  }
  heldCascades.set(sun, held)
  return held
}

/** Whether `held` was worked from what `sun`'s cascades are asked now, which it then holds. Every word is written into a scratch of doubles here, then compared in one loop:
 *  none is handed to a call, where a double the optimiser does not inline the call for is boxed. A light's own bias factor it names none of is the default it is drawn with. */
function sunAsked(
  held: SunCascades,
  sun: DenseSun,
  settings: SunCascadeSettings,
  camera: DenseCamera,
  view: ViewCascadeSettings,
  biases: DrawBiasSettings,
  maxCascadeResolution: number,
) {
  const now = sunAsking
  now[0] = settings.cascades
  now[1] = settings.exponent
  now[2] = settings.transitionFraction
  now[3] = settings.distance
  now[4] = view.distanceScale
  now[5] = view.maxCascades
  now[6] = view.transitionScale
  now[7] = view.near
  now[8] = camera.tanX
  now[9] = camera.tanY
  now[10] = sun.firstLevel
  now[11] = sun.levelCount
  now[12] = maxCascadeResolution
  now[13] = biases.shadowCascadeDepthBias
  now[14] = biases.shadowCascadeSlopeBias
  now[15] = biases.shadowCascadeCaching ? 1 : 0
  now[16] = biases.shadowSlopeBiasCap
  // The light's own factors read off a record, never through `sun.user?.`, which would join a factor and nothing and box the factor.
  const user = sun.user ?? NO_USER_BIAS
  now[17] = user.bias ?? DEFAULT_SHADOW_BIAS
  now[18] = user.slope ?? DEFAULT_SHADOW_BIAS
  let same = true
  const asked = held.asked
  for (let i = 0; i < SUN_ASKED; i++)
    if (asked[i] !== now[i]) {
      asked[i] = now[i]!
      same = false
    }
  return same
}

/** `held` worked out again for `sun`: each cascade's sphere, the tile that holds its square and a page more in the clipmap level its texels fit, and its draw bias. */
function workSunCascades(
  held: SunCascades,
  sun: DenseSun,
  settings: SunCascadeSettings,
  camera: DenseCamera,
  view: ViewCascadeSettings,
  biases: DrawBiasSettings,
  maxCascadeResolution: number,
) {
  const n = cascadeCount(settings, view)
  if (held.depth.length < n) {
    held.depth = new Float64Array(n)
    held.radius = new Float64Array(n)
    held.side = new Int32Array(n)
    held.constant = new Float64Array(n)
    held.slope = new Float64Array(n)
    held.maxSlope = new Float64Array(n)
  }
  held.count = n
  for (let k = 0; k < n; k++) {
    cascadeSphereAt(settings, view, k, camera, sphere, range)
    const level = sunLevelIndexOf(sphere, maxCascadeResolution, sun.firstLevel, sun.levelCount)
    // A texel of the level spans 2^(absolute level + 2) centimetres over the map's texels; the tile holds the sphere's square and a page more for the page grid, at most the map.
    const texelCm = 2 ** (sun.firstLevel + level + 2) / PAGED_SHADOW_LEVEL0_TEXELS
    held.depth[k] = sphere.depth
    held.radius[k] = sphere.radius
    held.side[k] = Math.min(
      tileSide((2 * sphere.radius) / texelCm + PAGED_SHADOW_PAGE_TEXELS),
      PAGED_SHADOW_LEVEL0_TEXELS,
    )
    cascadeDrawBias(
      sphere.radius * PAGED_SHADOW_UNIT_PER_CM,
      biases,
      sun.user,
      maxCascadeResolution,
      drawn,
    )
    held.constant[k] = drawn.constant
    held.slope[k] = drawn.slope
    held.maxSlope[k] = drawn.maxSlope
  }
}

/** The cascades of `sun` (`settings`, seen by `camera` and `view`, drawn at `maxCascadeResolution` under `biases`): those held, worked out
 *  again first where what they are worked from moved (`sunAsked`). */
export function heldSunCascades(
  sun: DenseSun,
  settings: SunCascadeSettings,
  camera: DenseCamera,
  view: ViewCascadeSettings,
  biases: DrawBiasSettings,
  maxCascadeResolution: number,
): Readonly<SunCascades> {
  const held = heldCascadesOf(sun)
  if (!sunAsked(held, sun, settings, camera, view, biases, maxCascadeResolution))
    workSunCascades(held, sun, settings, camera, view, biases, maxCascadeResolution)
  return held
}
