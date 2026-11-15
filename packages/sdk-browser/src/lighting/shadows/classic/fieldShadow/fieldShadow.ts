import { perspectiveSlope } from '../../../../../../math/src/projection/camera.ts'
import { ceilDiv } from '../../../../../../math/src/scalar/integers.ts'
import type { ShadowValues } from '../../../../../../sdk-core/src/contracts/shadowOptions.ts'
import { CENTIMETRES_PER_METRE as CM } from '../../../../../../sdk-core/src/page/format.ts'
import type { EngineCamera } from '../../../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { skyLightReadOf } from '../../../../frame/render/skyLightState.ts'
import { askedComputeStage } from '../../../../gpu/core/computeStages.ts'
import {
  createVolumeBounds,
  sliceBounds,
  type FrustumSlice,
  type VolumeBounds,
} from '../../../distanceField/shadow/bounds.ts'
import { DFSH_MAX_LIGHTS } from '../../../distanceField/shadow/layout.ts'
import { reflectionGroup, reflectionLightView } from '../../../reflections/group.ts'
import { reflectionLayout } from '../../../reflections/reflectionPipelines.ts'
import { encodeMeshShadow } from '../../../surfaceCache/lighting/meshShadow.ts'
import { waterWantsField } from './fieldShadowWaterNeed.ts'
import type { VsmFrame } from '../../vsm/frame/vsmProject.ts'
import type { Written } from '../cascadeSplits.ts'
import type { FieldWaterSource } from './fieldShadowWater.ts'
import {
  cascadeSuns,
  copySuns,
  createCascadeSuns,
  sameRun,
  writeParams,
  type CascadeSun,
} from './fieldCascadeSuns.ts'
import {
  bindField,
  createPreparedField,
  FIELD_SHADOW_LABEL as LABEL,
  kitOf,
  NO_RAY_BIAS,
  fieldViewOf,
  preparedSubmitted,
  tracedImage,
  type FieldKit,
  type FieldView,
  type PreparedField,
} from './fieldShadowKit.ts'
import {
  FIELD_SHADOW_GROUP,
  FIELD_SHADOW_LISTS_GROUP,
  FIELD_SHADOW_TRACE_ENTRY,
  FIELD_SHADOW_UPSAMPLE_ENTRY,
  fieldShadowTraceProgram,
  fieldShadowUpsampleProgram,
} from './fieldShadowWgsl.ts'
import { frameRecord } from '../../../../frame/frameRecord.ts'

const TRACE_LABEL = `${LABEL} trace`
const UPSAMPLE_LABEL = `${LABEL} upsample`
const TRACE_PASS: GPUComputePassDescriptor = { label: TRACE_LABEL }
const UPSAMPLE_PASS: GPUComputePassDescriptor = { label: UPSAMPLE_LABEL }
const LISTS_LABEL = `${LABEL} lists`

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

/** @internal The frame's suns that have the cascade, written into the run's records, and the stamp of the lists: how many. Asked at each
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

/** @internal The first `count` suns of the run as the lists are made for them: each one's direction and the bounds of the slice of `cam`'s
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

/** @internal The trace's and the upsample's stages of the device, asked once, off the frame (`askStages`); none while either compiles. */
export function stagesOf(kit: FieldKit, device: GPUDevice, rt: WebgpuPagesRuntime) {
  if (!kit.trace || !kit.upsample) askStages(kit, device, rt)
  return kit.trace!.get() && kit.upsample!.get()
}

/** The trace's and the upsample's stages asked of the device (`stagesOf`). A function of its own: the closure that tells a refusal
 *  reads `rt`, which would put it in a context `stagesOf` made at every image. */
function askStages(kit: FieldKit, device: GPUDevice, rt: WebgpuPagesRuntime) {
  const refused = (error: unknown) =>
    rt.diag.engineDiagnostic('field-shadow-cascade', String(error), {})
  kit.trace ??= askedComputeStage(
    device,
    [kit.traceGroup, reflectionLayout(device), kit.lists],
    fieldShadowTraceProgram(),
    FIELD_SHADOW_TRACE_ENTRY,
    TRACE_LABEL,
    refused,
  )
  kit.upsample ??= askedComputeStage(
    device,
    [kit.upsampleGroup, reflectionLayout(device)],
    fieldShadowUpsampleProgram(),
    FIELD_SHADOW_UPSAMPLE_ENTRY,
    UPSAMPLE_LABEL,
    refused,
  )
}

/** `prepared` written as this image's run of `count` suns: the stamp, the encoder, the suns, the traced image's factor and size, the window, the view's axis and its groups. */
function prepareRun(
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

/**
 * THE SUNS' DISTANCE-FIELD CASCADE ON THE VIEW, while the shadows are classic (`shadowVirtualEnable` off): for each sun of the frame (the first four) that has one
 * (`fieldCascade`), the meshes are culled to the slice of the view's frustum the cascade spans and listed by tile across the sun (the passes of the cards' lists,
 * `encodeMeshShadow`), a ray from each pixel (at `1 / factor` of the image's size, `distanceFieldShadowFullResolution`) is walked through its tile's meshes
 * (`fieldShadowTrace`), and the traced image is upsampled and laid into the sun's layer of `sunMask` by the minimum (`fieldShadowUpsample`). Nothing where the
 * switches are off, the scene has no mesh with a field, the view is orthographic or a stage is still compiling. What a run works with is written in place,
 * the view's or this module's: the image's run is one record (`PreparedField`), its groups and passes held.
 *
 * `maskHeld`: the image holds the projection's mask (`vsmProject.ts`), so the mask is not written again; the lists and the run the water's kernels trace are made
 * again for the image, while the water asks for them.
 */
export function encodeFieldShadowSuns(
  frame: VsmFrame,
  encoder: GPUCommandEncoder,
  shadows: ShadowValues,
  suns: number,
  sunMask: GPUTextureView,
  maskHeld = false,
) {
  const { rt, device, cam } = frame
  const kit = kitOf(device)
  // A held mask needs the cascade only for the water, whose need is known now (it does not depend on a view the cascade already made).
  if (maskHeld && !waterWantsField(rt)) return
  const hiz = rt.vis.gpuHiz?.depth()
  const lightView = reflectionLightView(rt)
  const count = wantedCascadeSuns(frame, shadows, suns)
  // An image without a cascade keeps the view's lists: `idleFieldShadow` lets them go after its delay.
  if (!count || !hiz || !lightView || !rt.gpu.reflection) return
  const mine = fieldViewOf(rt.gpu, device)
  mine.lastRun = rt.run.frame
  const view = reflectionGroup(rt.gpu.reflection, hiz, lightView, skyLightReadOf(rt))
  const prepared = (mine.prepared ??= createPreparedField())
  // A held image keeps the lists a submitted image made (the view, the suns and the cascade are those of that image) while the fields they were made of are the same: the water's kernels read them again.
  if (maskHeld && preparedSubmitted(prepared) && sameRun(prepared, stamp, found, count)) {
    prepared.frame = rt.run.frame
    prepared.view = view
    return
  }
  const run = listRun(cam, count)
  run.eye = cam.eye
  const lists = encodeMeshShadow(mine.state, rt, device, encoder, NO_RAY_BIAS, run)
  if (!lists || !stagesOf(kit, device, rt)) return
  prepareRun(prepared, encoder, rt, shadows, count)
  prepared.view = view
  // The water's kernels, later in this image, trace the same lists on the water's depth.
  prepared.lists = mine.runs.groups.lists(
    device,
    kit.lists,
    lists.identity,
    lists.entries,
    LISTS_LABEL,
  )
  if (!maskHeld) encodeSunRuns(kit, mine, encoder, prepared, sunMask)
}

/** How many of the frame's first `suns` suns the cascade runs for (`cascadeRun`): none where the shadows are virtual, the field's
 *  shadowing is off, the view is orthographic or the scene has no mesh with a field. */
function wantedCascadeSuns(frame: VsmFrame, shadows: ShadowValues, suns: number) {
  const objects = frame.rt.distanceFields?.scene?.meshes
  const wanted =
    !shadows.shadowVirtualEnable &&
    shadows.distanceFieldShadowing &&
    shadows.distanceFieldShadowQuality > 0 &&
    frame.cam.perspective !== 0 &&
    !!objects &&
    objects.generation > 0 &&
    objects.count > 0
  return wanted ? cascadeRun(frame, shadows, suns, objects) : 0
}

/** Each sun of the run `prepared` traced and upsampled into its layer of `sunMask`, on `encoder`. */
function encodeSunRuns(
  kit: FieldKit,
  mine: FieldView,
  encoder: GPUCommandEncoder,
  prepared: PreparedField,
  sunMask: GPUTextureView,
) {
  const { device } = mine
  const trace = kit.trace!.get()!,
    upsample = kit.upsample!.get()!
  const factors = tracedImage(mine, prepared.low)
  const { window, view } = prepared
  for (let k = 0; k < prepared.count; k++) {
    const entry = prepared.suns[k]!
    const params = encodeTrace(kit, mine, encoder, trace, entry, prepared, factors)
    const bound = bindField(mine.bindings.upsample, params, factors, sunMask, undefined)
    const upsampling = encoder.beginComputePass(UPSAMPLE_PASS)
    upsampling.setPipeline(upsample)
    upsampling.setBindGroup(
      0,
      mine.runs.groups.upsample(device, kit.upsampleGroup, bound.ids, bound.entries),
    )
    upsampling.setBindGroup(1, view)
    upsampling.dispatchWorkgroups(
      ceilDiv(window[0], FIELD_SHADOW_GROUP),
      ceilDiv(window[1], FIELD_SHADOW_GROUP),
      1,
    )
    upsampling.end()
  }
}

/**
 * Traces sun `entry` of the run `run` over the image on `encoder`: writes its uniform, at the layer `layer` (its own by default), and dispatches the trace
 * into `factors`, on the view's held group of the trace (the uniform and the traced image, and the depth and the list of tiles the trace reads when it is
 * the `water`'s, which it is dispatched over), the run's view and lists. Returns the uniform, which the upsample binds too.
 */
export function encodeTrace(
  kit: FieldKit,
  mine: FieldView,
  encoder: GPUCommandEncoder,
  pipeline: GPUComputePipeline,
  entry: CascadeSun,
  run: PreparedField,
  factors: GPUTextureView,
  water?: FieldWaterSource,
  layer = entry.layer,
) {
  writeParams(kit, entry, run, layer)
  const { device } = mine
  const params = mine.runs.uniforms.next(device, encoder).buffer
  device.queue.writeBuffer(params, 0, kit.words)
  const pass = encoder.beginComputePass(TRACE_PASS)
  pass.setPipeline(pipeline)
  const bound = bindField(
    water ? mine.bindings.traceWater : mine.bindings.trace,
    params,
    factors,
    undefined,
    water,
  )
  const cache = water ? mine.runs.groups.traceWater : mine.runs.groups.trace
  const layout = water ? kit.traceWaterGroup : kit.traceGroup
  pass.setBindGroup(0, cache(device, layout, bound.ids, bound.entries))
  pass.setBindGroup(1, run.view)
  pass.setBindGroup(FIELD_SHADOW_LISTS_GROUP, run.lists)
  if (water) pass.dispatchWorkgroupsIndirect(water.dispatch, 0)
  else
    pass.dispatchWorkgroups(
      ceilDiv(run.low[0], FIELD_SHADOW_GROUP),
      ceilDiv(run.low[1], FIELD_SHADOW_GROUP),
      1,
    )
  pass.end()
  return params
}
