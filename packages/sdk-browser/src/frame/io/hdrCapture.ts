import type { ViewCamera } from '../../camera/world.ts'
import {
  releaseSurfaceRewrite,
  surfaceRewritePipeline,
} from '../../lighting/deferred/surfaceOverride.ts'
import { rewritesSurfaces, type ViewOverrides } from '../backend/state/viewOverrides.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import {
  assertCaptureReady,
  captureAside,
  drawLanded,
  drawResidentCut,
  renderForCapture,
} from './captureAside.ts'

/** What `captureHdrViews` draws: the cameras, one image each, square, `size` pixels a side, with
 *  the overrides of the views, and what takes each lit image away. */
export interface HdrViewsJob {
  readonly size: number
  readonly cameras: readonly ViewCamera[]
  readonly overrides: ViewOverrides
  /** Encodes what takes the lit image of camera `at` — linear HDR, level 0 of the HDR target, no
   *  exposure, no effect, no tone curve — to its place: `drawn` is the size drawn in it, of the
   *  target `allocated`; `depth` the view's depth (the reversed infinite projection's device depth). Called by every image drawn, the last one standing. */
  copy(
    encoder: GPUCommandEncoder,
    lit: GPUTextureView,
    drawn: readonly number[],
    allocated: readonly number[],
    at: number,
    depth: GPUTextureView | undefined,
  ): void
}

/**
 * The lit linear HDR image of each camera of `job`, one after the other, drawn aside in a view of
 * its own (`captureAside`) that holds the job's overrides: no effect chain, no exposure, no tone
 * curve — the image the lighting wrote, taken away by the job's copy before the radiance turn —,
 * never presented. A camera's cut is drawn whole before the next (`drawResidentCut`); the main
 * view's targets, cut and history are left as they were. The capture slot is taken at the call, in
 * the step that checks it (`assertCaptureReady`, `captureAside`), and the copy of the surfaces it
 * rewrote given back before the slot is let go, so a capture asked at the same submit finds the
 * slot held and waits, never draws beside this one. The program that rewrites the surfaces is
 * compiled ahead, with the captures' own (`surfaceRewritePipeline`): a job asked before it landed is
 * refused at its call (`CAPTURE_NOT_READY`), no slot taken and no image held for it. So is one asked
 * in the frame a capture drew no image in (`undrawnAt`): what readies it comes with a frame, never
 * with the images a wait draws after it (`waitOutCaptures`), which would start it again each.
 */
export async function captureHdrViews(rt: WebgpuPagesRuntime, job: HdrViewsJob) {
  const { device, main } = assertCaptureReady(rt)
  if (rewritesSurfaces(job.overrides) && !surfaceRewritePipeline(device).ready)
    throw new Error('CAPTURE_NOT_READY: the surface rewrite compiles')
  if (rt.capture.undrawnAt === rt.timing.mainImage)
    throw new Error('CAPTURE_NOT_READY: no frame since a capture drew no image')
  const size = { width: job.size, height: job.size }
  await captureAside(
    rt,
    size,
    async () => {
      try {
        for (const [at, camera] of job.cameras.entries()) {
          let taken = false
          // The projection has no far plane, and the camera of a face keeps none; a camera that
          // names a finite one is held to the scene's.
          if (Number.isFinite(camera.far)) camera.far = Math.max(main.far, camera.near * 2)
          rt.views.active.overrides = {
            ...job.overrides,
            readLit: (encoder, lit, drawn, allocated, depth) => {
              taken = true
              job.copy(encoder, lit, drawn, allocated, at, depth)
            },
          }
          await renderForCapture(rt, camera, 1)
          await drawResidentCut(rt, camera, 1)
          await drawLanded(rt, () => renderForCapture(rt, camera, 1))
          // The aside targets are drawn into again by the next camera.
          await device.queue.onSubmittedWorkDone()
          // An image never drawn leaves nothing to take: the capture is refused, not made blank, and
          // asked again from the next frame on. No frame is stamped while a capture draws.
          if (!taken) {
            rt.capture.undrawnAt = rt.timing.mainImage
            throw new Error('CAPTURE_NOT_READY: no image was drawn for a camera')
          }
        }
      } finally {
        // The slot still held: the copy given back is this capture's, never the next one's.
        releaseSurfaceRewrite(device)
      }
    },
    job.overrides,
  )
}
