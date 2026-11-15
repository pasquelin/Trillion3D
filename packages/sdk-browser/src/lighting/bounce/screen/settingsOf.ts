import type { ScreenProbeSettings } from '../../../../../sdk-core/src/bounce/screenProbeOptions.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { CAUSE } from '../../../diagnostic/why/names.ts'
import { createScreenProbeStore } from './store.ts'

type StoreHolder = Pick<WebgpuPagesRuntime, 'bounce' | 'run' | 'diag'>

/** Kernels of the screen probes landed after an image was drawn without them: the resources moved, so a view at rest draws again. */
const kernelsLanded = (rt: StoreHolder) => rt.run.gate.resourcesChanged(CAUSE.screenProbes)

/** Kernels of the screen probes the device refused: every image is lit without the probes from then on (the sky light's irradiance),
 *  which is said once, as an error, with the device's words. */
const kernelsRefused = (rt: StoreHolder, why: string) =>
  rt.diag.engineDiagnostic('screen-probes-refused', why, { kind: 'error' })

/** The view's screen probe store, made once with its hearers (`kernelsLanded`, `kernelsRefused`): a view never rests on the sky light's
 *  stand-in for probes whose kernels have landed, nor on it silently for probes the device refused. */
export function screenProbeStoreOf(rt: StoreHolder) {
  return (rt.bounce.screen ??= createScreenProbeStore(
    () => kernelsLanded(rt),
    (why) => kernelsRefused(rt, why),
  ))
}

/** The screen probes' settings of the view, as the session holds them, resolved once while no value moved (`store.read`): what the
 *  radiance cache of the world's probes follows (`../cache/radianceCache.ts`). */
export function screenProbeSettingsOf(rt: WebgpuPagesRuntime): ScreenProbeSettings {
  return screenProbeStoreOf(rt).read(rt.context)
}
