// What the translucency volume's own radiance cache keeps between two images, and its release,
// apart from its pass (`cache.ts`): the lights' encode gives it back where the image works no probe
// whatever the bounce does, and the bounce's release at its stop and the session's close
// (`releaseBounce`), both by one rule (`releaseTranslucencyCache`); neither reads a kernel of it.
import type { ScreenProbeSettings } from '../../../../sdk-core/src/bounce/screenProbeOptions.ts'
import type { WebgpuBounceState } from '../../frame/backend/state/bounce.ts'
import type { ProbeHold } from '../../modules/bounce/engine.ts'
import { retireOrDestroy } from '../../gpu/core/frameRetire.ts'

/** What the volume keeps of its own cache between two images; its pool is marked from the cells' mark alone, no image surface. */
export interface TranslucencyCacheHold extends ProbeHold {
  /** The screen probes' settings object and the numbers (`INPUTS`, `cache.ts`) `shape`, `shapeKey` and `settings` were made from: made again when one moved. */
  readonly followed: { screen: ScreenProbeSettings | undefined; inputs: Float64Array }
}

/** The probes of `hold` let go now, a making under way forgotten (it ends with `hold.making`
 *  changed), and retired on `device` (`retireOrDestroy`): an image held may still bind them, and
 *  what the hold makes next is never given back with them. */
export function retireTranslucencyCache(
  hold: TranslucencyCacheHold,
  device: GPUDevice | undefined,
) {
  const { probes } = hold
  hold.probes = hold.key = hold.making = undefined
  if (probes) retireOrDestroy(device, { destroy: probes.dispose })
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
