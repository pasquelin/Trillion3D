import { startedComputeStage } from '../../../../gpu/core/computeStages.ts'
import { programSwapped } from '../../../../lighting/deferred/compileLedger.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { shiningSunSlot } from '../../../../frame/backend/state/lights.ts'
import { reflectionLayout } from '../../../../lighting/rays/view/layouts.ts'
import { encodeTrace } from './fieldShadow.ts'
import { retire } from '../../../../gpu/core/frameRetire.ts'
import { arrayView } from '../../../../gpu/core/textureViews.ts'
import {
  bindField,
  FIELD_SHADOW_LABEL as LABEL,
  kitOf,
  peekFieldView,
  tracedImage,
  type FieldKit,
  type FieldView,
  type PreparedField,
} from './fieldShadowKit.ts'
import type { CascadeSun } from './fieldCascadeSuns.ts'
import {
  FIELD_SHADOW_TRACE_ENTRY,
  FIELD_SHADOW_UPSAMPLE_ENTRY,
  fieldShadowTraceProgram,
  fieldShadowUpsampleProgram,
} from './fieldShadowWgsl.ts'

const UPSAMPLE_WATER_PASS: GPUComputePassDescriptor = { label: `${LABEL} upsample water` }

/** What the water's sun shadow reads: the water's depth, the list of the tiles that hold water, its count (a uniform) and the indirect dispatch over the list (`modules/water/passes/waterTileWgsl.ts`). */
export interface FieldWaterSource {
  depth: GPUTextureView
  tiles: GPUBuffer
  count: GPUBuffer
  dispatch: GPUBuffer
}

/**
 * THE CLASSIC DISTANCE-FIELD SUN SHADOW ON THE THIN WATER: the cascade the opaque surfaces got this image (`encodeFieldShadowSuns`: the same
 * lists, the same cascade, the same options) traced again from the water's depth over the tiles that hold water, then upsampled over the tiles that hold water alone (the trace and the upsample dispatched indirectly
 * over the list) into a layer a sun of the frame, which the water pass multiplies into its separated sun (`modules/water/passes/waterSunShadow.ts`).
 *
 * The prepared run of this image and its forward sun (`shiningSunSlot`) with the water's two programs compiled — they are started
 * here, off the frame, and swapped in: none is returned while they compile, no frame held after the session's first image — or none: no cascade this image (the shadows are virtual, no field, a sun without one, the lights off).
 */
export function forwardFieldSun(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const kit = kitOf(device),
    mine = peekFieldView(rt.gpu, device),
    prepared = mine?.prepared,
    pagedShadow = rt.lights.pagedShadow
  if (!mine || !prepared || prepared.frame !== rt.run.frame || !pagedShadow?.plan) return undefined
  const entry = forwardEntry(rt, prepared, pagedShadow.plan)
  if (!entry) return undefined
  if (!kit.traceWater || !kit.upsampleWater) startWaterStages(kit, device, rt)
  // Each swapped in while it compiles (`programSwapped`): the water drawn without the cascade until both land.
  const { gate } = rt.run,
    traced = programSwapped(device, kit.traceWater!, gate)
  if (!programSwapped(device, kit.upsampleWater!, gate) || !traced) return undefined
  const trace = kit.traceWater!.get()!,
    upsample = kit.upsampleWater!.get()!
  const sun = (mine.forward ??= { kit, mine, prepared, entry, trace, upsample })
  sun.kit = kit
  sun.prepared = prepared
  sun.entry = entry
  sun.trace = trace
  sun.upsample = upsample
  return sun
}

/** The water's trace and upsample stages of the device, started once, off the frame (`forwardFieldSun`). A function of its own: the
 *  closure that tells a refusal reads `rt`, which would put it in a context `forwardFieldSun` made at every image. */
function startWaterStages(kit: FieldKit, device: GPUDevice, rt: WebgpuPagesRuntime) {
  const refused = (error: unknown) =>
    rt.diag.engineDiagnostic('field-shadow-water', String(error), {})
  kit.traceWater ??= startedComputeStage(
    device,
    [kit.traceWaterGroup, reflectionLayout(device), kit.lists],
    fieldShadowTraceProgram('water'),
    FIELD_SHADOW_TRACE_ENTRY,
    `${LABEL} trace water`,
    refused,
  )
  kit.upsampleWater ??= startedComputeStage(
    device,
    [kit.upsampleWaterGroup, reflectionLayout(device)],
    fieldShadowUpsampleProgram('water'),
    FIELD_SHADOW_UPSAMPLE_ENTRY,
    `${LABEL} upsample water`,
    refused,
  )
}

/** The sun of the run `prepared` the forward pass shades the water with (`shiningSunSlot`), none where the run has none or the lights are off. */
function forwardEntry(
  rt: WebgpuPagesRuntime,
  prepared: PreparedField,
  plan: NonNullable<NonNullable<WebgpuPagesRuntime['lights']['pagedShadow']>['plan']>,
) {
  const { store } = rt.lights
  const slot = shiningSunSlot(rt.lights)
  if (slot < 0) return undefined
  for (let k = 0; k < prepared.count; k++) {
    const entry = prepared.suns[k]!
    if (store.slotOf(plan.projected[entry.layer]!.id) === slot) return entry
  }
  return undefined
}

/** The forward sun's field shadow of this image, resolved once (`forwardFieldSun`), its entry's layer the layer of the water's sun mask it is
 *  laid in: one record a view, written again at each image (`FieldView.forward`). */
export interface ForwardFieldSun {
  kit: FieldKit
  readonly mine: FieldView
  prepared: PreparedField
  entry: CascadeSun
  trace: GPUComputePipeline
  upsample: GPUComputePipeline
}

/** The water's sun mask of `layers` layers at `size`, made again when the size moved. */
function waterMaskOf(
  held: FieldView,
  device: GPUDevice,
  size: readonly [number, number],
  layers: number,
) {
  const { waterMask: mask } = held
  if (
    mask &&
    mask.texture.width === size[0] &&
    mask.texture.height === size[1] &&
    mask.texture.depthOrArrayLayers === layers
  )
    return mask.view
  if (mask) retire(device, mask.texture)
  const texture = device.createTexture({
    label: `${LABEL} water mask`,
    size: [size[0], size[1], layers],
    format: 'r32float',
    usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
  })
  const view = arrayView(texture)
  held.waterMask = { device, texture, view }
  return view
}

/**
 * Traces the forward sun's cascade on the water's depth and upsamples it over the water's tiles on `encoder`, into the layer `layer` of the water's own mask: the layer the water
 * reads its sun at, which is the projection's where that shows the sun too (the two masks are separate textures, so their layers need not agree). Returns the mask, or none
 * where nothing was encoded.
 */
export function encodeFieldWaterSun(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  sun: ForwardFieldSun,
  layer: number,
  source: FieldWaterSource,
) {
  const { kit, mine, prepared } = sun
  const { window, low, view } = prepared
  const factors = tracedImage(mine, low)
  const mask = waterMaskOf(mine, device, window, layer + 1)
  const params = encodeTrace(
    kit,
    mine,
    encoder,
    sun.trace,
    sun.entry,
    prepared,
    factors,
    source,
    layer,
  )
  const bound = bindField(mine.bindings.upsampleWater, params, factors, mask, source)
  const pass = encoder.beginComputePass(UPSAMPLE_WATER_PASS)
  pass.setPipeline(sun.upsample)
  pass.setBindGroup(
    0,
    mine.runs.groups.upsampleWater(device, kit.upsampleWaterGroup, bound.ids, bound.entries),
  )
  pass.setBindGroup(1, view)
  pass.dispatchWorkgroupsIndirect(source.dispatch, 0)
  pass.end()
  return mask
}
