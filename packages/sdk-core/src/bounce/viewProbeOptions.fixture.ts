import { resolveSettings } from '../contracts/settingRules.ts'
import {
  resolveViewProbes,
  VIEW_PROBE_RULES,
  type ViewProbeOptions,
} from './viewProbeOptions.ts'

/** The settings of the view probes a host's options name, resolved: what a test reads the numbers of a view from. */
export const viewProbeSettings = (options: ViewProbeOptions = {}) =>
  resolveViewProbes(resolveSettings(VIEW_PROBE_RULES, options))
