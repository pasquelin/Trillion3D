import type { ScreenProbeSettings } from '../../../../../sdk-core/src/bounce/screenProbeOptions.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { CAUSE } from '../../../diagnostic/why/names.ts'
import { createScreenProbeStore } from './store.ts'

type StoreHolder = Pick<WebgpuPagesRuntime, 'bounce' | 'run'>

/** Kernels of the screen probes landed after an image was drawn without them: the resources moved, so a view at rest draws again. */
const kernelsLanded = (rt: StoreHolder) => rt.run.gate.resourcesChanged(CAUSE.screenProbes)

/** The view's screen probe store, made once with its hearer (`kernelsLanded`): a view never rests on the sky light's stand-in for
 *  probes whose kernels have landed. */
export function screenProbeStoreOf(rt: StoreHolder) {
  return (rt.bounce.screen ??= createScreenProbeStore(() => kernelsLanded(rt)))
}

/** The screen probes' settings of the view, as the session holds them, resolved once while no value moved (`store.read`): what the
 *  radiance cache of the world's probes follows (`../cache/radianceCache.ts`). */
export function screenProbeSettingsOf(rt: WebgpuPagesRuntime): ScreenProbeSettings {
  return screenProbeStoreOf(rt).read(rt.context)
}
