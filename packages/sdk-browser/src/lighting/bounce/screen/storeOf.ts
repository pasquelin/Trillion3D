import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { CAUSE } from '../../../diagnostic/why/names.ts'
import { screenProbeSettingsReaderOf } from './settingsOf.ts'
import { createScreenProbeStore } from '../../../modules/bounce/screen/store.ts'

type StoreHolder = Pick<WebgpuPagesRuntime, 'bounce' | 'run' | 'diag'>

/** Kernels of the screen probes landed after an image was drawn without them: the resources moved, so a view at rest draws again. */
const kernelsLanded = (rt: StoreHolder) => rt.run.gate.resourcesChanged(CAUSE.screenProbes)

/** Kernels of the screen probes the device refused: every image is lit without the probes from then on (the sky light's irradiance),
 *  which is said once, as an error, with the device's words. */
const kernelsRefused = (rt: StoreHolder, why: string) =>
  rt.diag.engineDiagnostic('screen-probes-refused', why, { kind: 'error' })

/** The view's screen probe store, made with its hearers (`kernelsLanded`, `kernelsRefused`): a view never rests on the sky light's
 *  stand-in for probes whose kernels have landed, nor on it silently for probes the device refused. It reads the settings through the
 *  view's one reader (`screenProbeSettingsReaderOf`). */
const makeStore = (rt: StoreHolder) =>
  createScreenProbeStore(
    () => kernelsLanded(rt),
    (why) => kernelsRefused(rt, why),
    screenProbeSettingsReaderOf(rt),
  )

/** The view's screen probe store, made once (`makeStore`): an ask of a store that stands creates nothing, the hearers' closures made
 *  with the store alone. */
export const screenProbeStoreOf = (rt: StoreHolder) =>
  rt.bounce.screen ?? (rt.bounce.screen = makeStore(rt))

/** The view's screen probe store once it stands, for a reader that takes it where it is and makes none of its own: it stands from the
 *  first read of the view's settings on (`screenProbeSettingsReaderOf`), and is made then at its first ask, else none. */
export const screenProbeStoreHeld = (rt: StoreHolder) =>
  rt.bounce.screenSettings ? screenProbeStoreOf(rt) : undefined
