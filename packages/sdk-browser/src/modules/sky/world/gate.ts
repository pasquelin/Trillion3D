import type { SlotGate } from '../../../session/world/worldModules.ts'
import type { EngineContext } from '../../../session/engine/types.ts'

/**
 * THE SKY MODULE'S WORD ON A WORLD'S IMAGES, one for the world's life, held with its switches and
 * handed by reference to every session it opens (`EngineContext.skyGate`), so each reads it live
 * (`skyRuns`): whether the session's images may draw with the sky's code (`drawn`) — the sky
 * light's capture, the clouds, their shadow maps and the backdrop — written in place by the
 * module's life alone (`createSlotLife`), not drawn before it, as the module is off by default.
 * Not drawn, the row of the pass slots wants no image, nothing of the sky's code is fetched nor
 * held, and the sky's code, once arrived, follows no word: the image of a world whose sky module is
 * off. What the world gives the session of the module's parts (`Engine.applySky`) says what the
 * code draws once it runs.
 */
export const createSkyGate = (): SlotGate => ({ drawn: false })

/** Whether the sky module runs for the session of `context`: its world's word (`skyGate`), read
 *  live — on where no world opened the session, which draws the word it is given. The one reading
 *  of the module's word. Allocation-free. */
export const skyRuns = (context: Pick<EngineContext, 'skyGate'>) => context.skyGate?.drawn !== false
