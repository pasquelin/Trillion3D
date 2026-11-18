import {
  VIEW_PROBE_RULES,
  type ViewProbeOptions,
} from '../../../../sdk-core/src/bounce/viewProbeOptions.ts'
import { resolveViewProbes } from '../../../../sdk-core/src/bounce/viewProbeResolve.ts'
import {
  REFLECTION_RULES,
  type ReflectionOptions,
  type ReflectionSettings,
  type WaterFrontSettings,
} from '../../../../sdk-core/src/contracts/reflectionOptions.ts'
import { resolveReflections } from '../../../../sdk-core/src/contracts/reflectionResolve.ts'
import { settingsWatch } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { reflectionsRun } from '../../modules/reflections/world/engine.ts'

/** Whether two asks of the front layer are the same: both none, or equal in each of their seven values. */
const sameWater = (a: WaterFrontSettings | undefined, b: WaterFrontSettings | undefined) =>
  a === b ||
  (!!a &&
    !!b &&
    a.block[0] === b.block[0] &&
    a.block[1] === b.block[1] &&
    a.reconstruction === b.reconstruction &&
    a.temporal === b.temporal &&
    a.bilateral === b.bilateral &&
    a.sceneTraces === b.sceneTraces &&
    a.distantTraces === b.distantTraces)

/** What the reflections' settings are read from: a context that holds them as options, and the
 *  traced reflections module's word (`reflectionsRun`). */
type ReflectionReadOptions = ReflectionOptions &
  ViewProbeOptions &
  Parameters<typeof reflectionsRun>[0]

/**
 * THE ONE READER OF THE REFLECTIONS' SETTINGS (`reflectionOptions.ts`): from a context that holds them as options
 * — the reflections' own and the view probes' they share (the scene trace's switch, the bias, the longest
 * ray) —, each image asks and gets the settings of the last image back while no value moved:
 * nothing is resolved, nothing allocated. The traced reflections module is a switch over
 * `reflectionQuality` read here and nowhere else: while it is off (`reflectionsRun`) the settings
 * resolve as `reflectionQuality: 'off'` whatever it says — the trace, the front layer's, the march
 * through the field and the lobes as that level holds them —, and as written once it runs again.
 * A reader made for a session's images (`traceReady`, `reflectionsTraceReady`) reads them so too
 * until the trace's code is held and its kernels landed (and the front stage its front layer is
 * drawn with, where it traces one): the module turned on after the first image
 * draws the image of the module off, no frame held, until the kernels' landing, told once
 * (`askReflectionKernels`), swaps the trace in — never a view lit from a reflection no ray traced. A
 * reader made with none (`wordSettingsOf`: the row's wanted, the kernels' ask, the programs' choice
 * at the preparation) reads the module's word alone: what the session's images trace once it holds
 * them.
 */
export function createReflectionSettingsReader(traceReady?: () => boolean) {
  const own = settingsWatch(REFLECTION_RULES)
  const probes = settingsWatch(VIEW_PROBE_RULES)
  let held: ReflectionSettings | undefined, heldWater: WaterFrontSettings | undefined
  let heldRuns = true
  return (options: ReflectionReadOptions, water?: WaterFrontSettings) => {
    const values = own.read(options)
    const shared = probes.read(options)
    const runs = reflectionsRun(options) && (traceReady?.() ?? true)
    if (!held || own.moved || probes.moved || runs !== heldRuns || !sameWater(water, heldWater)) {
      heldRuns = runs
      const read = runs ? values : { ...values, reflectionQuality: 'off' as const }
      held = resolveReflections(read, resolveViewProbes(shared), water)
      // A copy: the caller may write the one it hands in again.
      heldWater = water && { ...water, block: [water.block[0], water.block[1]] }
    }
    return held
  }
}

/** Each holder's reader made with none (`createReflectionSettingsReader`): made once a holder, so a
 *  frame that reads it allocates nothing. */
const wordReaders = new WeakMap<object, ReturnType<typeof createReflectionSettingsReader>>()

/** The reflections' settings of the context `holder` holds as the traced reflections module's word
 *  sets them, the session's readiness aside: what its images trace once it holds the trace's code
 *  and kernels — read by the row's wanted, the kernels' ask and the programs' choice at the
 *  preparation. Allocation-free once its reader is made. */
export function wordSettingsOf(holder: { context: ReflectionReadOptions }) {
  let read = wordReaders.get(holder)
  if (!read) wordReaders.set(holder, (read = createReflectionSettingsReader()))
  return read(holder.context)
}

/** Whether the settings of `holder` trace the transparents' front layer
 *  (`ReflectionSettings.frontLayer`) as the module's word sets them (`wordSettingsOf`) — none while
 *  the traced reflections module is off —: what the front stage is compiled for, before any image
 *  reads the reflections' own reader. */
export const tracesFrontLayer = (holder: { context: ReflectionReadOptions }) =>
  wordSettingsOf(holder).frontLayer
