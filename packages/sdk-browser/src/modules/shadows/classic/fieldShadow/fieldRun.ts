import { perspectiveSlope } from '../../../../../../math/src/projection/camera.ts'
import { ceilDiv } from '../../../../../../math/src/scalar/integers.ts'
import type { ShadowValues } from '../../../../../../sdk-core/src/contracts/shadowOptions.ts'
import { CENTIMETRES_PER_METRE as CM } from '../../../../../../sdk-core/src/page/format.ts'
import type { EngineCamera } from '../../../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { frameRecord } from '../../../../frame/frameRecord.ts'
import {
  createVolumeBounds,
  sliceBounds,
  type FrustumSlice,
  type VolumeBounds,
} from '../../../../lighting/distanceField/shadow/bounds.ts'
import { DFSH_MAX_LIGHTS } from '../../../../lighting/distanceField/shadow/layout.ts'
import type { VsmFrame } from '../../../../lighting/shadows/vsm/frame/vsmProject.ts'
import type { Written } from '../../../../lighting/shadows/classic/cascadeSplits.ts'
import { cascadeSuns, copySuns, createCascadeSuns, sameRun } from './fieldCascadeSuns.ts'
import type { PreparedField } from './fieldShadowKit.ts'

/**
 * AN IMAGE'S RUN OF THE DISTANCE-FIELD CASCADE BEFORE THE VIEW HOLDS IT (`fieldShadow.ts` encodes it): the frame's suns that have the
 * cascade, the slices of the view their cascades span as the meshes' lists are made for them, and the run written into the view's record
 * (`PreparedField`). Written in place at each image, this module's records.
 */

/** What an image's run works with before the view holds it, written in place at each image (`cascadeRun`): the frame's suns that have the
 *  cascade, the view's half fields' tangents, what the lists are made of besides the suns, the view's axes, the slice of the view each
 *  sun's cascade spans, and the suns as the lists are made for them. */
const found = createCascadeSuns()
const tan: [number, number] = [0, 0]
const stamp = [0, 0, 0, 0, 0]
const forward: [number, number, number] = [0, 0, 0]
const right: [number, number, number] = [0, 0, 0]
const up: [number, number, number] = [0, 0, 0]
const slice: Written<FrustumSlice> = {
  ...{ forward, right, up, tan },
  ...{ near: 0, far: 0, centre: 0, radius: 0 },
}
type Listing = { toLight: readonly [number, number, number]; bounds: VolumeBounds }
const listed: Listing[] = frameRecord(
  Array.from({ length: DFSH_MAX_LIGHTS }, () => ({
    toLight: [0, 0, 0],
    bounds: createVolumeBounds(),
  })),
)
const volume = frameRecord({
  eye: [0, 0, 0] as ArrayLike<number>,
  reach: 0,
  suns: listed,
  count: 0,
})

/** The frame's suns that have the cascade, written into the run's records, and the stamp of the lists: how many. Asked at each
 *  image, it makes nothing. */
export function cascadeRun(
  frame: VsmFrame,
  shadows: ShadowValues,
  suns: number,
  objects: { generation: number; revision?: number } | undefined,
) {
  const { rt, cam } = frame
  const tanY = perspectiveSlope(cam.fov)
  tan[0] = tanY * cam.aspect
  tan[1] = tanY
  const count = cascadeSuns(frame, shadows, suns, tan, found)
  stamp[0] = objects?.generation ?? 0
  stamp[1] = objects?.revision ?? 0
  stamp[2] = rt.gpu.targetSize[0]
  stamp[3] = rt.gpu.targetSize[1]
  stamp[4] = shadows.distanceFieldShadowFullResolution ? 1 : 0
  return count
}

/** The first `count` suns of the run as the lists are made for them: each one's direction and the bounds of the slice of `cam`'s
 *  frustum its cascade spans (`sliceBounds`), into `listed`, written in place. */
export function listRun(cam: EngineCamera, count: number) {
  const world = cam.world
  for (let k = 0; k < 3; k++) {
    forward[k] = -world[8 + k]!
    right[k] = world[k]!
    up[k] = world[4 + k]!
  }
  for (let k = 0; k < count; k++) {
    const { cascade, toLight } = found[k]!
    slice.near = cascade.near / CM
    slice.far = cascade.far / CM
    slice.centre = cascade.centre / CM
    slice.radius = cascade.radius / CM
    const listing = listed[k]!
    listing.toLight = toLight
    sliceBounds(slice, toLight, listing.bounds)
  }
  volume.count = count
  return volume
}

/** `prepared` written as this image's run of `count` suns: the stamp, the encoder, the suns, the traced image's factor and size, the window, the view's axis and its groups. */
export function prepareRun(
  prepared: PreparedField,
  encoder: GPUCommandEncoder,
  rt: WebgpuPagesRuntime,
  shadows: ShadowValues,
  count: number,
) {
  const window = rt.gpu.targetSize
  const factor = shadows.distanceFieldShadowFullResolution ? 1 : 2
  prepared.frame = rt.run.frame
  for (let k = 0; k < stamp.length; k++) prepared.stamp[k] = stamp[k]!
  prepared.encoder = encoder
  copySuns(prepared.suns, found, count)
  prepared.count = count
  prepared.factor = factor
  prepared.window[0] = window[0]
  prepared.window[1] = window[1]
  prepared.low[0] = ceilDiv(window[0], factor)
  prepared.low[1] = ceilDiv(window[1], factor)
  for (let k = 0; k < 3; k++) prepared.forward[k] = forward[k]
}

/** Whether `prepared` holds the lists of this image's run, its first `count` suns (`sameRun` of the stamp and the suns `cascadeRun` wrote). */
export const preparedAsRun = (prepared: PreparedField, count: number) =>
  sameRun(prepared, stamp, found, count)
