import type { SlotGate } from '../../../session/world/worldModules.ts'
import type { EngineContext } from '../../../session/engine/types.ts'
import { slotGateRuns } from '../../../session/moduleGates.ts'

/**
 * THE PLANAR REFLECTIONS MODULE'S WORD ON A WORLD'S IMAGES, one for the world's life, held with its
 * switches and handed by reference to every session it opens (`EngineContext.planarReflectionsGate`),
 * so each reads it live (`planarReflectionsRun`): whether the session may draw the scene's planar
 * reflections (`drawn`) — written in place by the module's life alone (`createSlotLife`), drawn
 * before it, as the module is on by default. Not drawn, no mirrored view is drawn nor laid — the
 * image a scene holding none draws —, and their row of the pass slots wants no image; the scene's
 * planar reflections stay declared.
 */
export const createPlanarReflectionsGate = (): SlotGate => ({ drawn: true })

/** Whether the planar reflections module runs for the session of `context`: its world's word
 *  (`planarReflectionsGate`), read live — on where no world opened the session. The one reading of
 *  the module's word, which the planar reflections' row of the pass slots and their code's drawing
 *  of the mirrored views share. Allocation-free. */
export const planarReflectionsRun = (context: Pick<EngineContext, 'planarReflectionsGate'>) =>
  slotGateRuns(context.planarReflectionsGate)
