import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { drawBlendRuns, type BlendRuns } from '../../../../blend/draw.ts'
import { blendItemsGroup } from '../../../../blend/itemsGroup.ts'
import type { EnginePagedShadow } from '../frame/enginePagedShadow.ts'
import { waterShown } from '../../../water/engine.ts'
import { createCameraReach } from '../../../../camera/cameraJump.ts'
import type { EngineCamera } from '../../../../camera/engineCamera.ts'
import { followsLast } from '../../../../frame/loop/imageNumber.ts'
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
  markStride,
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

/** The images of one drawing of the layers' marks: it, then those that hold the pages it asked. */
const LAYER_MARKS_IMAGES = 8
/** How far the camera goes from where the marks were drawn, in metres and in degrees of turn, before they are drawn again: past it the view
 *  shows parts of the layers whose pages no mark asked. */
const LAYER_MARKS_METRES = 0.25
const LAYER_MARKS_DEGREES = 2

/** What the layers' marks keep beside a marking: the view of the frame its lights' group names, that group and the tables' of each frame set. */
function keep(params: GPUBuffer) {
  const state = {
    view: undefined as PagedShadowMarkingView | undefined,
    lights: undefined as GPUBindGroup | undefined,
    bound: createWebgpuBindIdentity(),
    tables: pagedShadowFrameSetHeld<GPUBindGroup>(),
    /** The last image that asked the layers' pages, the last that drew their marks, and what the first was drawn for. */
    asked: -1,
    drawn: -1,
    /** Where the camera was when the marks were last drawn. */
    reach: createCameraReach(LAYER_MARKS_METRES, LAYER_MARKS_DEGREES),
    source: undefined as unknown,
    viewKey: undefined as unknown,
    cut: 0,
    runs: 0,
    bias: 0,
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

/** The pass's descriptor and what its runs are drawn with, rewritten by each image: a target nothing is written to nor kept of. */
const CELLS: GPURenderPassColorAttachment = {
  view: undefined as unknown as GPUTextureView,
  loadOp: 'clear',
  storeOp: 'discard',
}
const PASS: GPURenderPassDescriptor = frameRecord({
  label: LAYER_MARKS_LABEL,
  colorAttachments: [CELLS],
})
const RUNS: BlendRuns = frameRecord({ reflected: false, water: undefined, group: undefined })

/** Where the image is drawn along one axis, in cells of `stride` pixels, so that the centre of cell `k` is that of pixel `k × stride`, the
 *  one the marking keeps: its first texel, and its extent for `pixels`. */
const cellsFrom = (stride: number) => 0.5 - 0.5 / stride
/** @internal The viewport of an image of `size` pixels at `stride`. */
export const layerMarksViewport = (
  size: ArrayLike<number>,
  stride: readonly [number, number],
): [number, number, number, number] => [
  cellsFrom(stride[0]),
  cellsFrom(stride[1]),
  size[0]! / stride[0],
  size[1]! / stride[1],
]
/** @internal The cells a target of `size` pixels takes at `stride`: the whole viewport within it. */
export const layerMarksCells = (
  size: ArrayLike<number>,
  stride: readonly [number, number],
): [number, number] => {
  const [x, y, width, height] = layerMarksViewport(size, stride)
  return [Math.ceil(x + width), Math.ceil(y + height)]
}

/** The shadow settings of an image whose layers ask pages: a layer prepared this image, a page they read marked (`marksTranslucentPages`)
 *  and maps marked from the view (`marksFromView`); none otherwise. */
function layersAsk(rt: WebgpuPagesRuntime, frame: PagedShadowMarkingFrame) {
  const { blendState, run } = rt
  if (!rt.vis.blendPipelines?.layerMarks || !frame.view) return undefined
  if (blendState.preparedFrame !== run.frame) return undefined
  if (!blendState.runCount || !blendState.argsBuffer) return undefined
  const settings = frame.settings ?? PAGED_SHADOW_DEFAULT_SHADOWS
  return marksFromView(settings) && marksTranslucentPages(rt) ? settings : undefined
}

/**
 * Whether the image holds the pages its layers asked rather than draw their marks: the marks of one image in `LAYER_MARKS_IMAGES` are drawn,
 * and their pages asked again by a dispatch over the pool in the others (`heldPagesWgsl.ts`). They are drawn at once where the pages held
 * would not be those: the first image, a camera gone from where they were drawn (`LAYER_MARKS_METRES`, `LAYER_MARKS_DEGREES`), another view or a cut of it, a layer more or less, a light new or moved, whose maps begin with no page
 * (`PagedShadowCacheManager.mapsDropped`), and a resolution bias that moved.
 */
export function holdsLayerPages(
  rt: WebgpuPagesRuntime,
  { marking, res, state: { cache } }: Pick<EnginePagedShadow, 'marking' | 'res' | 'state'>,
  frame: PagedShadowMarkingFrame,
  cam: Pick<EngineCamera, 'world' | 'perspective'>,
) {
  const state = kept.get(marking)
  if (!state || !layersAsk(rt, frame)) return false
  const { asked, source, viewKey, cut, runs, bias } = state
  const image = (state.asked = rt.run.viewFrames)
  state.source = rt.vis.blendPipelines!.layerMarks
  state.viewKey = rt.gpu.viewKey
  state.cut = rt.run.gate.temporalRevision
  state.runs = rt.blendState.runCount
  state.bias = cache.pressureBias
  const moved =
    !followsLast(asked, image) ||
    source !== state.source ||
    viewKey !== state.viewKey ||
    cut !== state.cut ||
    runs !== state.runs ||
    bias !== state.bias ||
    cache.mapsDropped ||
    !res.prevFrameKept ||
    !!frame.throttled ||
    state.reach.left(cam)
  const holds = !moved && image - state.drawn < LAYER_MARKS_IMAGES && marking.holdsPages()
  if (!holds) state.reach.hold(cam)
  return holds
}

/**
 * THE LAYERS' MARK OF THE SHADOW PAGES: every blended surface and the thin water of the image drawn once more, into no colour and no depth, a fragment a cell of the marking's stride, each the opaque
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
  const { run, gpu } = rt,
    source = rt.vis.blendPipelines?.layerMarks,
    settings = layersAsk(rt, frame)
  if (!source || !settings || frame.holdsLayers) return 0
  const stage = layerMarksStage(device, source, res.layout, !!frame.throttled)
  if (!programSwapped(device, stage, run.gate)) return 0
  const stride: [number, number] = [
    markStride(settings.shadowPageMarkingPixelStrideX),
    markStride(settings.shadowPageMarkingPixelStrideY),
  ]
  // At the size the image's targets are made at: a scale that moves within them makes none again.
  const cells = marking.layerCells(layerMarksCells(gpu.allocatedSize, stride))
  if (!cells) return 0
  CELLS.view = cells
  let state = kept.get(marking)
  if (!state) kept.set(marking, (state = keep(marking.params)))
  state.view = frame.view
  RUNS.water = waterShown(rt) ? 'with' : undefined
  RUNS.group = blendItemsGroup(rt, device)
  const pass = steps.apart().beginRenderPass(PASS)
  pass.setViewport(...layerMarksViewport(gpu.targetSize, stride), 0, 1)
  pass.setBindGroup(
    LAYER_MARKS_GROUP,
    pagedShadowPerFrameSet(state.tables, res, tablesGroup, device),
  )
  pass.setBindGroup(LAYER_MARKS_GROUP + 1, lightsGroup(device, state))
  const encoded = drawBlendRuns(rt, device, pass, stage, RUNS)
  pass.end()
  // An image that holds the pages asks the same ones: the two are one work to the frame's signature.
  run.gpuDrawCalls += encoded
  run.postDrawCalls += encoded
  state.drawn = run.viewFrames
  return encoded
}
