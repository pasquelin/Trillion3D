/**
 * The bounce's door to the renderer: what a frame reads of the light that bounces while its code may
 * be absent — its row of the pass slots (`BOUNCE_SLOT`), the fetch of its code as a preparation
 * starts (`bounceAhead`) and the code once its family arrived (`bounceCode`), which the probes' rig,
 * the lights' encode, the pre-light step and the frame's convergence call where they called it
 * before it moved, nothing while it is absent — and the types of what the lighting and the frame
 * hold for it: the probes, the view probes' kernels, inputs, field occlusion, view, resources and
 * added stage, the probe
 * cache's hit shading, the diffuse grid's maps, offsets and pixels, the holds of a cache of
 * probes. Their code — the probes and their pool, the probe cache, the view probes, the
 * diffuse grid, the resampled gather — is the `bounce` family's (`./bounceCode.ts`). The read
 * side the lighting, the translucent pass, the reflections and the debug views read whatever the
 * bounce does is no part of it (`lighting/bounce/`).
 */
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { PassSlot } from '../../frame/slots/passSlot.ts'
import { bounceAsked } from '../../frame/backend/state/bounce.ts'
import { drawsLit } from '../../visibility/shader/shadeMode.ts'
import { families } from '../../session/host/families.ts'
import { bounceRuns } from './world/gate.ts'

export type { CacheHitShading } from './cache/cacheHitShaded.ts'
export type { FieldMaps } from './diffuseGrid/maps.ts'
export type { ProbeOffsets } from './diffuseGrid/offsets.ts'
export type { FieldPixels } from './diffuseGrid/pixels.ts'
export type { ProbeHold } from './probes/hold.ts'
export type { GpuBounceProbes } from './probes/probes.ts'
export type { ViewProbeInputs } from './viewProbes/groupParts.ts'
export type { FieldOcclusion } from './viewProbes/occlusionOnly.ts'
export type { ViewProbeResources } from './viewProbes/resources.ts'
export type { ViewProbeStage } from './viewProbes/stage.ts'
export type { ViewProbeKernelStore } from './viewProbes/kernelStore.ts'
export type { ViewProbeView } from './viewProbes/view.ts'
export type { TranslucentBounceState } from './translucentBounce/gpu.ts'

/** The bounce's code for the session of `rt`: the code once its family arrived, none before, nor
 *  while the module is off (`bounceRuns`, the world's word read live) — its code stays loaded, and an
 *  image of the module off calls none of it. Read by what the family holds, never by an ask — a read
 *  starts no fetch. Allocation-free. */
export const bounceCode = (rt: Pick<WebgpuPagesRuntime, 'context'>) =>
  bounceRuns(rt.context) ? families.bounce.held() : undefined

/** Whether the bounce's code was refused: its family's last round refused, the pause before the
 *  next still running (`resting`). Allocation-free. */
export const bounceCodeRefused = () => families.bounce.resting()

/** Whether the image would run the bounce's code: the view draws the lit image (`drawsLit`: a raw
 *  diagnostic view, `clusters` and the like, rigs no probe and casts none), the module runs and the
 *  bounce is asked (`bounceAsked`, its code's readiness aside: its probes rigged, the view probes
 *  cast, the diffuse grid made, the reservoirs' gather). A superset of what the code draws: where
 *  it is false the code draws nothing, and the pre-light step tells the lighting the probes left it
 *  nothing (`castNoProbes`) as their pass does. Read from the view's, the host's and the module's
 *  words alone, allocation-free. */
const bounceWanted = (rt: WebgpuPagesRuntime) => drawsLit(rt.run.diagnostic) && bounceAsked(rt)

/** The bounce's code fetched as the preparation of the session `rt` starts, where the image would
 *  run it (`bounceWanted`): the code is on its way while the preparation makes what the first image
 *  binds, and its row rigs the probes once those landed (`startSlotsAhead`). Nothing awaited: no
 *  image waits for the bounce, the first one included (`BOUNCE_SLOT.ahead`, #1677). */
export function bounceAhead(rt: WebgpuPagesRuntime) {
  if (bounceWanted(rt)) families.bounce.get()
}

/** The bounce's code as the preparation of the session `rt` ends: where it has not arrived — its
 *  round refused, or never asked, no image of the preparation running it (`bounceWanted`) — the
 *  session wakes for it (`WebgpuBounceState.waking`), so its images are the module off's, no frame
 *  held, until the code arrived and rigged what they bounce by (`wakeBounce`): never an image that
 *  bounces with no code, the lighting left the sky light's while every other reader of the bounce's
 *  word took it for on. The preparation's own reads of that word came first: whether it woke the
 *  session now, which they read as not waking — the preparation then asks the programs of the
 *  module off's images and waits for them (`prepareWebgpuPages`). */
export function followBounceCode(rt: WebgpuPagesRuntime) {
  if (families.bounce.arrived || rt.bounce.waking) return false
  rt.bounce.waking = true
  return true
}

/** The bounce's row of the pass slots: at no point of the frame — its code is called by the
 *  probes' rig, the lights' encode, the pre-light step and the frame's convergence where the
 *  renderer called it (`bounceCode`) —, wanted where the image would run it (`bounceWanted`); its
 *  code's ask rigs the probes and asks the view probes' kernels at each frame's entry
 *  (`PassSlotCode.ask`); the view probes' history converging sets its unsettled reason. No lit
 *  resource, switch nor metric: while the code is absent no probe is rigged and the lighting reads
 *  the sky light's irradiance — the image of `bounce: false`. */
export const BOUNCE_SLOT: PassSlot = {
  family: 'bounce',
  points: [],
  wanted: bounceWanted,
  settles: 'viewProbes',
  // No image waits for its code nor for what its ask rigs, the first one included (#1677): the
  // images are the module off's until they landed (`followBounceCode`, `wakeBounce`).
  ahead: true,
}
