// THE BOUNCE'S CODE, the `bounce` family (`session/host/families.ts`): the probes and their pool,
// the probe cache, the view probes, the diffuse grid and the resampled gather — called where
// the renderer called them before they moved, through the door's reading of the family
// (`./engine.ts`, `bounceCode`): the probes made at their rig (`createGpuBounceProbes`), the strands'
// mark of the cells they read and the probes the last image cast, which the pool marks from
// (`hairMarker`, `lastCastProbes`), the diffuse grid's pass beside the pool's
// (`encodeDiffuseGrid`), the view probes placed and traced (`placeViewProbes`,
// `traceViewProbes`), the probe cache's update they made none of (`flushProbeCache`), the
// diffuse grid's and the reservoirs' gathers of the pixels (`encodeFieldPixels`,
// `encodeResampledGather`, `idleResampledGather`), the translucent light volume, made only where the bounce
// lights the image, with its own probe cache and its marks (`askTranslucentBounce`,
// `translucentBounceTraced`, `encodeTranslucentBounce`, `encodeTranslucencyCache`,
// `restartTranslucencyCache`, `translucentBounceMarkers`) —; the probes' rig and the view probes' kernels,
// asked at each frame's entry, and the view probes' convergence, as the pass slots call them once
// the family arrived (`frame/slots/run.ts`), and the module's stop gives back all it holds
// (`releaseBounce`). What the frame
// reads of the bounce whatever it does — its settings, the rules of what casts, the marks' shapes,
// the writer of the lighting's words, the holds' releases — is the lighting's (`lighting/bounce/`):
// while this is absent no probe is rigged and the lighting reads the sky light's irradiance, as for
// `bounce: false`.
import type { PassSlotCode } from '../../frame/slots/passSlot.ts'
import { askBounce, wakeBounce } from '../../frame/prepare/bounce.ts'
import { askGatherAhead } from './gatherAhead.ts'
import { releaseBounce } from './release.ts'
import { askViewProbes, viewProbesSettling } from './viewProbes/frame.ts'

export { flushProbeCache } from './cache/cacheFrame.ts'
export { encodeFieldPixels, encodeDiffuseGrid } from './diffuseGrid/cache.ts'
export { hairMarker } from './pool/hairMarker.ts'
export { createGpuBounceProbes } from './probes/probes.ts'
export { encodeResampledGather, idleResampledGather } from './resampledGather/frame.ts'
export { lastCastProbes, placeViewProbes, traceViewProbes } from './viewProbes/frame.ts'
export { encodeTranslucencyCache, restartTranslucencyCache } from './translucentBounce/cache.ts'
export {
  askTranslucentBounce,
  encodeTranslucentBounce,
  translucentBounceTraced,
} from './translucentBounce/frame.ts'
export { translucentBounceMarkers } from './translucentBounce/marker.ts'

export const passSlot: PassSlotCode = {
  // At each frame's entry and once more at the preparation's end: the probes rigged once a lamp, a
  // sky light or a surface that gives light is there, and the view probes' kernels once the level
  // casts them, each compiled off the frame; a session waking for the code after the module's start
  // woken once the probes stand and what its gather reads answered — the view probes' kernels, the
  // diffuse grid's probes, the reservoirs' kernels (`askGatherAhead`) — (`wakeBounce`), its
  // images drawn as the module off's until then.
  ask(rt, device) {
    askBounce(rt, device)
    const screen = askViewProbes(rt, device)
    wakeBounce(rt, askGatherAhead(rt, device) && screen)
  },
  // The view probes' kernels that gather for each closure of a pixel.
  closuresLanded: (rt, device) => askViewProbes(rt, device, true),
  // The view probes' history, built over the frames it holds at most.
  settling: viewProbesSettling,
  // The module's stop and the session's close: the probes, their caches, the view probes, the
  // translucent light volume and the reservoirs given back, retired, every view's.
  release: releaseBounce,
}
