import { ceilDiv } from '../../../../../../math/src/scalar/integers.ts'
import type { ShadowValues } from '../../../../../../sdk-core/src/contracts/shadowOptions.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { skyLightReadOf } from '../../../../frame/render/skyLightState.ts'
import { startedComputeStage } from '../../../../gpu/core/computeStages.ts'
import { programSwapped } from '../../../../lighting/deferred/compileLedger.ts'
import { reflectionGroup, reflectionLightView } from '../../../../lighting/rays/view/group.ts'
import { reflectionLayout } from '../../../../lighting/rays/view/layouts.ts'
import { encodeMeshShadow } from '../../../../lighting/surfaceAtlas/lighting/meshShadow.ts'
import { waterWantsField } from './fieldShadowWaterNeed.ts'
import type { PagedShadowFrame } from '../../pagedShadow/frame/pagedShadowProject.ts'
import type { FieldWaterSource } from './fieldShadowWater.ts'
import { writeParams, type CascadeSun } from './fieldCascadeSuns.ts'
import { cascadeRun, listRun, preparedAsRun, prepareRun } from './fieldRun.ts'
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
  type FieldShadowSource,
} from './fieldShadowWgsl.ts'

const TRACE_LABEL = `${LABEL} trace`
const UPSAMPLE_LABEL = `${LABEL} upsample`
const TRACE_PASS: GPUComputePassDescriptor = { label: TRACE_LABEL }
const UPSAMPLE_PASS: GPUComputePassDescriptor = { label: UPSAMPLE_LABEL }
const LISTS_LABEL = `${LABEL} lists`

/** @internal Whether the trace's and the upsample's stages of the device, started once (`startStages`), are compiled, each swapped
 *  in while it is not (`programSwapped`): asked for the session's first image, which waits for them, started after it, no frame held —
 *  the image drawn without the cascade until both land —, a page's read waiting for them and their landing drawing a view at rest
 *  again. Both followed, whatever the first answers; compiled, only read. */
export function stagesOf(kit: FieldKit, device: GPUDevice, rt: WebgpuPagesRuntime) {
  if (!kit.trace || !kit.upsample) startStages(kit, device, rt)
  const { gate } = rt.run,
    trace = programSwapped(device, kit.trace!, gate)
  return programSwapped(device, kit.upsample!, gate) && trace
}

/** The trace's and the upsample's stages over `source` started on the device, once, off the frame (`stagesOf`, the water's
 *  `forwardFieldSun`). A function of its own: the closure that tells a refusal reads `rt`, which would put it in a context its
 *  callers made at every image. */
export function startStages(
  kit: FieldKit,
  device: GPUDevice,
  rt: WebgpuPagesRuntime,
  source: FieldShadowSource = 'scene',
) {
  const water = source === 'water',
    of = water ? ' water' : ''
  const refused = (error: unknown) =>
    rt.diag.engineDiagnostic(
      water ? 'field-shadow-water' : 'field-shadow-cascade',
      String(error),
      {},
    )
  kit[water ? 'traceWater' : 'trace'] ??= startedComputeStage(
    device,
    [water ? kit.traceWaterGroup : kit.traceGroup, reflectionLayout(device), kit.lists],
    fieldShadowTraceProgram(source),
    FIELD_SHADOW_TRACE_ENTRY,
    `${TRACE_LABEL}${of}`,
    refused,
  )
  kit[water ? 'upsampleWater' : 'upsample'] ??= startedComputeStage(
    device,
    [water ? kit.upsampleWaterGroup : kit.upsampleGroup, reflectionLayout(device)],
    fieldShadowUpsampleProgram(source),
    FIELD_SHADOW_UPSAMPLE_ENTRY,
    `${UPSAMPLE_LABEL}${of}`,
    refused,
  )
}

/**
 * THE SUNS' DISTANCE-FIELD CASCADE ON THE VIEW, while the shadows are classic (`shadowVirtualEnable` off): for each sun of the frame (the first four) that has one
 * (`fieldCascade`), the meshes are culled to the slice of the view's frustum the cascade spans and listed by tile across the sun (the passes of the imprints' lists,
 * `encodeMeshShadow`), a ray from each pixel (at `1 / factor` of the image's size, `fieldShadowFullResolution`) is walked through its tile's meshes
 * (`fieldShadowTrace`), and the traced image is upsampled and laid into the sun's layer of `sunMask` by the minimum (`fieldShadowUpsample`). Nothing where the
 * switches are off, the scene has no mesh with a field, the view is orthographic or a stage is still compiling. What a run works with is written in place,
 * the view's or this module's: the image's run is one record (`PreparedField`), its groups and passes held.
 *
 * `maskHeld`: the image holds the projection's mask (`pagedShadowProject.ts`), so the mask is not written again; the lists and the run the water's kernels trace are made
 * again for the image, while the water asks for them.
 */
export function encodeFieldShadowSuns(
  frame: PagedShadowFrame,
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
  if (maskHeld && preparedSubmitted(prepared) && preparedAsRun(prepared, count)) {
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
function wantedCascadeSuns(frame: PagedShadowFrame, shadows: ShadowValues, suns: number) {
  const objects = frame.rt.distanceFields?.scene?.meshes
  const wanted =
    !shadows.shadowVirtualEnable &&
    shadows.fieldShadowing &&
    shadows.fieldShadowQuality > 0 &&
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
