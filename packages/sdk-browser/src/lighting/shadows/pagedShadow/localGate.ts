/**
 * WHICH LOCAL LIGHTS TAKE A SHADOW THIS FRAME: the gates a point, spot or rectangle light passes, in
 * their order, before its maps are set up (`modules/shadows/pagedShadow/frame/pagedShadowPlan.ts`, `frameLights`,
 * and the classic maps' lanes, `modules/shadows/pagedShadow/frame/pagedShadowDense.ts`), the settings of
 * `shadowMapOptions.ts` at their reference defaults:
 * 1. a point or rectangle light takes one only where point-light shadows are supported
 *    (`shadowPointLightShadows`);
 * 2. a light whose own `shadowResolutionScale` is 0 takes none where that disables it
 *    (`shadowResolutionScaleZeroDisables`);
 * 3. a point or rectangle light takes one only as a cube of faces (`shadowPointLightCubemaps`);
 * 4. the light's resolution on the screen — the radius of its bounds in pixels, times its kind's
 *    texels per pixel (`shadowTexelsPerPixelPoint`, `Spot`, `Rect`), scaled and held by the light's
 *    own scale and `shadowMaxResolution` — fades its shadow in, from `shadowMinResolution` up to
 *    `shadowFadeResolution` by `shadowFadeExponent`; a fade of 1/256 or less takes none.
 * The sun has none of them: its clipmaps follow the eye.
 */
import type { ShadowValues } from '../../../../../sdk-core/src/contracts/shadowOptions.ts'
import type { SceneLight } from '../../../../../sdk-core/src/scene/light/contracts.ts'
import {
  shadowResolutionScaleOf,
  spotConesInto,
} from '../../../../../sdk-core/src/scene/light/fields.ts'
import { length3 } from '../../../../../math/src/vector/vector.ts'
import type { EngineCamera } from '../../../camera/engineCamera.ts'
import { frameRecord } from '../../../frame/frameRecord.ts'
import { PAGED_SHADOW_UNIT_PER_CM } from './constants.ts'

/** The fade below which a light takes no shadow: 1/256. */
const MIN_FADE = 1 / 256
/** The border of a spot's shadow map, texels a side: a cube's has none. */
const SPOT_BORDER = 4

/** What the gate reads of the view a light is seen from: its projection's scales, the eye, and the
 *  size in pixels of the image drawn. */
export interface PagedShadowGateView {
  projection: ArrayLike<number>
  eye: ArrayLike<number>
  width: number
  height: number
}

/** A view the gate reads, made once by its reader's module and aimed at each frame's camera
 *  (`aimGateView`): a record a frame writes in place (`frameRecord`). */
export const createGateView = (): PagedShadowGateView =>
  frameRecord({ projection: [], eye: [], width: 0, height: 0 })

/** `view` aimed at the camera `cam` drawing a picture of `width` × `height` pixels. */
export function aimGateView(
  view: PagedShadowGateView,
  cam: Pick<EngineCamera, 'projection' | 'eye'>,
  width: number,
  height: number,
) {
  view.projection = cam.projection
  view.eye = cam.eye
  view.width = width
  view.height = height
  return view
}

/**
 * Whether a shadow of the resolution `measured` holds, in texels, fades in past 1/256 (`MIN_FADE`):
 * its fade 0 at and below `shadowMinResolution`, 1 above `shadowFadeResolution`, between them the exponent
 * `shadowFadeExponent` of its place in the range, rescaled so that its first step is 0. A least at
 * or past the whole leaves no range between: 0 or 1. Handed the resolution in its record, the fade
 * worked and judged here: a double a call passes or returns is boxed where the optimiser leaves the
 * call in place, and the gate asks it of each local light at each frame.
 */
function fadesIn(measured: { readonly resolution: number }, shadows: ShadowValues) {
  const resolution = measured.resolution
  const whole = shadows.shadowFadeResolution
  const least = shadows.shadowMinResolution
  const exponent = shadows.shadowFadeExponent
  if (resolution > whole) return true
  if (!(resolution > least)) return false
  const inverse = 1 / (whole - least)
  const first = inverse ** exponent
  return (((resolution - least) * inverse) ** exponent - first) / (1 - first) > MIN_FADE
}

/**
 * Whether `light` takes a shadow when seen from `view`, by the gates above, `shadows` the settings
 * the session holds: a sun, or a light with no position or range to measure, always.
 */
export function pagedShadowLocalShadowGate(light: SceneLight, view: PagedShadowGateView, shadows: ShadowValues) {
  if (light.kind === 'directional' || !light.position || !light.range) return true
  const cube = light.kind !== 'spot'
  if (cube && !shadows.shadowPointLightShadows) return false
  const scale = shadowResolutionScaleOf(light)
  if (shadows.shadowResolutionScaleZeroDisables && scale <= 0) return false
  if (cube && !shadows.shadowPointLightCubemaps) return false
  writeLocalShadowResolution(light, view, shadows, measured)
  return fadesIn(measured, shadows)
}

/** The resolution the gate measures (`writeLocalShadowResolution`), an instance of its own shape: an object written
 *  `{ resolution: 0 }` shares the shape of every object whose first field is `resolution` — a volume entry's holds a list there —,
 *  its `resolution` then held as any value, and each number written into it boxed. */
class MeasuredResolution {
  resolution = 0
}

/** A spot's cone half-angles (`spotConesInto`), and the resolution the gate measures, written at each call. */
const cones = new Float64Array(2)
const measured = new MeasuredResolution()

/**
 * The resolution, in texels a side, a local light's shadow has when seen from `view`, written into `into.resolution`: the radius in pixels of its bounds — its radius, a
 * spot's that of the sphere inscribed in the end of its cone, over its distance from the eye, at least 1 cm, times the greater half size of the image in pixels per unit of
 * view depth — times its kind's texels per pixel, raised or lowered by the light's scale (a scale above 1 raises it before the most holds it, one at or below 1 lowers it
 * after) and held to `shadowMaxResolution` (less a spot's borders), as a classic shadow map is drawn at (`shadowVirtualEnable` off). The light has a position and a range.
 * Worked in this one function, a spot's cones read into a scratch: a double a call passes or returns is boxed where the optimiser leaves the call in place.
 */
export function writeLocalShadowResolution(
  light: SceneLight,
  view: PagedShadowGateView,
  shadows: ShadowValues,
  into: { resolution: number },
) {
  const cube = light.kind !== 'spot'
  const scale = shadowResolutionScaleOf(light)
  const texels =
    light.kind === 'point'
      ? shadows.shadowTexelsPerPixelPoint
      : light.kind === 'rect'
        ? shadows.shadowTexelsPerPixelRect
        : shadows.shadowTexelsPerPixelSpot
  const position = light.position!
  const range = light.range!
  let reach = range,
    cx = position[0],
    cy = position[1],
    cz = position[2]
  if (light.kind === 'spot') {
    spotConesInto(light, cones)
    const outer = cones[1]!
    const direction = light.direction!
    const along = range * Math.cos(outer)
    cx += direction[0] * along
    cy += direction[1] * along
    cz += direction[2] * along
    reach = range * Math.sin(outer)
  }
  const dx = cx - view.eye[0],
    dy = cy - view.eye[1],
    dz = cz - view.eye[2]
  const distance = length3(dx, dy, dz)
  const half = Math.max(
    view.width * 0.5 * view.projection[0],
    view.height * 0.5 * view.projection[5],
  )
  const unscaled = ((half * reach) / Math.max(distance, PAGED_SHADOW_UNIT_PER_CM)) * texels
  // The most texels, less the border of both sides of a spot's map: never under 0, so that a cap
  // smaller than the borders holds the shadow to nothing rather than wrapping to no cap at all.
  const most = Math.max(0, shadows.shadowMaxResolution - 2 * (cube ? 0 : SPOT_BORDER))
  const raised = scale > 1 ? unscaled * scale : unscaled
  const held = Math.min(raised, most)
  const scaled = scale <= 1 ? held * scale : held
  into.resolution = shadows.shadowFadeUsesResolutionScale ? scaled : unscaled
}
