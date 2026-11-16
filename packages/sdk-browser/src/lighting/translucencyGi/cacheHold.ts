// What the translucency volume's own radiance cache keeps between two images, and its release,
// apart from its pass (`cache.ts`): the frame's metrics give it back at a device's loss whatever
// the bounce does, and read no kernel of it.
import type { ScreenProbeSettings } from '../../../../sdk-core/src/bounce/screenProbeOptions.ts'
import type { WebgpuBounceState } from '../../frame/backend/state/bounce.ts'
import type { ProbeHold } from '../../modules/bounce/probes/hold.ts'

/** What the volume keeps of its own cache between two images; its pool is marked from the cells' mark alone, no image surface. */
export interface TranslucencyCacheHold extends ProbeHold {
  /** The screen probes' settings object and the numbers (`INPUTS`, `cache.ts`) `shape`, `shapeKey` and `settings` were made from: made again when one moved. */
  readonly followed: { screen: ScreenProbeSettings | undefined; inputs: Float64Array }
}

/** The probes given back, and any being made forgotten (the making ends with `hold.making` changed). */
export function dropTranslucencyCache(hold: TranslucencyCacheHold) {
  hold.probes?.dispose()
  hold.probes = hold.key = hold.making = undefined
}

/** The cache given back, now. */
export function releaseTranslucencyCache(bounce: WebgpuBounceState) {
  if (bounce.translucency) dropTranslucencyCache(bounce.translucency)
}
