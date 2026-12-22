import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { drawBlendRuns, type BlendRuns } from '../../../../blend/draw.ts'
import { blendItemsGroup } from '../../../../blend/itemsGroup.ts'
import { waterWanted } from '../../../water/engine.ts'
import { frameRecord } from '../../../../frame/frameRecord.ts'
import { createWebgpuBindIdentity } from '../../../../gpu/bind/bindIdentity.ts'
import { resourceEntry } from '../../../../gpu/bind/liveEntries.ts'
import type { ComputeRun } from '../../../../gpu/core/lazyComputePass.ts'
import { programSwapped } from '../../../../lighting/deferred/compileLedger.ts'
import { PAGED_SHADOW_PIXELS_SPECS } from '../../../../lighting/shadows/pagedShadow/markingWgsl.ts'
import {
  pagedShadowFrameSetHeld,
  pagedShadowPerFrameSet,
  pagedShadowSpecGroup,
  type PagedShadowResources,
} from '../../../../lighting/shadows/pagedShadow/resources.ts'
import { marksTranslucentPages } from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowGates.ts'
import {
  markingLightEntries,
  type PagedShadowMarking,
  type PagedShadowMarkingFrame,
  type PagedShadowMarkingView,
} from '../markingPass.ts'
import { PAGED_SHADOW_DEFAULT_SHADOWS } from '../../../../lighting/shadows/pagedShadow/mapSettings.ts'
import {
  LAYER_MARKS_LABEL,
  layerMarksLightsLayout,
  layerMarksStage,
  layerMarksTablesLayout,
  marksFromView,
} from './layerMarksStage.ts'
import { LAYER_MARKS_DEPTH_BINDING, LAYER_MARKS_GROUP } from './layerMarksWgsl.ts'

/** What the layers' marks keep beside a marking: the view of the frame its lights' group names, that group and the tables' of each frame set. */
function keep(params: GPUBuffer) {
  const state = {
    view: undefined as PagedShadowMarkingView | undefined,
    lights: undefined as GPUBindGroup | undefined,
    bound: createWebgpuBindIdentity(),
    tables: pagedShadowFrameSetHeld<GPUBindGroup>(),
  }
  state.bound.entries[0] = [
    resourceEntry(LAYER_MARKS_DEPTH_BINDING, () => state.view?.depth),
    ...markingLightEntries(
      () => state.view,
      () => params,
    ),
  ]
  return state
}
const kept = new WeakMap<PagedShadowMarking, ReturnType<typeof keep>>()

const tablesGroup = (res: PagedShadowResources, device: GPUDevice) =>
  pagedShadowSpecGroup(
    device,
    layerMarksTablesLayout(device),
    res,
    PAGED_SHADOW_PIXELS_SPECS,
    LAYER_MARKS_LABEL,
  )

/** The group of the depth and the lights of the view `state` holds, made again when one of them moved. */
function lightsGroup(device: GPUDevice, state: ReturnType<typeof keep>) {
  const layout = layerMarksLightsLayout(device)
  if (state.bound.entriesMoved(layout)) state.lights = undefined
  return (state.lights ??= device.createBindGroup({
    label: LAYER_MARKS_LABEL,
    layout,
    entries: state.bound.entries[0],
  }))
}

/** The pass's descriptor and what its runs are drawn with, rewritten by each image: no colour, the depth read. */
const DEPTH = { view: undefined as unknown as GPUTextureView, depthReadOnly: true }
const PASS: GPURenderPassDescriptor = frameRecord({
  label: LAYER_MARKS_LABEL,
  colorAttachments: [],
  depthStencilAttachment: DEPTH,
})
const RUNS: BlendRuns = frameRecord({ reflected: false, water: undefined, group: undefined })

/**
 * THE LAYERS' MARK OF THE SHADOW PAGES: every blended surface and the thin water of the image drawn once more, into no colour and no depth, each fragment the opaque
 * surfaces do not hide marking the pages its own lighting reads (`layerMarksWgsl.ts`). Encoded into the marking's run `steps`, after the marks
 * from the pixels or the froxels and before the pages are allocated, over the parameters `marking` wrote for the frame. Every layer is
 * drawn, not the nearest alone, whatever its opacity and whatever the project's quality.
 *
 * Nothing is encoded without a layer prepared this image, without a page they read marked (`marksTranslucentPages`), nor for maps not
 * marked from the view (`marksFromView`). The stage is compiled before the programs in place need it (`layerMarksReady`, `layerMarksCompiles`);
 * one a setting comes to ask is swapped in, no image held after the session's first. Returns the draws encoded.
 */
export function encodeLayerMarks(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  steps: ComputeRun,
  res: PagedShadowResources,
  marking: PagedShadowMarking,
  frame: PagedShadowMarkingFrame,
) {
  const { blendState, run, gpu } = rt,
    source = rt.vis.blendPipelines?.layerMarks
  if (!source || !frame.view || blendState.preparedFrame !== run.frame) return 0
  if (!blendState.runCount || !blendState.argsBuffer) return 0
  if (!marksFromView(frame.settings ?? PAGED_SHADOW_DEFAULT_SHADOWS) || !marksTranslucentPages(rt))
    return 0
  const stage = layerMarksStage(device, source, res.layout, !!frame.throttled)
  if (!programSwapped(device, stage, run.gate)) return 0
  let state = kept.get(marking)
  if (!state) kept.set(marking, (state = keep(marking.params)))
  state.view = frame.view
  DEPTH.view = frame.view.depth
  RUNS.water = waterWanted(rt) ? 'with' : undefined
  RUNS.group = blendItemsGroup(rt, device)
  const pass = steps.apart().beginRenderPass(PASS)
  pass.setViewport(0, 0, gpu.targetSize[0], gpu.targetSize[1], 0, 1)
  pass.setBindGroup(
    LAYER_MARKS_GROUP,
    pagedShadowPerFrameSet(state.tables, res, tablesGroup, device),
  )
  pass.setBindGroup(LAYER_MARKS_GROUP + 1, lightsGroup(device, state))
  const encoded = drawBlendRuns(rt, device, pass, stage, RUNS)
  pass.end()
  run.gpuDrawCalls += encoded
  return encoded
}
