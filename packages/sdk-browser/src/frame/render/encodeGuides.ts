import { families } from '../../session/host/families.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { taaRenderJitter } from '../../post/taa/frame.ts'
import { viewKey } from '../backend/state/viewKey.ts'
import { guidesGate, type GuideViewer } from '../../modules/guides/engine.ts'
import { retireDisposable } from '../../gpu/core/frameRetire.ts'
import type { WebgpuGpuState } from '../backend/state/gpu.ts'
import { frameRecord } from '../frameRecord.ts'
import type { GuideSet } from '../../modules/guides/guideSet.ts'

/** The page's camera the drawn view looks through (`ViewCamera.drawnFrom`): whose own guides it
 *  draws beside every view's (`GuideLayer.camera`). */
const viewerCamera = (rt: WebgpuPagesRuntime) => rt.run.lastCamera?.drawnFrom

/**
 * Whether this image draws guides, and the set's revision it draws: what `guidesMoved` compares
 * before holding a frame. Read before composition, which then leaves presentation to the copy
 * that follows the guide pass.
 */
export function guidesShown(rt: WebgpuPagesRuntime) {
  const guides = rt.context.guides
  if (!guides) return false
  const camera = viewerCamera(rt)
  rt.gpu.guideRevision = guides.revisionFor(camera)
  return guides.visibleInstances(camera) > 0
}

/** True when the page changed the guides the drawn view shows since its last encoded image — every
 *  view's, or its camera's own —: a held frame would miss it. Another view's own guides moving
 *  draws this one again never. */
export const guidesMoved = (rt: WebgpuPagesRuntime) =>
  !!rt.context.guides && rt.context.guides.revisionFor(viewerCamera(rt)) !== rt.gpu.guideRevision

/** The jitter the scene depth was drawn with, read each image (`taaRenderJitter`). */
const drawnJitter = new Float64Array(2)
/** The drawn view, as the pass reads it, rewritten each image. */
const viewer: GuideViewer = frameRecord({ camera: undefined, key: {} })

/** The sessions waiting for the guides' code to make their pass ahead (`madeAhead`), each once. */
const awaitingCode = new WeakSet<WebgpuPagesRuntime>()

/** The guides' code came for `rt`, which asked it with no guide shown: its pass made at once, its
 *  pipeline started ahead of a show — no image follows the code's arrival in a still view —, for a
 *  session still open (`askGuidePass`). Captures nothing: the family holds the session weakly. */
function madeAhead(rt: WebgpuPagesRuntime) {
  awaitingCode.delete(rt)
  const device = rt.gpu.device
  if (device && !rt.run.lost && !rt.signal.aborted) askGuidePass(rt, device)
}

/** The guide pass, made by the first ask — prepare's, or a frame entry's — that finds the world
 *  holding a guide, shown or not, of any camera: its code fetched then, no frame waiting for it while
 *  every guide is hidden (`frameFamilies` waits for it once one is shown), and its pipeline started
 *  once it arrived, before a camera or a show draws one (`createGuidePrograms`; a world that holds
 *  none fetches none) — made as the code lands where it was asked before it had (`madeAhead`) —;
 *  once one is shown, asked for the session's first image, which waits for it, and after it swapped
 *  in by the image that draws it, no frame held (`WebgpuGuidePass.askShown`). None, and
 *  nothing fetched, while the guides module is off (`guidesGate`). A growth of its buffers the
 *  memory budget refuses is said by name (`onContentRefused`, `content-refused`). */
export function askGuidePass(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const { gpu, context } = rt
  // A grid gone gives its buffers back though no image draws the guides again, nor any is held.
  gpu.guides?.sweepGrids()
  if (!context.guides?.held || guidesGate(context.guides)?.drawn === false) return
  // Their code, fetched here, which only a frame that shows one waits for (`../../session/host/families.ts`).
  gpu.guides ??= families.guides
    .get()
    ?.createWebgpuGuidePass(device, rt.run.gate, (reason) =>
      context.onContentRefused?.('guides', reason),
    )
  if (!gpu.guides && !awaitingCode.has(rt)) {
    awaitingCode.add(rt)
    families.guides.waitArrival(rt, madeAhead)
  }
  if (!gpu.guides) return
  const camera = viewerCamera(rt)
  let gridsShown = 0
  if (context.guides.gridCount)
    for (const front of LAYERS) {
      const layer = gridsOf(context.guides, front, camera)
      if (layer.held) gpu.guides.askGrid(front, layer.shown > 0)
      gridsShown += layer.shown
    }
  // A guide other than a grid shown: the lines' program.
  if (context.guides.visibleInstances(camera) > gridsShown) gpu.guides.askShown()
}

/** The scene's layer, then the foreground's. */
const LAYERS = [false, true] as const
/** What `gridsOf` last read, written in place. */
const layerGrids = { held: false, shown: 0 }
/** Whether the layer `front` of `guides` holds a grid — every view's or `camera`'s — and how many
 *  of them are shown. */
function gridsOf(guides: GuideSet, front: boolean, camera: object | undefined) {
  layerGrids.held = false
  layerGrids.shown = 0
  countGrids(guides.grids(front))
  if (camera) countGrids(guides.grids(front, camera))
  return layerGrids
}
/** `grids` counted into `layerGrids`. */
function countGrids(grids: ReadonlySet<{ visible: boolean }> | undefined) {
  if (!grids) return
  for (const grid of grids) {
    layerGrids.held = true
    if (grid.visible) layerGrids.shown++
  }
}

/** The guide pass over the composed image (`createWebgpuGuidePass`). */
export function encodeWebgpuGuides(
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
) {
  const { gpu, context } = rt
  if (!context.guides || !gpu.displayView || !gpu.displayLightView || !gpu.depthView || !gpu.guides)
    return
  // Over the display colour, at its size; the scene depth is the render one (`GUIDE_WGSL`).
  const { displayView, displayLightView, depthView, displaySize } = gpu
  // The jitter the scene depth was drawn with, in its target's pixels: the render matrix's own.
  const jitter = taaRenderJitter(rt, drawnJitter)
  viewer.camera = viewerCamera(rt)
  viewer.key = viewKey(gpu)
  const drawn = gpu.guides.encode(
    encoder,
    context.guides,
    displayView,
    displayLightView,
    depthView,
    cam,
    displaySize,
    rt.setup.pixelRatio(),
    jitter,
    gpu.targetSize,
    viewer,
  )
  if (drawn) rt.run.gpuDrawCalls++
}

/** The guides module stopped (`Engine.releaseGuides`): the session's guide pass given back whole —
 *  its programs, each packing's buffers and uniform, each view's depth of the foreground —, retired
 *  so an image still being encoded that names them keeps them till it is submitted
 *  (`../../gpu/core/frameRetire.ts`); made again by the first image that shows a guide once it
 *  starts. Whether there was one: an image drawn since showed none where none was made. */
export function releaseGuidePass(gpu: Pick<WebgpuGpuState, 'guides' | 'device'>) {
  const pass = gpu.guides
  if (!pass || !gpu.device) return false
  gpu.guides = undefined
  retireDisposable(gpu.device, pass)
  return true
}
