// What the proof of the water's targets draws and predicts from: shared by its page, which builds the worlds, and the
// test, which holds the image with the water to the one without it.
import { perspectiveSlope } from '../../../packages/math/src/projection/camera.ts'
import { length3 } from '../../../packages/math/src/vector/vector.ts'
import { DEFAULT_CAMERA_FOV } from '../../../packages/sdk-core/src/world/camera/camera.ts'

type Rgb = readonly [number, number, number]

/** The displays the proof draws on, the scale each is drawn at, and what that makes of it (`renderExtent`,
 *  `renderAllocation`): an image whose sides are no multiple of eight, in the corner of targets seven columns wider and
 *  five rows taller; and one in targets whose sides are odd, those of the display they stop at. */
export const VIEWS = {
  corner: { canvas: [320, 240], scale: 0.578, image: [185, 139] },
  odd: { canvas: [325, 243], scale: 0.99, image: [322, 241] },
} as const

/** The unlit floor (linear), and two bars laid on it, one toward the image's right edge, one toward its bottom: their
 *  near edges, in metres from the centre, and how far they reach. A read that takes the targets for the image
 *  moves the first by ten display pixels and the second by seven. */
export const FLOOR: Rgb = [0.6, 0.5, 0.4]
export const BAR: Rgb = [0.1, 0.1, 0.1]
export const BARS = { right: 3.6, bottom: 2.4, thick: 0.6 }

/** The height of the camera, of the water over the floor, what a centimetre of the water absorbs, and its index: one, so that it
 *  shows the floor where it stands dry. */
export const EYE = 8
export const WATER = { height: 2, absorption: [0.002, 0.001, 0.0005] as Rgb, index: 1 }

/** What is left of the floor's light through the water, at the place (`x`, `y`) of the image from its middle, in halves of its height:
 *  the way along the pixel's ray, then the fall from the floor to its surface (`waterVolume`). */
export function throughAt(x: number, y: number) {
  const slant = length3(1, x * HALF_VIEW, y * HALF_VIEW)
  return WATER.absorption.map((a) => Math.exp(-(slant + 1) * a * WATER.height * 100))
}
/** Half the camera's view, as a slope. */
const HALF_VIEW = perspectiveSlope(DEFAULT_CAMERA_FOV)

/** A case: the water's settings, the display it is drawn on (`corner` where it names none), the scale the world is held
 *  at first — one whose targets are the same, 192 × 144 — and whether a fog lies over the scene. */
export interface TargetSizeCase {
  settings: Record<string, unknown>
  view?: keyof typeof VIEWS
  from?: number
  fog?: boolean
}

/** A culling that keeps the whole refraction: its mask is drawn, and the listed tiles alone are copied. */
const MASKED = { thinWaterRefractionCulling: true, thinWaterRefractionDistanceCulling: 1000 }

/** The fog laid on the scene seen through the water as well as on the water. */
const FOG_BEHIND = { thinWaterUnderwaterFogWhenCameraIsAboveWater: true }

/** The cases, the reflection off in all. */
export const CASES: Readonly<Record<string, TargetSizeCase>> = {
  defaults: { settings: {} },
  halved: { settings: { thinWaterRefractionDownsample: 2 } },
  'no depth pass': { settings: { thinWaterDepthPrepass: false } },
  masked: { settings: MASKED },
  rescaled: { settings: MASKED, from: 0.584375 },
  fogged: { settings: { thinWaterRefractionDownsample: 2 }, fog: true },
  'fogged behind': { settings: { ...FOG_BEHIND, thinWaterRefractionDownsample: 1 }, fog: true },
  'halved, fogged behind': {
    settings: { ...FOG_BEHIND, thinWaterRefractionDownsample: 2 },
    fog: true,
  },
  'odd targets': { settings: { ...MASKED, thinWaterRefractionDownsample: 2 }, view: 'odd' },
}

/** The fog of the case that has one: seen, and thin enough that the bars still show through it. */
export const FOG = { color: [0.2, 0.3, 0.4], density: 0.1 }

/** The light `light` seen through `distance` metres of the fog: `exp(−density · distance)` of it, the rest the fog's own. */
const fogged = (light: readonly number[], distance: number) => {
  const through = Math.exp(-FOG.density * distance)
  return light.map((c, i) => c * through + FOG.color[i]! * (1 - through))
}

/** The floor's light (linear) at the centre of a case's image, straight under the eye: fogged over its own distance where the
 *  case lays the fog behind the water, dimmed by the water, then fogged over the distance of the water. */
export function floorSeen({ settings, fog }: TargetSizeCase) {
  const behind = fog && settings.thinWaterUnderwaterFogWhenCameraIsAboveWater === true
  const through = throughAt(0, 0),
    dimmed = (behind ? fogged(FLOOR, EYE) : FLOOR).map((c, i) => c * through[i]!)
  return fog ? fogged(dimmed, EYE - WATER.height) : dimmed
}

/** Display levels a flat colour may round to, and display pixels an edge may move: the copy's bilinear read blurs
 *  one by half a texel of it. */
export const TOLERANCE = { levels: 3, pixels: 2.5 }
