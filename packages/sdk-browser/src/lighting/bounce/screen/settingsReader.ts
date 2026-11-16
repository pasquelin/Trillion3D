// The view probes' settings as a view reads them, apart from the store of their kernels: a settings read
// makes no store, and the store reads through the view's one reader (`settingsOf.ts`).
import { settingsWatch } from '../../../../../sdk-core/src/contracts/settingRules.ts'
import {
  LIGHTING_DATA_FORMAT_RULES,
  type LightingDataFormatOptions,
} from '../../../../../sdk-core/src/contracts/lightingDataFormatOptions.ts'
import {
  VIEW_PROBE_RULES,
  resolveViewProbes,
  type ViewProbeOptions,
  type ViewProbeSettings,
} from '../../../../../sdk-core/src/bounce/viewProbeOptions.ts'

/** The settings of the probes, read again where an option moved. */
export function createSettingsReader() {
  const watch = settingsWatch(VIEW_PROBE_RULES)
  const lightWatch = settingsWatch(LIGHTING_DATA_FORMAT_RULES)
  let settings: ViewProbeSettings | undefined
  return (options: ViewProbeOptions & LightingDataFormatOptions) => {
    const values = watch.read(options)
    const { lightingDataFormat } = lightWatch.read(options)
    if (watch.moved || lightWatch.moved || !settings)
      settings = resolveViewProbes(values, lightingDataFormat)
    return settings
  }
}

/** A view's reader of its view probes' settings (`createSettingsReader`). */
export type ViewProbeSettingsReader = ReturnType<typeof createSettingsReader>
