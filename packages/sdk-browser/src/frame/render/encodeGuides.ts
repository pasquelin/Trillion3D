import { families } from '../../session/host/families.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { taaRenderJitter } from '../../post/taa/frame.ts'
import { viewKey } from '../backend/state/viewKey.ts'
import {
  anyGuideShown,
  guidesGate,
  type GuideSet,
  type GuideViewer,
} from '../../modules/guides/engine.ts'
import { retire } from '../../gpu/core/frameRetire.ts'
import type { WebgpuGpuState } from '../backend/state/gpu.ts'
import { frameRecord } from '../frameRecord.ts'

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

/** The guides' code for `guides`: fetched for a guide shown alone (`../../session/host/families.ts`),
 *  else the code already here, if any. */
const guideCode = (guides: GuideSet) =>
  anyGuideShown(guides) ? families.guides.get() : families.guides.held()

/** The guide pass, made by the first ask — prepare's, or a frame entry's — that finds the world
 *  holding a guide of any camera: its code fetched by a guide shown (`anyGuideShown`; a world that
 *  holds none, or holds them all hidden, fetches none — `frameFamilies` waits for it once one of
 *  every view's is shown), the pass made for a hidden one where the code is here already; and its
 *  pipeline started once it is made, before a camera or a show draws one (`createGuidePrograms`);
 *  asked once the drawn view shows one, the frames held where it has not landed — the last resort.
 *  None while the guides module is off (`guidesGate`). A growth of its buffers the memory budget
 *  refuses is said by name (`onContentRefused`, `content-refused`). */
export function askGuidePass(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const { gpu, context } = rt
  if (!context.guides?.vertexCount || guidesGate(context.guides)?.drawn === false) return
  gpu.guides ??= guideCode(context.guides)?.createWebgpuGuidePass(device, (reason) =>
    context.onContentRefused?.('guides', reason),
  )
  if (gpu.guides && context.guides.visibleInstances(viewerCamera(rt))) gpu.guides.askShown()
}

/** The guide pass over the composed image (`createWebgpuGuidePass`). */
export function encodeWebgpuGuides(
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
) {
  const { gpu, context } = rt
  if (!context.guides || !gpu.displayView || !gpu.depthView || !gpu.guides) return
  // Over the display colour, at its size; the scene depth is the render one (`GUIDE_WGSL`).
  const { displayView, depthView, displaySize } = gpu
  // The jitter the scene depth was drawn with, in its target's pixels: the render matrix's own.
  const jitter = taaRenderJitter(rt, drawnJitter)
  viewer.camera = viewerCamera(rt)
  viewer.key = viewKey(gpu)
  const drawn = gpu.guides.encode(
    encoder,
    context.guides,
    displayView,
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
  retire(gpu.device, { destroy: pass.dispose })
  return true
}
