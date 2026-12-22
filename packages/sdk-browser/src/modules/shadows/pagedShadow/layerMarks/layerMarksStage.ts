import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { radianceMarkBlendLayout, stageOfCulls } from '../../../../blend/radianceMarkStage.ts'
import {
  stageDescriptors,
  type FrontStagePipelines,
  type LayerMarkSource,
} from '../../../../blend/stagePipelines.ts'
import { computeTextureEntry } from '../../../../gpu/core/computeBindings.ts'
import { oncePerDevice } from '../../../../gpu/core/oncePerDevice.ts'
import { PAGED_SHADOW_PIXELS_SPECS } from '../../../../lighting/shadows/pagedShadow/markingWgsl.ts'
import { pagedShadowBindGroupLayoutEntries } from '../../../../lighting/shadows/pagedShadow/resources.ts'
import type { PagedShadowLayout } from '../../../../lighting/shadows/pagedShadow/layout.ts'
import { pagedShadowThrottled } from '../../../../lighting/shadows/pagedShadow/throttleRules.ts'
import { planMapSettings } from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowMapSettings.ts'
import { readsTranslucentLocals } from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowGates.ts'
import type { ShadowValues } from '../../../../../../sdk-core/src/contracts/shadowOptions.ts'
import { PAGED_SHADOW_PASS_PREFIX } from '../../../../diagnostic/time/stage/passLabels.ts'
import { markingLightsLayout, viewMarking } from '../markingPass.ts'
import { LAYER_MARKS_DEPTH_BINDING, layerMarksShader } from './layerMarksWgsl.ts'

/** The label of the pass, its groups and its stage. */
export const LAYER_MARKS_LABEL = `${PAGED_SHADOW_PASS_PREFIX}markLayers`

/** The layout of the tables the marks write, once a device. With the items' group and the lights', the fragment stage holds eight storage
 *  buffers — two of the items, three tables, three of the lights —, what WebGPU grants a stage at least. */
export const layerMarksTablesLayout = oncePerDevice((device) =>
  device.createBindGroupLayout({
    label: LAYER_MARKS_LABEL,
    entries: pagedShadowBindGroupLayoutEntries(PAGED_SHADOW_PIXELS_SPECS, GPUShaderStage.FRAGMENT),
  }),
)

/** The layout of the opaque depth and of the lights the marks walk, once a device. */
export const layerMarksLightsLayout = oncePerDevice((device) =>
  device.createBindGroupLayout({
    label: LAYER_MARKS_LABEL,
    entries: [
      computeTextureEntry(LAYER_MARKS_DEPTH_BINDING, 'depth', '2d', GPUShaderStage.FRAGMENT),
      ...markingLightsLayout(GPUShaderStage.FRAGMENT),
    ],
  }),
)

/** The stages made for the blend programs of one source: by the module's text, which two layouts of the maps may share, and by layout, plain
 *  then throttled, so that a frame builds no text. */
interface SourceStages {
  byCode: Map<string, FrontStagePipelines>
  byLayout: WeakMap<PagedShadowLayout, (FrontStagePipelines | undefined)[]>
}
const stagesOf = new WeakMap<LayerMarkSource, SourceStages>()

function makeStage(
  device: GPUDevice,
  source: LayerMarkSource,
  layout: PagedShadowLayout,
  throttled: boolean,
  { byCode }: SourceStages,
) {
  const code = layerMarksShader(source, layout, throttled)
  let stage = byCode.get(code)
  if (!stage) {
    stage = stageOfCulls(
      device,
      () => {
        const module = device.createShaderModule({ label: LAYER_MARKS_LABEL, code })
        return stageDescriptors(
          device,
          module,
          radianceMarkBlendLayout(device),
          { module, entryPoint: 'fsLayerMarks', targets: [] },
          false,
          [layerMarksTablesLayout(device), layerMarksLightsLayout(device)],
        )
      },
      LAYER_MARKS_LABEL,
    )
    byCode.set(code, stage)
  }
  return stage
}

/** The layers' mark stage of the blend programs of `source` over the tables of `layout`, `throttled` where the compute throttle runs: made
 *  once, nothing compiled before it is asked. */
export function layerMarksStage(
  device: GPUDevice,
  source: LayerMarkSource,
  layout: PagedShadowLayout,
  throttled: boolean,
) {
  let held = stagesOf.get(source)
  if (!held) stagesOf.set(source, (held = { byCode: new Map(), byLayout: new WeakMap() }))
  let stages = held.byLayout.get(layout)
  if (!stages) held.byLayout.set(layout, (stages = []))
  return (stages[+throttled] ??= makeStage(device, source, layout, throttled, held))
}

/** Whether the maps under `shadows` take their pages from what the view sees, its layers with it: not the classic maps, which ask every
 *  page they draw, nor where the pixels mark none. */
export function marksFromView(shadows: ShadowValues) {
  const marking = viewMarking(shadows)
  return marking === 'pixels' || marking === 'froxels'
}

/** Whether a light the layers read the shadow of casts, or none casts yet: the first to cast finds the stage made. */
const mayReadShadows = (rt: WebgpuPagesRuntime) =>
  rt.lights.store.shadowedSuns > 0 ||
  rt.lights.store.shadowedLocals === 0 ||
  readsTranslucentLocals(rt)

/** What the layers' mark needs before any stage of it is made: the blend programs' source, where the maps under `shadows` are marked from
 *  the view and a light the layers read may cast. */
const wantedSource = (rt: WebgpuPagesRuntime, shadows: ShadowValues) =>
  marksFromView(shadows) && mayReadShadows(rt) ? rt.vis.blendPipelines?.layerMarks : undefined

/** The compiles of the layers' mark over `layout` under `shadows` not compiled yet, beside the maps' own: at the preparation, for a set about
 *  to replace the one held and, with `joining`, for layers about to join. None in a scene without a layer. A refusal leaves the mark asked at its
 *  first image. */
export function layerMarksCompiles(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  layout: PagedShadowLayout,
  shadows: ShadowValues,
  joining = false,
): Promise<undefined>[] {
  const source = wantedSource(rt, shadows)
  if (!source || !(joining || rt.blendState.blendGpu.length)) return []
  return (pagedShadowThrottled(shadows) ? [false, true] : [false])
    .map((throttled) => layerMarksStage(device, source, layout, throttled))
    .filter((stage) => !stage.ready)
    .map((stage) =>
      stage.prepare().then(
        () => undefined,
        () => undefined,
      ),
    )
}

/** The compiles of the layers' mark for blended layers about to join the image, over the set of maps held: awaited before they join, so the
 *  image they join in marks their pages. */
export function joiningLayerMarks(rt: WebgpuPagesRuntime) {
  const { device } = rt.gpu,
    layout = rt.lights.pagedShadow?.res.layout
  return device && layout
    ? Promise.all(layerMarksCompiles(rt, device, layout, planMapSettings(rt).shadows, true))
    : undefined
}

/** By each frame entry (`startProgramsAhead`): the layers' mark over the set of maps held started, no frame waiting for it, so that the
 *  image a light comes to cast in finds it made. */
export function startLayerMarks(rt: WebgpuPagesRuntime) {
  const { device } = rt.gpu,
    layout = rt.lights.pagedShadow?.res.layout
  if (!device || !layout || !rt.blendState.blendGpu.length) return
  const { shadows } = planMapSettings(rt),
    source = wantedSource(rt, shadows)
  if (!source) return
  layerMarksStage(device, source, layout, false).start()
  if (pagedShadowThrottled(shadows)) layerMarksStage(device, source, layout, true).start()
}
