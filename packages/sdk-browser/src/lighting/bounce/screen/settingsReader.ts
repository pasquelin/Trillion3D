// The screen probes' settings as a view reads them, apart from the store of their kernels: a settings read
// makes no store, and the store reads through the view's one reader (`settingsOf.ts`).
import { settingsWatch } from '../../../../../sdk-core/src/contracts/settingRules.ts'
import {
  LIGHTING_DATA_FORMAT_RULES,
  type LightingDataFormatOptions,
} from '../../../../../sdk-core/src/contracts/lightingDataFormatOptions.ts'
import {
  SCREEN_PROBE_RULES,
  resolveScreenProbes,
  type ScreenProbeOptions,
  type ScreenProbeSettings,
} from '../../../../../sdk-core/src/bounce/screenProbeOptions.ts'

/** The settings of the probes, read again where an option moved. */
export function createSettingsReader() {
  const watch = settingsWatch(SCREEN_PROBE_RULES)
  const lightWatch = settingsWatch(LIGHTING_DATA_FORMAT_RULES)
  let settings: ScreenProbeSettings | undefined
  return (options: ScreenProbeOptions & LightingDataFormatOptions) => {
    const values = watch.read(options)
    const { lightingDataFormat } = lightWatch.read(options)
    if (watch.moved || lightWatch.moved || !settings)
      settings = resolveScreenProbes(values, lightingDataFormat)
    return settings
  }
}

/** A view's reader of its screen probes' settings (`createSettingsReader`). */
export type ScreenProbeSettingsReader = ReturnType<typeof createSettingsReader>
