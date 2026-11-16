import type { SlotGate } from '../../../session/world/worldModules.ts'
import type { EngineContext } from '../../../session/engine/types.ts'
import { slotGateRuns } from '../../../session/moduleGates.ts'

/**
 * THE FOG MODULE'S WORD ON A WORLD'S IMAGES, one for the world's life, held with its switches and
 * handed by reference to every session it opens (`EngineContext.fogGate`), so each reads it live
 * (`fogRuns`): whether the session's views may draw the volumetric fog's volume and the local fog
 * volumes (`drawn`) — written in place by the module's life alone (`createSlotLife`), drawn before
 * it, as the module is on by default. A switch over the fog's settings and the scene's fog: drawn,
 * they decide, as they do in a session opened with none, one no world opened. Not drawn, no volume
 * is built and no local fog volume is drawn whatever they say, the fog's row of the pass slots wants
 * no image, so its code is never fetched; the height fog's analytic law is drawn all the same.
 */
export const createFogGate = (): SlotGate => ({ drawn: true })

/** Whether the fog module runs for the session of `context`: its world's word (`fogGate`), read
 *  live — on where no world opened the session. The one reading of the module's word, which the
 *  fog's row of the pass slots, its code and the scene's medium share (`sceneMedium`).
 *  Allocation-free. */
export const fogRuns = (context: Pick<EngineContext, 'fogGate'>) => slotGateRuns(context.fogGate)
