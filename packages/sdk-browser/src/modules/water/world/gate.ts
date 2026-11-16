import type { SlotGate } from '../../../session/world/worldModules.ts'

/**
 * THE WATER MODULE'S WORD ON A WORLD'S IMAGES, one for the world's life, held with its switches and
 * handed by reference to every session it opens (`EngineContext.waterGate`), so each reads it live
 * (`waterRuns`): whether the session's views may shade their single-layer water (`drawn`) —
 * written in place by the module's life alone (`createSlotLife`), drawn before it, as the module is
 * on by default. A switch over the session's `singleLayerWater` setting: drawn, the setting decides,
 * as it does in a session opened with none, one no world opened. Not drawn, a water surface is drawn
 * by no pass of its own whatever the setting says: no target, mask nor program of its passes, and
 * the water's row of the pass slots wants no image, so its code is never fetched.
 */
export const createWaterGate = (): SlotGate => ({ drawn: true })
