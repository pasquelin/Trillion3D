import { CENTIMETRES_PER_METRE as CM } from '../../../../../sdk-core/src/page/format.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import type { VsmLightAllocation } from '../../shadows/vsm/frameSetup.ts'
import { boxBounds, type VolumeBounds } from '../../distanceField/shadow/bounds.ts'
import { DFSH_MAX_LIGHTS } from '../../distanceField/shadow/layout.ts'

/**
 * THE SUNS THE CARDS' MESH LISTS ARE MADE FOR (`meshShadow.ts`): the frame's suns that cast a shadow, the first `DFSH_MAX_LIGHTS`, each with
 * the unit direction toward it and the bounds of the cards' volume across it, held from image to image and made again only once it moves.
 */

/** A sun of the cards' volume, its record written in place at each image (`listSuns`), its bounds made again only once its direction
 *  or the volume's `reach` moved. */
export type HeldSun = { toLight: [number, number, number]; bounds: VolumeBounds; reach: number }

/** The least squared length of a sun's direction that points somewhere. */
const SUN_DIRECTION_SQ = 1e-12

/** The sun of a map of the frame where it casts a shadow from a direction, else none. Its squared length worked and compared here,
 *  in `lengthSqVector3`'s order: the shared helper's reads are any caller's, and a double it reads or returns is boxed where the
 *  optimiser leaves the call in place — the comparison hands on a boolean alone. */
const castingSun = (projected: VsmLightAllocation) => {
  const sun = projected.clipmap?.light
  if (!sun?.shadow) return undefined
  const d = sun.direction
  return d[0] * d[0] + d[1] * d[1] + d[2] * d[2] >= SUN_DIRECTION_SQ ? sun : undefined
}

/** The centre of the cards' volume, from the eye. */
export const EYE_CENTRE = [0, 0, 0] as const

/** The unit direction toward a sun, worked before it is compared with the held one (`listSuns`). */
const toward = new Float64Array(3)

/** The unit direction toward the sun of direction `d` into `toward`: `normalizeVector3OrZero`'s bits negated, the direction long
 *  enough (`castingSun`). Worked here, where the reads and the writes see a sun's direction and this scratch alone: in the shared
 *  helper they are any caller's, and each double read or written there is boxed. */
function towardSun(d: ArrayLike<number>) {
  const x = d[0],
    y = d[1],
    z = d[2]
  const sq = x * x + y * y + z * z
  if (sq === 1) {
    toward[0] = -x
    toward[1] = -y
    toward[2] = -z
    return
  }
  const s = 1 / Math.sqrt(sq)
  toward[0] = -(x * s)
  toward[1] = -(y * s)
  toward[2] = -(z * s)
}

/** The frame's suns that cast a shadow, the first `DFSH_MAX_LIGHTS`, written into `suns`: the unit
 *  direction toward each and the bounds of the cube `reach` centimetres round the eye, made again
 *  only once the sun or the reach moved; how many. */
export function listSuns(rt: WebgpuPagesRuntime, reach: number, suns: readonly HeldSun[]) {
  const projected = rt.lights.vsm?.plan?.projected
  if (!projected) return 0
  let count = 0
  for (let k = 0; k < projected.length && count < DFSH_MAX_LIGHTS; k++) {
    const sun = castingSun(projected[k])
    if (!sun) continue
    const held = suns[count++]
    towardSun(sun.direction)
    const { toLight } = held
    if (
      held.reach === reach &&
      toLight[0] === toward[0] &&
      toLight[1] === toward[1] &&
      toLight[2] === toward[2]
    )
      continue
    toLight[0] = toward[0]
    toLight[1] = toward[1]
    toLight[2] = toward[2]
    held.reach = reach
    boxBounds(EYE_CENTRE, reach / CM, toLight, held.bounds)
  }
  return count
}

/** Whether a sun of the frame casts a shadow, as `listSuns` would list one: asked at each image, it makes nothing. */
function sunCasts(rt: WebgpuPagesRuntime) {
  const projected = rt.lights.vsm?.plan?.projected
  if (!projected) return false
  for (let k = 0; k < projected.length; k++) if (castingSun(projected[k])) return true
  return false
}

/** A sun the lists are made for: the unit direction toward it and the bounds of the volume its meshes are culled and listed to. */
export interface ListedSun {
  readonly toLight: readonly [number, number, number]
  readonly bounds: VolumeBounds
}

/** Whether the scene has what the lists are made of: a mesh with a field and a sun that casts a shadow. */
export function meshShadowWanted(rt: WebgpuPagesRuntime) {
  const objects = rt.distanceFields?.scene?.meshes
  return !!objects && objects.generation > 0 && objects.count > 0 && sunCasts(rt)
}
