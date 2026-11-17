import { hypot3 } from '../../../../math/src/float/hypot.ts'
import { clipPixelX, clipPixelY } from '../../../../math/src/projection/clip.ts'
import {
  transformHomogeneousPoint,
  transformPointRow,
  transformPointRowOf,
} from '../../../../math/src/vector/vector.ts'
import { CONTACT_SHADOW_RULES } from '../../../../sdk-core/src/contracts/contactShadowOptions.ts'
import { resolveSettingsStamped } from '../../../../sdk-core/src/contracts/settingRules.ts'
import {
  NO_CONTACT_SHADOW_VIEW,
  type ContactShadowView,
} from '../../../../sdk-core/src/scene/light/contactShadowView.ts'
import { listSwapped } from '../../lighting/deferred/fullscreen.ts'
import { FLAGS_VIEW } from '../../materials/surface/surfaceOutputs.ts'
import { shadowsCode, type BendSettings, type ShadowsCode } from '../../modules/shadows/engine.ts'
import { BEND_MAX_LAYERS } from '../../lighting/contactShadow/bendDispatches.ts'
import {
  bendTargetFor,
  clearBendTarget,
  dropBendTarget,
  writeBendRanks,
  type BendTarget,
} from '../../lighting/contactShadow/bendTarget.ts'
import {
  castsContactShadow,
  writeContactShadow,
} from '../../../../sdk-core/src/scene/light/contactShadowView.ts'
import { contactShadowOfLight } from '../../../../sdk-core/src/scene/light/lightContactShadow.ts'
import { NO_LIGHT_SHADOW_VIEW } from '../../../../sdk-core/src/scene/light/shadowedBits.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'

const contactView: ContactShadowView = { ...NO_CONTACT_SHADOW_VIEW }
const shadowView = { ...NO_LIGHT_SHADOW_VIEW, dynamicShadows: true }
const intensities = new Float32Array(3)

/** The clip position a sun's march starts from, written into `out`: `viewProjection` (column-major)
 *  times `(-d, 0)`, `d` the sun's direction (a missing component 0), each row summed as
 *  `transformPointRowOf` sums, its translation's term the entry times 0 (a NaN or a −0 of it
 *  kept). The direction is handed as its list and negated here: a negated 0 is −0, which a call
 *  not inlined would box at each image. */
function directionClip(
  out: [number, number, number, number],
  m: ArrayLike<number>,
  d: ArrayLike<number | undefined>,
) {
  const x = -(d[0] ?? 0),
    y = -(d[1] ?? 0),
    z = -(d[2] ?? 0)
  out[0] = transformPointRowOf(m[0], m[4], m[8], m[12] * 0, x, y, z)
  out[1] = transformPointRowOf(m[1], m[5], m[9], m[13] * 0, x, y, z)
  out[2] = transformPointRowOf(m[2], m[6], m[10], m[14] * 0, x, y, z)
  out[3] = transformPointRowOf(m[3], m[7], m[11], m[15] * 0, x, y, z)
}

/** A light the image marches: the clip position its march starts from (a sun's as a direction, w 0; a local light's as a point, w 1), its rank
 *  in the light buffer, the pixels its light can reach and its distance to the eye (a local light's). One record of the pool, written over. */
interface Marched {
  id: string
  rank: number
  distance: number
  readonly projection: [number, number, number, number]
  readonly min: [number, number]
  readonly max: [number, number]
}

const marchedRecord = (): Marched => ({
  id: '',
  rank: -1,
  distance: 0,
  projection: [0, 0, 0, 0],
  min: [0, 0],
  max: [0, 0],
})

/** The lights an image marches, the first ones of the pool standing, and one more record a local
 *  light is written into before it takes its place: made once, written over at each image. */
const marching: Marched[] = Array.from({ length: BEND_MAX_LAYERS + 1 }, marchedRecord)

/** Writes into `into` the pixels a local light of the sphere (`position`, `range`) can reach: the box of its sphere's corners on the screen,
 *  the whole screen where a corner is at or behind the eye's plane; whether it is on the screen. */
function reachOf(
  into: Marched,
  m: ArrayLike<number>,
  position: ArrayLike<number>,
  range: number,
  width: number,
  height: number,
) {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (let corner = 0; corner < 8; corner++) {
    const x = position[0] + (corner & 1 ? range : -range),
      y = position[1] + (corner & 2 ? range : -range),
      z = position[2] + (corner & 4 ? range : -range),
      w = transformPointRow(m, 3, x, y, z)
    if (w <= 0) {
      writeWhole(into, width, height)
      return true
    }
    const sx = clipPixelX(transformPointRow(m, 0, x, y, z), w, width),
      sy = clipPixelY(transformPointRow(m, 1, x, y, z), w, height)
    x0 = Math.min(x0, sx)
    x1 = Math.max(x1, sx)
    y0 = Math.min(y0, sy)
    y1 = Math.max(y1, sy)
  }
  const { min, max } = into
  min[0] = Math.max(0, Math.floor(x0))
  min[1] = Math.max(0, Math.floor(y0))
  max[0] = Math.min(width - 1, Math.ceil(x1))
  max[1] = Math.min(height - 1, Math.ceil(y1))
  return !(min[0] > max[0] || min[1] > max[1])
}

/** The whole screen as a light's reach. */
function writeWhole(into: Marched, width: number, height: number) {
  into.min[0] = into.min[1] = 0
  into.max[0] = width - 1
  into.max[1] = height - 1
}

/** The lights the image marches, written into the pool's first records: the suns first, in the
 *  plan's order, then the local lights nearest the eye, `limit` at most; how many. A local light is
 *  written into the spare record and slid into its place among the local lights by distance, the
 *  first of equals kept first: nothing made. */
function marchedLights(
  plan: NonNullable<NonNullable<NonNullable<WebgpuPagesRuntime['lights']>['pagedShadow']>['plan']>,
  store: LightStore,
  cam: EngineCamera,
  width: number,
  height: number,
  limit: number,
) {
  const { projected } = plan
  let count = 0
  for (let at = 0; at < projected.length && count < limit; at++) {
    const sun = projected[at]!.clipmap?.light
    if (!sun) continue
    const light = store.light(sun.id)
    if (!light || !castsContactShadow(light, contactView, shadowView)) continue
    const rank = store.slotOf(light.id)
    if (rank < 0) continue
    const into = marching[count++]!
    into.id = light.id
    into.rank = rank
    directionClip(into.projection, cam.viewProjection, sun.direction)
    writeWhole(into, width, height)
  }
  const suns = count
  for (let at = 0; at < projected.length && suns < limit; at++) {
    const lane = projected[at]!
    if (lane.clipmap?.light || lane.kind === 'directional') continue
    const light = store.light(lane.id)
    if (!light || !castsContactShadow(light, contactView, shadowView)) continue
    if (!light.position || !light.range) continue
    const rank = store.slotOf(light.id)
    if (rank < 0) continue
    const spare = marching[count]!
    if (!reachOf(spare, cam.viewProjection, light.position, light.range, width, height)) continue
    const x = light.position[0],
      y = light.position[1],
      z = light.position[2]
    const distance = hypot3(x - cam.eye[0], y - cam.eye[1], z - cam.eye[2])
    // Past the farthest kept of a full pool: not marched.
    if (count === limit && !(distance < marching[limit - 1]!.distance)) continue
    spare.id = light.id
    spare.rank = rank
    spare.distance = distance
    transformHomogeneousPoint(spare.projection, cam.viewProjection, x, y, z)
    // Slid down past the farther ones; a full pool's farthest becomes the spare.
    let place = count
    while (place > suns && distance < marching[place - 1]!.distance) {
      marching[place] = marching[place - 1]!
      place--
    }
    marching[place] = spare
    if (count < limit) count++
  }
  return count
}

/** What every layer's march shares: the depth and flags the image was drawn with, its size and the settings. */
interface BendShared {
  depth: GPUTextureView
  flags: GPUTextureView
  settings: BendSettings
  /** The shadows' code, which marches them. */
  code: ShadowsCode
}

/** The store of the lights the contact shadows are marched for. */
type LightStore = NonNullable<WebgpuPagesRuntime['lights']>['store']

/** What a light's march is handed, one record written over for each light (`marchLayer`). */
const inputs = {
  size: [0, 0],
  projection: [0, 0, 0, 0],
  min: [0, 0],
  max: [0, 0],
} as unknown as Parameters<ShadowsCode['encodeBendContactShadow']>[2]

/** One light's march into its layer of `target`; false where it is not marched (its pixels stay lit, as the layer was cleared to 1). */
function marchLayer(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  store: LightStore,
  target: BendTarget,
  layer: number,
  marched: Marched,
  { depth, flags, settings, code }: BendShared,
) {
  const light = store.light(marched.id)
  // A light with no layer or no longer in the store is not marched.
  if (layer >= target.layers.length || !light) return false
  writeContactShadow(intensities, 0, contactShadowOfLight(light), contactView)
  inputs.depth = depth
  inputs.flags = flags
  inputs.target = target
  inputs.layer = layer
  inputs.projection = marched.projection
  inputs.casting = intensities[1]
  inputs.nonCasting = intensities[2]
  inputs.min = marched.min
  inputs.max = marched.max
  inputs.viewToClip = cam.projection
  inputs.perspective = cam.perspective > 0.5
  inputs.settings = settings
  return code.encodeBendContactShadow(device, encoder, inputs)
}

/** The image's size, as the marches read it: written at each image. */
const size: [number, number] = [0, 0]

/** What every layer's march shares, written at each image. */
const shared = {} as BendShared

/** Every marched light (the pool's first `count`) into its layer of `target`, in rank order; returns the marches encoded. */
function marchLayers(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  store: LightStore,
  target: BendTarget,
  count: number,
) {
  let marched = 0
  for (let layer = 0; layer < count; layer++)
    if (marchLayer(device, encoder, cam, store, target, layer, marching[layer]!, shared)) marched++
  return marched
}

/**
 * THE SCREEN-SPACE CONTACT SHADOWS OF THE LIGHTS (`contactShadowMethod` 1), marched for each light that casts a contact shadow of its own (the suns first, then the local
 * lights nearest the eye, `BEND_MAX_LAYERS` in all) into a layer of the image's array (`bendTarget.ts`), over the depth the image was drawn with and before the
 * lighting reads it: a light's term takes its layer at the pixel in place of the stochastic ray (`contactBendWgsl`), found by the light's rank in
 * the ranks the array comes with. A sun starts its march from its direction (w 0), a local light from its position (w 1) and over the pixels its sphere reaches. The kernels
 * are waited for like the other stages of the pre-light step (`bendStages`). An image that marches none gives the array up. Returns the marches encoded.
 * Everything an image writes is written over in place (the pool of lights, a march's inputs, the ranks' words): nothing made once the array stands.
 */
export function encodeBendContactShadows(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
) {
  // No context: every setting is its default, the method 0.
  if (!rt.context) return 0
  resolveSettingsStamped(CONTACT_SHADOW_RULES, rt.context, contactView)
  const { gpu } = rt
  const store = rt.lights?.store
  const flags = gpu?.surfaces?.views()[FLAGS_VIEW]
  const plan = rt.lights?.pagedShadow?.plan
  // The shadows' code marches them; a plan is its own, so none while it is absent.
  const code = shadowsCode()
  if (
    contactView.contactShadowMethod !== 1 ||
    !store ||
    !plan ||
    !code ||
    !gpu.depthView ||
    !flags ||
    !gpu.deferred
  ) {
    dropBendTarget(rt, device)
    return 0
  }
  if (!listSwapped(device, code.bendStages(device), rt.run.gate)) {
    // A shadow of an earlier image would be served stale while the kernels compile, swapped in, no frame held.
    dropBendTarget(rt, device)
    return 0
  }
  const width = gpu.targetSize[0],
    height = gpu.targetSize[1]
  const settings = code.bendSettingsOf(contactView)
  const limit = Math.min(contactView.contactShadowMaxLights, BEND_MAX_LAYERS)
  const count = marchedLights(plan, store, cam, width, height, limit)
  if (!count) {
    dropBendTarget(rt, device)
    return 0
  }
  const target = bendTargetFor(rt, device, width, height, count)
  clearBendTarget(encoder, target)
  for (let layer = 0; layer < count; layer++) target.rankWords[layer] = marching[layer]!.rank
  writeBendRanks(device, target, count)
  size[0] = width
  size[1] = height
  inputs.size = size
  shared.depth = gpu.depthView
  shared.flags = flags
  shared.settings = settings
  shared.code = code
  const marched = marchLayers(device, encoder, cam, store, target, count)
  // The image's records let go of what they named of it.
  shared.depth = shared.flags = inputs.depth = inputs.flags = undefined as never
  inputs.target = undefined as never
  return marched
}
