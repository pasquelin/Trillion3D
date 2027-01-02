import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { drawBlendRuns, type BlendRuns } from '../../../../blend/draw.ts'
import { blendItemsGroup } from '../../../../blend/itemsGroup.ts'
import type { EnginePagedShadow } from '../frame/enginePagedShadow.ts'
import { waterShown } from '../../../water/engine.ts'
import { createCameraReach } from '../../../../camera/cameraJump.ts'
import type { EngineCamera } from '../../../../camera/engineCamera.ts'
import { ITEM_DEFORM_WORD, ITEM_PLACEMENT_WORD } from '../../../../blend/items.ts'
import { offsetsMoving } from '../../../../materials/graph/offsetClocks.ts'
import { slotsMoveBySelf } from '../../../../frame/slots/run.ts'
import {
  noDofBias,
  type PagedShadowDofBias,
} from '../../../../lighting/shadows/pagedShadow/dofBias.ts'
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
 *  shows parts of the layers whose pages no mark asked. Another lens draws them again however little it moved. */
const LAYER_MARKS_METRES = 0.25
const LAYER_MARKS_DEGREES = 2

/** The image of marks never drawn: no image follows it by less than any count. */
const NEVER = -Infinity

/** What the layers' marks keep beside a marking: the view of the frame its lights' group names, that group and the tables' of each frame set. */
function keep(params: GPUBuffer) {
  const state = {
    view: undefined as PagedShadowMarkingView | undefined,
    lights: undefined as GPUBindGroup | undefined,
    bound: createWebgpuBindIdentity(),
    tables: pagedShadowFrameSetHeld<GPUBindGroup>(),
    /** The last image that asked the layers' pages, and what it was drawn for (`followed`). */
    asked: -1,
    seen: [] as unknown[],
    /** The last image that drew their marks, `NEVER` once an image was to draw them and has not yet. */
    drawn: NEVER,
    /** Where the camera was when the marks were last drawn, and its lens. */
    reach: createCameraReach(LAYER_MARKS_METRES, LAYER_MARKS_DEGREES),
    /** The frame's revisions and the poses of the animation banks (`tracks.poses`), summed, at the last image that asked the pages. */
    revision: 0,
    /** Whether something moved since the marks were last drawn: a revision, or what moves with none (`stirs`). */
    stirred: false,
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

/** The stage the marks of `frame` are drawn with. */
const marksStage = (
  device: GPUDevice,
  { vis }: WebgpuPagesRuntime,
  { layout }: PagedShadowResources,
  { throttled }: PagedShadowMarkingFrame,
) => layerMarksStage(device, vis.blendPipelines!.layerMarks!, layout, !!throttled)

/** Whether `value`, the one of rank `rank` an image is drawn for, is that of the image before; held from then on. */
function followed(seen: unknown[], rank: number, value: unknown) {
  const same = seen[rank] === value
  seen[rank] = value
  return same
}

/** What the depth of field's bias is computed from. */
const DOF_FIELDS = Object.keys(noDofBias()) as (keyof PagedShadowDofBias)[]

/** Whether the image is drawn for what the one before was: the programs, the view, its cuts and its size, the layers, where they stand, the
 *  pool's resolution bias and the depth of field's. Each is read, so that the next image compares with this one. */
function followsImage(
  seen: unknown[],
  { vis, gpu, run, blendState }: WebgpuPagesRuntime,
  { view }: PagedShadowMarkingFrame,
  { cache, maps }: EnginePagedShadow['state'],
) {
  let same = followed(seen, 0, vis.blendPipelines!.layerMarks)
  same = followed(seen, 1, gpu.viewKey) && same
  same = followed(seen, 2, run.gate.temporalRevision) && same
  same = followed(seen, 3, blendState.runCount) && same
  // The image a layer's pose last moved in: compared, never with this one's, which another view may have drawn since.
  same = followed(seen, 4, blendState.posesMovedAt) && same
  same = followed(seen, 5, cache.pressureBias) && same
  same = followed(seen, 6, view!.viewSize[0]) && same
  same = followed(seen, 7, view!.viewSize[1]) && same
  for (let i = 0; i < DOF_FIELDS.length; i++)
    same = followed(seen, 8 + i, maps.dof[DOF_FIELDS[i]]) && same
  return same
}

/** Whether a layer's own skeleton, morph targets, waves or soft source moved its vertices in this image: the record its item names
 *  (`ITEM.deform`) moved, no other object's. A track of an animation bank has none to read. */
function layersDeform({ vis, blendState }: WebgpuPagesRuntime) {
  const { blendGpu, itemInts, itemWords } = blendState
  const deformation = blendState.deformed ? vis.deformation : undefined
  if (!deformation) return false
  const { moving } = deformation.frame
  for (let at = 0; at < blendGpu.length * itemWords; at += itemWords)
    if (
      itemInts[at + ITEM_DEFORM_WORD] &&
      moving[deformation.entryOf(itemInts[at + ITEM_PLACEMENT_WORD])]
    )
      return true
  return false
}

/** Whether something moved in this image that no revision tells: a skeleton's or a morph's record, a graph's clock, the wind in the grass.
 *  What a bank's tracks move is counted (`tracks.poses`): one that is paused moves nothing, and the view rests. */
const stirs = (rt: WebgpuPagesRuntime) =>
  !!rt.vis.deformation?.frame.moving.includes(1) || offsetsMoving(rt) || slotsMoveBySelf(rt)

/** Whether the view held pages in this image over marks something moved since: it goes on being drawn until they are drawn again, at most
 *  `LAYER_MARKS_IMAGES` images after the last, so that a door that stops before a pane leaves no page unasked at rest. */
export function layerMarksOwed({ run }: WebgpuPagesRuntime, marking: PagedShadowMarking) {
  const state = kept.get(marking)
  return !!state?.stirred && state.asked === run.viewFrames && state.drawn !== NEVER
}

/**
 * Whether the image holds the pages its layers asked rather than draw their marks: the marks of one image in `LAYER_MARKS_IMAGES` are drawn,
 * and their pages asked again by a dispatch over the pool in the others (`heldPagesWgsl.ts`). They are drawn at once where the pages held
 * would not be those: the first image, a camera gone from where they were drawn (`LAYER_MARKS_METRES`, `LAYER_MARKS_DEGREES`) or of another
 * lens, another view, a cut of it or another size, a layer more, less or moved (`followsImage`), by its pose or its skeleton (`layersDeform`), a
 * light new, moved or back, whose maps hold no page of theirs (`PagedShadowCacheManager.mapsDropped`), and a resolution bias that moved. Until they
 * are drawn after something moved, the view does not rest (`layerMarksOwed`). A capture draws them at each of its images.
 */
export function holdsLayerPages(
  rt: WebgpuPagesRuntime,
  { marking, res, state: maps }: Pick<EnginePagedShadow, 'marking' | 'res' | 'state'>,
  frame: PagedShadowMarkingFrame,
  cam: Pick<EngineCamera, 'world' | 'projection' | 'perspective'>,
) {
  const state = kept.get(marking)
  if (!state || !layersAsk(rt, frame)) return false
  const { asked, revision } = state,
    { revisions } = rt.run.gate
  const image = (state.asked = rt.run.viewFrames)
  state.revision =
    revisions.scene + revisions.view + revisions.resources + (rt.vis.deformation?.tracks.poses ?? 0)
  const follows = followsImage(state.seen, rt, frame, maps) && followsLast(asked, image)
  state.stirred ||= state.revision !== revision || stirs(rt)
  const held = !!res.prevFrameKept && marking.holdsPages()
  const holds =
    held &&
    follows &&
    !rt.capture.capturing &&
    !layersDeform(rt) &&
    !maps.cache.mapsDropped &&
    !frame.throttled &&
    !state.reach.left(cam) &&
    image - state.drawn < LAYER_MARKS_IMAGES
  if (holds) return true
  state.reach.hold(cam)
  state.drawn = NEVER
  // While their program compiles, the pages asked before are held; refused, none are: they would stay those of this image.
  const stage = marksStage(rt.gpu.device!, rt, res, frame)
  return !programSwapped(rt.gpu.device!, stage, rt.run.gate) && stage.pending && held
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
  const stage = marksStage(device, rt, res, frame)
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
  state.stirred = false
  return encoded
}
