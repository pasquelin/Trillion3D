// THE BOUNCE'S CODE, the `bounce` family (`session/host/families.ts`): the probes and their pool,
// the radiance cache, the screen probes, the irradiance field and the reservoir gather — called where
// the renderer called them before they moved, through the door's reading of the family
// (`./engine.ts`, `bounceCode`): the probes made at their rig (`createGpuBounceProbes`), the strands'
// mark of the cells they read and the probes the last image cast, which the pool marks from
// (`hairMarker`, `lastCastProbes`), the irradiance field's pass beside the pool's
// (`encodeIrradianceField`), the screen probes placed and traced (`placeScreenProbes`,
// `traceScreenProbes`), the radiance cache's update they made none of (`flushRadianceCache`), the
// irradiance field's and the reservoirs' gathers of the pixels (`encodeFieldPixels`,
// `encodeReservoirGather`, `idleReservoirGather`), the translucency volume, made only where the bounce
// lights the image, with its own radiance cache and its marks (`askTranslucencyGi`,
// `translucencyGiTraced`, `encodeTranslucencyGi`, `encodeTranslucencyCache`,
// `restartTranslucencyCache`, `translucencyGiMarkers`) —; the probes' rig and the screen probes' kernels,
// asked at each frame's entry, and the screen probes' convergence, as the pass slots call them once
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
import { askScreenProbes, screenProbesSettling } from './screen/frame.ts'

export { flushRadianceCache } from './cache/cacheFrame.ts'
export { encodeFieldPixels, encodeIrradianceField } from './irradianceField/cache.ts'
export { hairMarker } from './pool/hairMarker.ts'
export { createGpuBounceProbes } from './probes/probes.ts'
export { encodeReservoirGather, idleReservoirGather } from './reservoirGather/frame.ts'
export { lastCastProbes, placeScreenProbes, traceScreenProbes } from './screen/frame.ts'
export { encodeTranslucencyCache, restartTranslucencyCache } from './translucencyGi/cache.ts'
export {
  askTranslucencyGi,
  encodeTranslucencyGi,
  translucencyGiTraced,
} from './translucencyGi/frame.ts'
export { translucencyGiMarkers } from './translucencyGi/marker.ts'

export const passSlot: PassSlotCode = {
  // At each frame's entry and once more at the preparation's end: the probes rigged once a lamp, a
  // sky light or a surface that gives light is there, and the screen probes' kernels once the level
  // casts them, each compiled off the frame; a session waking for the code after the module's start
  // woken once the probes stand and what its gather reads answered — the screen probes' kernels, the
  // irradiance field's probes, the reservoirs' kernels (`askGatherAhead`) — (`wakeBounce`), its
  // images drawn as the module off's until then.
  ask(rt, device) {
    askBounce(rt, device)
    const screen = askScreenProbes(rt, device)
    wakeBounce(rt, askGatherAhead(rt, device) && screen)
  },
  // The screen probes' history, built over the frames it holds at most.
  settling: screenProbesSettling,
  // The module's stop and the session's close: the probes, their caches, the screen probes, the
  // translucency volume and the reservoirs given back, retired, every view's.
  release: releaseBounce,
}
