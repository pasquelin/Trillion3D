// What the translucent light volume's own probe cache keeps between two images, and its release,
// apart from its pass (`cache.ts`): the lights' encode gives it back where the image works no probe
// whatever the bounce does, and the bounce's release at its stop and the session's close
// (`releaseBounce`), both by one rule (`releaseTranslucencyCache`); neither reads a kernel of it.
import type { ViewProbeSettings } from '../../../../sdk-core/src/bounce/viewProbeOptions.ts'
import type { WebgpuBounceState } from '../../frame/backend/state/bounce.ts'
import type { ProbeHold } from '../../modules/bounce/engine.ts'
import { retireDisposable } from '../../gpu/core/frameRetire.ts'

/** What the volume keeps of its own cache between two images; its pool is marked from the cells' mark alone, no image surface. */
export interface TranslucencyCacheHold extends ProbeHold {
  /** The view probes' settings object and the numbers (`INPUTS`, `cache.ts`) `shape`, `shapeKey` and `settings` were made from: made again when one moved. */
  readonly followed: { screen: ViewProbeSettings | undefined; inputs: Float64Array }
  /** The images that worked the probes, whichever view's: what a view's rest is counted from (`TranslucentBounceState.rest`). */
  worked: number
  /** What the probes hold is of a scene that was: the image that works them next gives them all back (`cache.ts`). */
  stale: boolean
}

/** The probes of `hold` let go now, a making under way forgotten (it ends with `hold.making`
 *  changed), and retired whole on `device` with their bytes (`retireDisposable`): an image held may
 *  still bind them, and what the hold makes next is never given back with them. */
export function retireTranslucencyCache(
  hold: TranslucencyCacheHold,
  device: GPUDevice | undefined,
) {
  const { probes } = hold
  hold.probes = hold.key = hold.making = undefined
  hold.stale = false
  retireDisposable(device, probes)
}

/** The cache given back, let go whole — the next image that wants one makes it anew — and its
 *  probes retired (`retireTranslucencyCache`). */
export function releaseTranslucencyCache(
  bounce: Pick<WebgpuBounceState, 'translucency'>,
  device: GPUDevice | undefined,
) {
  const hold = bounce.translucency
  if (!hold) return
  bounce.translucency = undefined
  retireTranslucencyCache(hold, device)
}
