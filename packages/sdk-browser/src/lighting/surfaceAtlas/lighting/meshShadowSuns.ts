import { lengthSqVector3, normalizeVector3OrZero } from '../../../../../math/src/vector/vector.ts'
import { CENTIMETRES_PER_METRE as CM } from '../../../../../sdk-core/src/page/format.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import type { PagedShadowLightAllocation } from '../../../modules/shadows/engine.ts'
import { boxBounds, type VolumeBounds } from '../../distanceField/shadow/bounds.ts'
import { DFSH_MAX_LIGHTS } from '../../distanceField/shadow/layout.ts'

/**
 * THE SUNS THE IMPRINTS' MESH LISTS ARE MADE FOR (`meshShadow.ts`): the frame's suns that cast a shadow, the first `DFSH_MAX_LIGHTS`, each with
 * the unit direction toward it and the bounds of the imprints' volume across it, held from image to image and made again only once it moves.
 */

/** A sun of the imprints' volume, its record written in place at each image (`listSuns`), its bounds made again only once its direction
 *  or the volume's `reach` moved. */
export type HeldSun = { toLight: [number, number, number]; bounds: VolumeBounds; reach: number }

/** The least squared length of a sun's direction that points somewhere. */
const SUN_DIRECTION_SQ = 1e-12

/** The sun of a map of the frame where it casts a shadow from a direction (its squared length, `lengthSqVector3`, at least
 *  `SUN_DIRECTION_SQ`), else none. */
const castingSun = (projected: PagedShadowLightAllocation) => {
  const sun = projected.clipmap?.light
  if (!sun?.shadow) return undefined
  return lengthSqVector3(sun.direction) >= SUN_DIRECTION_SQ ? sun : undefined
}

/** The centre of the imprints' volume, from the eye. */
export const EYE_CENTRE = [0, 0, 0] as const

/** A sun's direction made unit (`normalizeVector3OrZero`, the direction long enough: `castingSun`), worked before the direction
 *  toward the sun, its negation, is compared with the held one (`listSuns`). */
const unit = new Float64Array(3)

/** The frame's suns that cast a shadow, the first `DFSH_MAX_LIGHTS`, written into `suns`: the unit
 *  direction toward each and the bounds of the cube `reach` centimetres round the eye, made again
 *  only once the sun or the reach moved; how many. */
export function listSuns(rt: WebgpuPagesRuntime, reach: number, suns: readonly HeldSun[]) {
  const projected = rt.lights.pagedShadow?.plan?.projected
  if (!projected) return 0
  let count = 0
  for (let k = 0; k < projected.length && count < DFSH_MAX_LIGHTS; k++) {
    const sun = castingSun(projected[k])
    if (!sun) continue
    const held = suns[count++]
    normalizeVector3OrZero(unit, sun.direction, SUN_DIRECTION_SQ)
    const { toLight } = held
    if (
      held.reach === reach &&
      toLight[0] === -unit[0] &&
      toLight[1] === -unit[1] &&
      toLight[2] === -unit[2]
    )
      continue
    toLight[0] = -unit[0]
    toLight[1] = -unit[1]
    toLight[2] = -unit[2]
    held.reach = reach
    boxBounds(EYE_CENTRE, reach / CM, toLight, held.bounds)
  }
  return count
}

/** Whether a sun of the frame casts a shadow, as `listSuns` would list one: asked at each image, it makes nothing. */
function sunCasts(rt: WebgpuPagesRuntime) {
  const projected = rt.lights.pagedShadow?.plan?.projected
  if (!projected) return false
  for (let k = 0; k < projected.length; k++) if (castingSun(projected[k])) return true
  return false
}

/** A sun the lists are made for: the unit direction toward it and the bounds of the volume its meshes are culled and listed to. */
export interface ListedSun {
  readonly toLight: readonly [number, number, number]
  readonly bounds: VolumeBounds
}

/** Whether the scene has what the lists are made of: a mesh with a field and a sun that casts a shadow, the lights shining
 *  (`lampsOn`: off, the shadow maps' last plan is no light's). */
export function meshShadowWanted(rt: WebgpuPagesRuntime) {
  const objects = rt.distanceFields?.scene?.meshes
  return (
    rt.lights.lampsOn && !!objects && objects.generation > 0 && objects.count > 0 && sunCasts(rt)
  )
}
