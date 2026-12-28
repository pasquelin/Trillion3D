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
import {
  pagedShadowCountsClusters,
  pagedShadowThrottled,
} from '../../../../lighting/shadows/pagedShadow/throttleRules.ts'
import { programSwapped } from '../../../../lighting/deferred/compileLedger.ts'
import { planMapSettings } from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowMapSettings.ts'
import type { ShadowValues } from '../../../../../../sdk-core/src/contracts/shadowOptions.ts'
import { PAGED_SHADOW_PASS_PREFIX } from '../../../../diagnostic/time/stage/passLabels.ts'
import { LAYER_CELLS_FORMAT, markingLightsLayout, viewMarking } from '../markingPass.ts'
import { heldPagesPipe } from './heldPagesWgsl.ts'
import { LAYER_MARKS_DEPTH_BINDING, layerMarksShader } from './layerMarksWgsl.ts'

/** The label of the pass, its groups and its stage. */
export const LAYER_MARKS_LABEL = `${PAGED_SHADOW_PASS_PREFIX}markLayers`

/** The one attachment of the pass, which WebGPU asks of any: a byte a cell, never written, cleared and let go within the pass. */
const LAYER_MARKS_TARGET: GPUColorTargetState = { format: LAYER_CELLS_FORMAT, writeMask: 0 }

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

/** The stages a device holds by their module's text, one for every source and layout that make the same text — the blend programs built again
 *  over the same surfaces compile none —, each while a source holds it: a text no program in place draws goes with it. */
const stagesByText = oncePerDevice(() => new Map<string, WeakRef<FrontStagePipelines>>())

/** The stages of a source by layout, plain then throttled, so that a frame builds no text. */
type LayoutStages = WeakMap<PagedShadowLayout, (FrontStagePipelines | undefined)[]>
const stagesOf = new WeakMap<LayerMarkSource, LayoutStages>()

function makeStage(
  device: GPUDevice,
  source: LayerMarkSource,
  layout: PagedShadowLayout,
  throttled: boolean,
) {
  const code = layerMarksShader(source, layout, throttled)
  const byText = stagesByText(device)
  const held = byText.get(code)?.deref()
  if (held) return held
  for (const [text, stage] of byText) if (!stage.deref()) byText.delete(text)
  const stage = stageOfCulls(
    device,
    () => {
      const module = device.createShaderModule({ label: LAYER_MARKS_LABEL, code })
      return stageDescriptors(
        device,
        module,
        radianceMarkBlendLayout(device),
        { module, entryPoint: 'fsLayerMarks', targets: [LAYER_MARKS_TARGET] },
        false,
        [layerMarksTablesLayout(device), layerMarksLightsLayout(device)],
      ).map((descriptor) => ({ ...descriptor, depthStencil: undefined }))
    },
    LAYER_MARKS_LABEL,
  )
  byText.set(code, new WeakRef(stage))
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
  if (!held) stagesOf.set(source, (held = new WeakMap()))
  let stages = held.get(layout)
  if (!stages) held.set(layout, (stages = []))
  return (stages[+throttled] ??= makeStage(device, source, layout, throttled))
}

/** Whether the maps under `shadows` take their pages from what the view sees, its layers with it: not the classic maps, which ask every
 *  page they draw, nor where the pixels mark none. */
export function marksFromView(shadows: ShadowValues) {
  const marking = viewMarking(shadows)
  return marking === 'pixels' || marking === 'froxels'
}

/** Whether an image under `shadows` may run the compute throttle (`throttleOn`): the settings ask it, or it counts the clusters. */
const mayThrottle = (rt: WebgpuPagesRuntime, shadows: ShadowValues) =>
  pagedShadowThrottled(shadows) || pagedShadowCountsClusters(rt, shadows)

/** The source of the blend programs in place, where a layer is held or the scene declares one whose pages have not joined yet: none in a scene
 *  without one. */
export const sourceInPlace = ({ blendState, vis }: WebgpuPagesRuntime) =>
  blendState.blendGpu.length || vis.shadeCensus?.blendedSurfaces.length
    ? vis.blendPipelines?.layerMarks
    : undefined

/** The compiles of the layers' mark of `source`, and of the hold of its pages (`heldPagesPipe`), over `layout` under `shadows` not compiled yet, beside the maps' own: at the preparation, and
 *  for a set about to replace the one held. None for maps not marked from the view. Whatever light casts: the first whose shadow the layers
 *  read finds the stage made. A refusal leaves the layers unmarked, and its retry is waited for by none. */
export function layerMarksCompiles(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  layout: PagedShadowLayout,
  shadows: ShadowValues,
  source = sourceInPlace(rt),
): Promise<undefined>[] {
  if (!source || !marksFromView(shadows)) return []
  const stages = (mayThrottle(rt, shadows) ? [false, true] : [false]).map((throttled) =>
    layerMarksStage(device, source, layout, throttled),
  )
  return [...stages, heldPagesPipe(device, layout).prepared]
    .filter((stage) => {
      stage.start()
      return stage.pending
    })
    .map((stage) =>
      stage.prepare().then(
        () => undefined,
        () => undefined,
      ),
    )
}

/** The layers' mark of `source` compiled over the set of maps held, the one that replaced it meanwhile included: awaited before blend
 *  programs built again take the place of those that draw (`buildBlendPipelines`, the feedback variant) and before layers join
 *  (`prepareJoiningStages`), so that their first image marks their pages. No image waits: the programs in place draw, and mark, meanwhile. */
export async function layerMarksReady(
  rt: WebgpuPagesRuntime,
  source = rt.vis.blendPipelines?.layerMarks,
) {
  const { device } = rt.gpu
  let over: PagedShadowLayout | undefined
  for (;;) {
    const layout = rt.lights.pagedShadow?.res.layout
    if (!device || !source || !layout || layout === over) return
    over = layout
    await Promise.all(layerMarksCompiles(rt, device, layout, planMapSettings(rt).shadows, source))
  }
}

/** By each frame entry (`startProgramsAhead`): the layers' mark over the set of maps held and the hold of its pages started, no frame waiting for it, so that the
 *  image a light comes to cast in finds it made. */
export function startLayerMarks(rt: WebgpuPagesRuntime) {
  const { device } = rt.gpu,
    source = sourceInPlace(rt)
  // No layer held: the maps are not even read, which a capture may enter with no plan of.
  if (!device || !source) return
  const layout = rt.lights.pagedShadow?.res.layout
  if (!layout) return
  const { shadows } = planMapSettings(rt)
  if (!marksFromView(shadows)) return
  layerMarksStage(device, source, layout, false).start()
  heldPagesPipe(device, layout).prepared.start()
  if (mayThrottle(rt, shadows)) layerMarksStage(device, source, layout, true).start()
}

/** Whether the layers' mark lets the throttle run over `layout` (`throttleOn`): its throttled stage compiled, or refused; one that compiles is
 *  swapped in, the image unthrottled meanwhile and its layers marked by the plain stage. */
export function layerMarksThrottled(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  layout: PagedShadowLayout,
  shadows: ShadowValues,
) {
  const source = sourceInPlace(rt)
  if (!source || !marksFromView(shadows)) return true
  const stage = layerMarksStage(device, source, layout, true)
  return programSwapped(device, stage, rt.run.gate) || !stage.pending
}
