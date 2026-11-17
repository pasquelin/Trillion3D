import {
  OIT_PASS_SPLIT,
  readOrderIndependentTranslucencySetting as readOit,
} from '../../../../../sdk-core/src/contracts/orderIndependentTranslucencyOptions.ts'
import type { SlotGate } from '../../../session/world/worldModules.ts'
import type { EngineContext } from '../../../session/engine/types.ts'
import { slotGateRuns } from '../../../session/moduleGates.ts'

/**
 * THE SORTED TRANSLUCENCY MODULE'S WORD ON A WORLD'S IMAGES, one for the world's life, held with its
 * switches and handed by reference to every session it opens (`EngineContext.sortedTranslucencyGate`),
 * so each reads it live (`sortedTranslucencyRuns`): whether the session's views may sort the layers a
 * pixel collects (`drawn`) — written in place by the module's life alone (`createSlotLife`), drawn
 * before it, as the module is on by default. A switch over the project switch `sortedTranslucentPixels`:
 * drawn, it decides, as it does in a session opened with none, one no world opened. Not drawn, the
 * layers are blended whatever it says — the blend programs are built without the stage that collects,
 * as for `sortedTranslucentPixels: false` —, the row of the pass slots wants no image and nothing is sorted.
 */
export const createSortedTranslucencyGate = (): SlotGate => ({ drawn: true })

/** Whether the sorted translucency module runs for the session of `context`: its world's word
 *  (`sortedTranslucencyGate`), read live — on where no world opened the session. The one reading of
 *  the module's word, which the world's variant of the blend programs, the row of the pass slots,
 *  the code's own ask and draw and the object shadow's fold of the depth share. Allocation-free. */
export const sortedTranslucencyRuns = (context: Pick<EngineContext, 'sortedTranslucencyGate'>) =>
  slotGateRuns(context.sortedTranslucencyGate)

/** Whether the sorting is asked now in the session of `rt`: the sorted translucency module running
 *  (`sortedTranslucencyRuns`), the project switch and the run-time switch on, the separate
 *  translucency among the passes (every layer of the engine is drawn apart from the lit image). The
 *  module or the project switch turned off draws the layers blended at once, whatever programs are
 *  in place until those built without the stage land (`followBlendWorld`). The one reading of it,
 *  which the sorting's own ask and draw (`prepareOit`) and the object shadow's fold of the depth into
 *  its table (`sortsFoldedDepth`) share. Allocation-free. */
export const oitAsked = (rt: { readonly context: EngineContext }) =>
  sortedTranslucencyRuns(rt.context) &&
  readOit(rt, 'sortedTranslucentPixels') &&
  readOit(rt, 'sortedTranslucentPixelsEnabled') &&
  (readOit(rt, 'oitPassType') & OIT_PASS_SPLIT) !== 0
