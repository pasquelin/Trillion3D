// The view probes' settings as a view reads them, apart from the store of their kernels: a settings read
// makes no store, and the store reads through the view's one reader (`settingsOf.ts`).
import { settingsWatch } from '../../../../../sdk-core/src/contracts/settingRules.ts'
import {
  LIGHT_DATA_PACKING_RULES,
  type LightDataPackingOptions,
} from '../../../../../sdk-core/src/contracts/lightDataPackingOptions.ts'
import {
  VIEW_PROBE_RULES,
  type ViewProbeOptions,
  type ViewProbeSettings,
} from '../../../../../sdk-core/src/bounce/viewProbeOptions.ts'
import { resolveViewProbes } from '../../../../../sdk-core/src/bounce/viewProbeResolve.ts'

/** The settings of the probes, read again where an option moved. */
export function createSettingsReader() {
  const watch = settingsWatch(VIEW_PROBE_RULES)
  const lightWatch = settingsWatch(LIGHT_DATA_PACKING_RULES)
  let settings: ViewProbeSettings | undefined
  return (options: ViewProbeOptions & LightDataPackingOptions) => {
    const values = watch.read(options)
    const { lightDataPacking } = lightWatch.read(options)
    if (watch.moved || lightWatch.moved || !settings)
      settings = resolveViewProbes(values, lightDataPacking)
    return settings
  }
}

/** A view's reader of its view probes' settings (`createSettingsReader`). */
export type ViewProbeSettingsReader = ReturnType<typeof createSettingsReader>
