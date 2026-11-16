import type { ScreenProbeSettings } from '../../../../../sdk-core/src/bounce/screenProbeOptions.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { createSettingsReader } from './settingsReader.ts'

/** The view's reader of its screen probes' settings, made once: the store of their kernels reads through it (`screenProbeStoreOf`,
 *  `storeOf.ts`), and a read of the settings alone makes no store. */
export function screenProbeSettingsReaderOf(rt: Pick<WebgpuPagesRuntime, 'bounce'>) {
  return (rt.bounce.screenSettings ??= createSettingsReader())
}

/** The screen probes' settings of the view, as the session holds them, resolved once while no value moved (`store.read`): what the
 *  radiance cache of the world's probes follows (`../../../modules/bounce/cache/radianceCache.ts`). */
export function screenProbeSettingsOf(rt: WebgpuPagesRuntime): ScreenProbeSettings {
  return screenProbeSettingsReaderOf(rt)(rt.context)
}

/** Gives back the view's screen probes: the store disposed, and the store and the reader of the settings both dropped. */
export function releaseScreenProbes(
  bounce: Pick<WebgpuPagesRuntime['bounce'], 'screen' | 'screenSettings'>,
) {
  bounce.screen?.dispose()
  bounce.screen = undefined
  bounce.screenSettings = undefined
}
