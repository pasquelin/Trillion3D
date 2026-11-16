/**
 * The bounce's door to the renderer: what a frame reads of the light that bounces while its code may
 * be absent — its row of the pass slots (`BOUNCE_SLOT`), the fetch of its code as a preparation
 * starts (`bounceAhead`) and the code once its family arrived (`bounceCode`), which the probes' rig,
 * the lights' encode, the pre-light step and the frame's convergence call where they called it
 * before it moved, nothing while it is absent — and the types of what the lighting and the frame
 * hold for it: the probes, the screen probes' kernels, inputs, field occlusion, view, resources and
 * added stage, the radiance
 * cache's hit lighting, the irradiance field's maps, offsets and pixels, the holds of a cache of
 * probes. Their code — the probes and their pool, the radiance cache, the screen probes, the
 * irradiance field, the reservoir gather — is the `bounce` family's (`./bounceCode.ts`). The read
 * side the lighting, the translucent pass, the reflections and the debug views read whatever the
 * bounce does is no part of it (`lighting/bounce/`).
 */
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { PassSlot } from '../../frame/slots/passSlot.ts'
import { bounceAsked } from '../../frame/backend/state/bounce.ts'
import { drawsLit } from '../../visibility/shader/shadeMode.ts'
import { families } from '../../session/host/families.ts'
import { bounceRuns } from './world/gate.ts'

export type { CacheHitLighting } from './cache/cacheHitLit.ts'
export type { FieldMaps } from './irradianceField/maps.ts'
export type { ProbeOffsets } from './irradianceField/offsets.ts'
export type { FieldPixels } from './irradianceField/pixels.ts'
export type { ProbeHold } from './probes/hold.ts'
export type { GpuBounceProbes } from './probes/probes.ts'
export type { ScreenProbeInputs } from './screen/groupParts.ts'
export type { FieldOcclusion } from './screen/occlusionOnly.ts'
export type { ScreenProbeResources } from './screen/resources.ts'
export type { ScreenProbeStage } from './screen/stage.ts'
export type { ScreenProbeKernelStore } from './screen/kernelStore.ts'
export type { ScreenProbeView } from './screen/view.ts'
export type { TranslucencyGiState } from './translucencyGi/gpu.ts'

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
 *  bounce is asked (`bounceAsked`, its code's readiness aside: its probes rigged, the screen probes
 *  cast, the irradiance field made, the reservoirs' gather). A superset of what the code draws: where
 *  it is false the code draws nothing, and the pre-light step tells the lighting the probes left it
 *  nothing (`castNoProbes`) as their pass does. Read from the view's, the host's and the module's
 *  words alone, allocation-free. */
const bounceWanted = (rt: WebgpuPagesRuntime) => drawsLit(rt.run.diagnostic) && bounceAsked(rt)

/** The bounce's code fetched as the preparation of the session `rt` starts, where the image would
 *  run it (`bounceWanted`): the code is on its way before the step whose frame entry rigs the
 *  probes, so the first image waits for it no longer than it waited for the probes before they
 *  moved. Nothing awaited: the preparation's asks track the round (`askPassSlots`). */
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
 *  code's ask rigs the probes and asks the screen probes' kernels at each frame's entry
 *  (`PassSlotCode.ask`); the screen probes' history converging sets its unsettled reason. No lit
 *  resource, switch nor metric: while the code is absent no probe is rigged and the lighting reads
 *  the sky light's irradiance — the image of `bounce: false`. */
export const BOUNCE_SLOT: PassSlot = {
  family: 'bounce',
  points: [],
  wanted: bounceWanted,
  settles: 'screenProbes',
}
