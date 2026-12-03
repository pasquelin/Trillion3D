import type { SlotGate } from '../../../session/world/worldModules.ts'
import type { EngineContext } from '../../../session/engine/types.ts'
import { slotGateRuns } from '../../../session/moduleGates.ts'

/**
 * THE SHADOWS MODULE'S WORD ON A WORLD'S IMAGES, one for the world's life, held with its switches
 * and handed by reference to every session it opens (`EngineContext.shadowsGate`), so each reads it
 * live (`shadowsRun`): whether the session's lights may take a shadow (`drawn`) — written in place
 * by the module's life alone (`createSlotLife`), drawn before it, as the module is on by default. A
 * switch over `shadowQuality`: drawn, it decides, as it does in a session opened with none, one no
 * world opened. Not drawn, no light takes a shadow whatever it says (`shadowsWanted`) — the image
 * of `shadowQuality: 0`, the contact and body shadows with it —, the row of the pass slots wants
 * no image and nothing of the shadows is held.
 */
export const createShadowsGate = (): SlotGate => ({ drawn: true })

/** Whether the shadows module runs for the session of `context`: its world's word (`shadowsGate`),
 *  read live — on where no world opened the session. The one reading of the module's word, which
 *  the shadows' gate (`lighting/shadows/pagedShadow/frame/pagedShadowGates.ts`, `shadowsWanted`) folds in.
 *  Allocation-free. */
export const shadowsRun = (context: Pick<EngineContext, 'shadowsGate'>) =>
  slotGateRuns(context.shadowsGate)
