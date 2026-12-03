import type { ViewProbeSettings } from '../../../../../sdk-core/src/bounce/viewProbeOptions.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { createSettingsReader } from './settingsReader.ts'

/** The view's reader of its view probes' settings, made once: the store of their kernels reads through it (`viewProbeStoreOf`,
 *  `storeOf.ts`), and a read of the settings alone makes no store. */
export function viewProbeSettingsReaderOf(rt: Pick<WebgpuPagesRuntime, 'bounce'>) {
  return (rt.bounce.screenSettings ??= createSettingsReader())
}

/** The view probes' settings of the view, as the session holds them, resolved once while no value moved (`store.read`): what the
 *  probe cache of the world's probes follows (`../../../modules/bounce/cache/probeCache.ts`). */
export function viewProbeSettingsOf(rt: WebgpuPagesRuntime): ViewProbeSettings {
  return viewProbeSettingsReaderOf(rt)(rt.context)
}

/** Gives back the view's view probes: the store disposed, and the store and the reader of the settings both dropped. */
export function releaseViewProbes(
  bounce: Pick<WebgpuPagesRuntime['bounce'], 'screen' | 'screenSettings'>,
) {
  bounce.screen?.dispose()
  bounce.screen = undefined
  bounce.screenSettings = undefined
}
