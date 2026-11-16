import type { SlotGate } from '../../../session/world/worldModules.ts'
import type { EngineContext } from '../../../session/engine/types.ts'
import { slotGateRuns } from '../../../session/moduleGates.ts'

/**
 * THE BAKED LIGHT MODULE'S WORD ON A WORLD'S IMAGES, one for the world's life, held with its
 * switches and handed by reference to every session it opens (`EngineContext.bakedLightGate`), so
 * each reads it live (`bakedLightRuns`): whether the session reads the light baked into its cache
 * (`drawn`) — written in place by the module's life alone (`createSlotLife`), drawn before it, as
 * the module is on by default. A switch over the `volumetricLightmap` setting: drawn, the setting
 * decides, as it does in a session opened with none, one no world opened. Not drawn, the lightmap is
 * neither read from the cache nor made, every reader of it answering black — the image a scene
 * baked with none draws —, whatever the setting says.
 */
export const createBakedLightGate = (): SlotGate => ({ drawn: true })

/** Whether the baked light module runs for the session of `context`: its world's word
 *  (`bakedLightGate`), read live — on where no world opened the session. The one reading of the
 *  module's word, which the session's opening read of the file, the lightmap's frame step and the
 *  session's following of a turn share. Allocation-free. */
export const bakedLightRuns = (context: Pick<EngineContext, 'bakedLightGate'>) =>
  slotGateRuns(context.bakedLightGate)
