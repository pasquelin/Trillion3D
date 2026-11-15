import { DEG2RAD } from '../../../../../../math/src/constants.ts'
import type { ShadowValues } from '../../../../../../sdk-core/src/contracts/shadowOptions.ts'
import { shadowOfLight } from '../../../../../../sdk-core/src/scene/light/lightShadow.ts'
import { CENTIMETRES_PER_METRE as CM } from '../../../../../../sdk-core/src/page/format.ts'
import { putVec4 } from '../../../../gpu/core/fieldLayout.ts'
import { DFSH_MAX_LIGHTS } from '../../../distanceField/shadow/layout.ts'
import { createSunCascades, sunCascadesOf } from '../../vsm/frame/classicSunCascades.ts'
import type { VsmFrame } from '../../vsm/frame/vsmProject.ts'
import { viewCascadesAt, writeFieldReach } from '../classicView.ts'
import { createViewCascades, shadowFadeoutOf, type Written } from '../cascadeSplits.ts'
import {
  createFieldCascade,
  fieldCascade,
  type FieldCascade,
  type FieldCascadeInput,
} from './fieldCascade.ts'
import type { FieldKit, PreparedField } from './fieldShadowKit.ts'
import { frameRecord } from '../../../../frame/frameRecord.ts'

/**
 * THE SUNS OF A RUN OF THE DISTANCE-FIELD CASCADE (`fieldShadowKit.ts` runs it): each sun of the classic shadows whose distance-field
 * reach passes its last cascade, with that cascade, its direction and its ray's terms, found at each image into held records, whether a
 * run's lists were made of the same suns, and the uniform each sun's passes read.
 */

/** The bounds of the sun's full angle, in degrees, held to before the tangent the cone widens by. */
const MIN_ANGLE = 0.001
const MAX_ANGLE = 5

/** `suns`' first `count` copied into `into`, field by field. */
export function copySuns(into: readonly CascadeSun[], suns: readonly CascadeSun[], count: number) {
  for (let k = 0; k < count; k++) {
    const to = into[k]!,
      from = suns[k]!
    to.layer = from.layer
    to.block = from.block
    to.tanLight = from.tanLight
    to.traceDistance = from.traceDistance
    to.startOffset = from.startOffset
    to.fadeNear = from.fadeNear
    for (let c = 0; c < 3; c++) to.toLight[c] = from.toLight[c]
    Object.assign(to.cascade, from.cascade)
  }
}

function sameNumbers(a: ArrayLike<number>, b: ArrayLike<number>) {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

const sameCascade = (a: FieldCascade, b: FieldCascade) =>
  a.near === b.near &&
  a.far === b.far &&
  a.fadePlane === b.fadePlane &&
  a.fadeLength === b.fadeLength &&
  a.nearFadeLength === b.nearFadeLength &&
  a.centre === b.centre &&
  a.radius === b.radius

const sameSun = (held: CascadeSun, sun: CascadeSun) =>
  held.layer === sun.layer &&
  held.tanLight === sun.tanLight &&
  held.traceDistance === sun.traceDistance &&
  held.startOffset === sun.startOffset &&
  held.fadeNear === sun.fadeNear &&
  sameNumbers(held.toLight, sun.toLight) &&
  sameCascade(held.cascade, sun.cascade)

/** Whether the lists `prepared` holds were made of this `stamp` and these suns, the first `count`: compared numerically, only where a held image asks. */
export function sameRun(
  prepared: PreparedField,
  stamp: readonly number[],
  suns: readonly CascadeSun[],
  count = suns.length,
) {
  if (!sameNumbers(prepared.stamp, stamp) || prepared.count !== count) return false
  for (let i = 0; i < count; i++) if (!sameSun(prepared.suns[i]!, suns[i]!)) return false
  return true
}

/** A sun with the cascade: its rank among the frame's suns (its layer of the masks), its cascade and its direction toward it, and its block among the run's. */
export interface CascadeSun {
  layer: number
  cascade: Written<FieldCascade>
  /** The tangent that widens the sun's rays, from its full angle held to the bounds. */
  tanLight: number
  toLight: [number, number, number]
  /** The light's own reach of a ray (`distanceFieldShadowTraceDistance`, metres) and start offset (`distanceFieldShadowRayStartOffsetDepthScale`). */
  traceDistance: number
  startOffset: number
  /** The depth, centimetres, from which the sun's shadow fades out to its cascade's end (`shadowFadeoutOf`). */
  fadeNear: number
  /** Its place among the run's suns: the block of the lists' uniform it reads. */
  block: number
}

const createCascadeSun = (): CascadeSun => ({
  layer: 0,
  cascade: createFieldCascade(),
  tanLight: 0,
  toLight: [0, 0, 0],
  traceDistance: 0,
  startOffset: 0,
  fadeNear: 0,
  block: 0,
})

/** `DFSH_MAX_LIGHTS` suns to write a run's into (`cascadeSuns`). */
export const createCascadeSuns = (): CascadeSun[] =>
  Array.from({ length: DFSH_MAX_LIGHTS }, createCascadeSun)

/** What `cascadeSuns` works with, written in place: the view's cascade settings, a sun's, the cascade's input, the fade and a direction. */
const viewCascades = createViewCascades()
const sunCascades = createSunCascades()
const cascadeInput: Written<FieldCascadeInput> = frameRecord({
  sun: sunCascades,
  view: viewCascades,
  reach: 0,
  farTransitionScale: 0,
  tan: [0, 0],
})
const fadeout: [number, number] = [0, 0]
const direction = new Float64Array(3)

/** The unit direction of `d` into `direction`, or zero where it is shorter than a millionth (`normalizeVector3OrZero`'s bits), worked
 *  here: the shared helper reads any caller's vectors, and each double it reads or writes so is boxed. */
function unitDirection(d: ArrayLike<number>) {
  const x = d[0],
    y = d[1],
    z = d[2]
  const sq = x * x + y * y + z * z
  if (sq < 1e-12) {
    direction[0] = direction[1] = direction[2] = 0
    return
  }
  if (sq === 1) {
    direction[0] = x
    direction[1] = y
    direction[2] = z
    return
  }
  const s = 1 / Math.sqrt(sq)
  direction[0] = x * s
  direction[1] = y * s
  direction[2] = z * s
}

/** The frame's suns that have the cascade (the first `DFSH_MAX_LIGHTS`), written into `into`: each light of the classic shadows with a distance-field reach past its last
 *  cascade, its block its place among them; how many. Asked at each image, it makes nothing. */
export function cascadeSuns(
  frame: VsmFrame,
  shadows: ShadowValues,
  suns: number,
  tan: readonly [number, number],
  into: readonly CascadeSun[],
) {
  const { rt, plan, cam } = frame
  viewCascadesAt(shadows, cam, viewCascades)
  cascadeInput.farTransitionScale = shadows.distanceFieldFarTransitionScale
  cascadeInput.tan = tan
  let count = 0
  for (let k = 0; k < suns && count < DFSH_MAX_LIGHTS; k++) {
    const projected = plan.projected[k]!
    const sun = projected.clipmap?.light
    const light = rt.lights.store.light(projected.id)
    if (!sun || !sun.shadow || !light || light.kind !== 'directional') continue
    const own = shadowOfLight(light)
    writeFieldReach(sunCascadesOf(light, sunCascades), shadows, cascadeInput)
    const entry = into[count]!
    unitDirection(sun.direction)
    if (direction[0] === 0 && direction[1] === 0 && direction[2] === 0) continue
    if (!fieldCascade(cascadeInput, entry.cascade)) continue
    entry.layer = k
    entry.block = count++
    // The sun's angle, a full angle, is held to the reference's bounds before the tangent.
    entry.tanLight = Math.tan(
      Math.min(MAX_ANGLE * DEG2RAD, Math.max(MIN_ANGLE * DEG2RAD, 2 * (light.angularRadius ?? 0))),
    )
    for (let c = 0; c < 3; c++) entry.toLight[c] = -direction[c]
    entry.traceDistance = own.distanceFieldShadowTraceDistance
    entry.startOffset = own.distanceFieldShadowRayStartOffsetDepthScale
    entry.fadeNear = shadowFadeoutOf(sunCascades, viewCascades, cascadeInput, fadeout)[0]
  }
  return count
}

/** Writes sun `entry`'s uniform: the sizes, the window, the cascade's depths in metres, the ray, the view axis with the depth the sun's shadow
 *  fades out from (`fadeNear`, metres), and the fades. */
export function writeParams(
  kit: FieldKit,
  entry: CascadeSun,
  input: {
    factor: number
    low: readonly [number, number]
    window: readonly [number, number]
    forward: ArrayLike<number>
  },
  layer = entry.layer,
) {
  const { cascade, toLight, tanLight, traceDistance, startOffset } = entry
  const { words, floats } = kit
  const minDepth = (cascade.near - cascade.nearFadeLength) / CM
  const nearFade = cascade.nearFadeLength > 0
  putVec4(words, 0, input.low[0], input.low[1], input.factor, entry.block)
  putVec4(words, 4, 0, 0, input.window[0], input.window[1])
  putVec4(floats, 8, minDepth, cascade.far / CM, tanLight, traceDistance * CM)
  putVec4(floats, 12, toLight[0], toLight[1], toLight[2], startOffset)
  putVec4(floats, 16, input.forward[0]!, input.forward[1]!, input.forward[2]!, entry.fadeNear / CM)
  putVec4(
    floats,
    20,
    cascade.fadePlane / CM,
    cascade.fadeLength > 0 ? CM / Math.max(cascade.fadeLength, 0.00001) : 0,
    nearFade ? minDepth : -1,
    nearFade ? CM / Math.max(cascade.nearFadeLength, 0.00001) : 1,
  )
  putVec4(words, 24, layer, 0, 0, 0)
}
