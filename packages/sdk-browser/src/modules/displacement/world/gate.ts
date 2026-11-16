import type { SlotGate } from '../../../session/world/worldModules.ts'
import type { EngineContext } from '../../../session/engine/types.ts'
import { slotGateRuns } from '../../../session/moduleGates.ts'

/**
 * THE DISPLACEMENT MODULE'S WORD ON A WORLD'S IMAGES, one for the world's life, held with its
 * switches and handed by reference to every session it opens (`EngineContext.displacementGate`), so
 * each reads it live (`displacementRuns`): whether the session's views may tessellate their displaced
 * surfaces (`drawn`) — written in place by the module's life alone (`createSlotLife`), drawn before
 * it, as the module is on by default. A switch over the `tessellation` setting and the scene's
 * displaced materials: drawn, they decide, as they do in a session opened with none, one no world
 * opened. Not drawn, nothing is tessellated whatever they say: the displaced surfaces are drawn
 * flat by the ordinary raster and cast flat into the shadow maps, the image of `tessellation` off;
 * its row of the pass slots wants no image, so its code is never fetched, and no raster holds an
 * instance.
 */
export const createDisplacementGate = (): SlotGate => ({ drawn: true })

/** Whether the displacement module runs for the session of `context`: its world's word
 *  (`displacementGate`), read live — on where no world opened the session, or where a stand-in
 *  runtime names no context. The one reading of the module's word, which every reader of the
 *  tessellation shares through `displacementOn` (`../wanted.ts`). Allocation-free. */
export const displacementRuns = (context: Pick<EngineContext, 'displacementGate'> | undefined) =>
  slotGateRuns(context?.displacementGate)
