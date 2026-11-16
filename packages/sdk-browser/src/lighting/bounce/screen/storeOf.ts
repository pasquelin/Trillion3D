import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { CAUSE } from '../../../diagnostic/why/names.ts'
import { viewProbeSettingsReaderOf } from './settingsOf.ts'
import { createViewProbeStore } from './store.ts'

type StoreHolder = Pick<WebgpuPagesRuntime, 'bounce' | 'run' | 'diag'>

/** Kernels of the view probes landed after an image was drawn without them: the resources moved, so a view at rest draws again. */
const kernelsLanded = (rt: StoreHolder) => rt.run.gate.resourcesChanged(CAUSE.viewProbes)

/** Kernels of the view probes the device refused: every image is lit without the probes from then on (the sky light's irradiance),
 *  which is said once, as an error, with the device's words. */
const kernelsRefused = (rt: StoreHolder, why: string) =>
  rt.diag.engineDiagnostic('view-probes-refused', why, { kind: 'error' })

/** The view's view probe store, made with its hearers (`kernelsLanded`, `kernelsRefused`): a view never rests on the sky light's
 *  stand-in for probes whose kernels have landed, nor on it silently for probes the device refused. It reads the settings through the
 *  view's one reader (`viewProbeSettingsReaderOf`). */
const makeStore = (rt: StoreHolder) =>
  createViewProbeStore(
    () => kernelsLanded(rt),
    (why) => kernelsRefused(rt, why),
    viewProbeSettingsReaderOf(rt),
  )

/** The view's view probe store, made once (`makeStore`): an ask of a store that stands creates nothing, the hearers' closures made
 *  with the store alone. */
export const viewProbeStoreOf = (rt: StoreHolder) =>
  rt.bounce.screen ?? (rt.bounce.screen = makeStore(rt))

/** The view's view probe store once the view's settings were read (`viewProbeSettingsReaderOf`): from then on, made at its first
 *  ask (`viewProbeStoreOf`) where none stands yet; before, none, and none made. */
export const viewProbeStoreHeld = (rt: StoreHolder) =>
  rt.bounce.screenSettings ? viewProbeStoreOf(rt) : undefined
