// THE PATH TRACER'S CODE, the `pathTracing` family (`session/host/families.ts`): the traced image of
// each view, prepared at the `litImage` point and drawn over the lit surfaces at the `overLitImage`
// point, whether it stands in for the lit image, whether a quiet view is drawn again for it, the
// prune of its shade's pipelines, a view's tracer let go as the view parks or goes, and the release
// of all it holds once its module stopped, as the pass slots call them once the family arrived
// (`frame/slots/run.ts`).
import type { PassSlotCode } from '../../frame/slots/passSlot.ts'
import { viewKey } from '../../frame/backend/state/viewKey.ts'
import { preparePathTracing } from './frame.ts'
import type { PathTracedImage } from './frameShown.ts'
import {
  pathTracingAccumulating,
  releasePathTracingView,
  releaseSessionPathTracing,
} from './frameState.ts'
import { forgetTracerPipelines } from './pipelines.ts'
import { denoisePipelinesOf } from './denoisePipelines.ts'
import { forgetHitShades, pruneHitShades } from './shadeHitPipelines.ts'

/** The image each view's tracer prepared at the `litImage` point of the image being encoded, under
 *  the view's key (`viewKey`): drawn and forgotten at its `overLitImage` point; none where the view
 *  is lit as without the tracer. */
const prepared = new WeakMap<object, PathTracedImage>()

export const passSlot: PassSlotCode = {
  encode(rt, point, { device, encoder, cam }) {
    const view = viewKey(rt.gpu)
    if (point === 'litImage') {
      // A view no more path traced gives back what it held here (`releasePathTracing`).
      const image = preparePathTracing(rt, device, encoder, cam)
      if (image) prepared.set(view, image)
      else prepared.delete(view)
      return
    }
    const image = prepared.get(view)
    prepared.delete(view)
    const { hdrView, depthView } = rt.gpu
    if (image && hdrView && depthView) image.draw(hdrView, depthView)
  },
  /** The lighting is set up all the same, and drawn first only where the tracer draws beside it
   *  (the wiper, `pathTracingWiperMode`). */
  replacesLighting(rt) {
    const image = prepared.get(viewKey(rt.gpu))
    return !!image && !image.wiper
  },
  drawsAgain: pathTracingAccumulating,
  prune: pruneHitShades,
  releaseView: releasePathTracingView,
  /** Every view's accumulation, targets, tables and denoiser, and the tracer's own scene trace,
   *  retired with the image that may still name them (`releaseSessionPathTracing`); the pipelines
   *  the session's device made of the tracer, its denoiser and its shade let go, made again by the
   *  first image that traces once the module starts. */
  release(rt) {
    const held = releaseSessionPathTracing(rt)
    const { device } = rt.gpu
    if (device) {
      forgetTracerPipelines(device)
      denoisePipelinesOf.forget(device)
      forgetHitShades(device)
    }
    return held
  },
}
