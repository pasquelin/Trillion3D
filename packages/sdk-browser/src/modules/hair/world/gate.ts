import type { SlotGate } from '../../../session/world/worldModules.ts'

/**
 * THE HAIR MODULE'S WORD ON A WORLD'S IMAGES, one for the world's life, held with its switches and
 * handed by reference to every session it opens (`EngineContext.hairGate`), so each reads it live
 * (`hairWanted`): whether the session's views may draw the hair strands (`drawn`) — written in
 * place by the module's life alone (`createSlotLife`), drawn before it, as the module is on by
 * default. A switch over the session's `hairStrands` setting: drawn, the setting decides, as it
 * does in a session opened with none, one no world opened. Not drawn, no strand is drawn, shadowed
 * nor laid whatever the setting says, nothing in their place: the strands' file is not read, their
 * passes hold nothing, and their row of the pass slots wants no image, so their code is never
 * fetched.
 */
export const createHairGate = (): SlotGate => ({ drawn: true })
