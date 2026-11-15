import { families } from '../../session/host/families.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { taaRenderJitter } from '../../post/taa/frame.ts'
import { viewKey } from '../backend/state/viewKey.ts'
import type { GuideViewer } from '../../modules/guides/guidePass.ts'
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

/** The guide pass, made by the first ask — prepare's, or a frame entry's — that finds the world
 *  holding a guide, shown or not, of any camera: its code fetched then, no frame waiting for it while
 *  every guide is hidden (`frameFamilies` waits for it once one is shown), and its pipeline started
 *  once it arrived, before a camera or a show draws one (`createGuidePrograms`; a world that holds
 *  none fetches none); asked once one is shown, the frames held where it has not landed — the last
 *  resort. A growth of its buffers the memory budget refuses is said by name (`onContentRefused`,
 *  `content-refused`). */
export function askGuidePass(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const { gpu, context } = rt
  if (!context.guides?.vertexCount) return
  // Their code, fetched here, which only a frame that shows one waits for (`../../session/host/families.ts`).
  gpu.guides ??= families.guides
    .get()
    ?.createWebgpuGuidePass(device, (reason) => context.onContentRefused?.('guides', reason))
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
