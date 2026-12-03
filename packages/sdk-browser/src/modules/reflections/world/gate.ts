import type { SlotGate } from '../../../session/world/worldModules.ts'
import type { EngineContext } from '../../../session/engine/types.ts'
import { slotGateRuns } from '../../../session/moduleGates.ts'

/**
 * THE TRACED REFLECTIONS MODULE'S WORD ON A WORLD'S IMAGES, one for the world's life, held with its
 * switches and handed by reference to every session it opens (`EngineContext.reflectionsGate`), so
 * each reads it live (`reflectionsRun`): whether the session's views may trace what their surfaces
 * reflect (`drawn`) — written in place by the module's life alone (`createSlotLife`), drawn before
 * it, as the module is on by default. A switch over `reflectionQuality`: drawn, it decides, as it does
 * in a session opened with none, one no world opened. Not drawn, the settings resolve as
 * `reflectionQuality: 'off'` whatever it says, the row of the pass slots wants no image and nothing
 * is traced.
 */
export const createReflectionsGate = (): SlotGate => ({ drawn: true })

/** Whether the traced reflections module runs for the session of `context`: its world's word
 *  (`reflectionsGate`), read live — on where no world opened the session. The one reading of the
 *  module's word, which the reflections' settings reader (`lighting/reflections/settings.ts`), the
 *  row of the pass slots, the reading of the code the renderer calls, the code's own ask and the
 *  debug view of the reflection rays share. Allocation-free. */
export const reflectionsRun = (context: Pick<EngineContext, 'reflectionsGate'>) =>
  slotGateRuns(context.reflectionsGate)
