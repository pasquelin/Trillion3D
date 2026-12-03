import type { SlotGate } from '../../../session/world/worldModules.ts'

/**
 * THE RECT LIGHT PICTURES MODULE'S WORD ON A WORLD'S IMAGES, one for the world's life, held with
 * its switches and handed by reference to every session it opens
 * (`EngineContext.rectLightPicturesGate`), so each reads it live (`rectLightPicturesOn`): whether
 * the session's rectangle lights wear the pictures they name (`drawn`) — written in place by the
 * module's life alone (`createSlotLife`), drawn before it, as the module is on by default. Not
 * drawn, every rectangle shines as one that names no picture, the image a scene whose rectangles
 * name none draws: no atlas made nor drawn, none of its programs asked, the lit programs asked and
 * bound as for such a scene (the stand-in). The rectangles keep the pictures they name and the
 * pictures the host registered stay registered, worn again once it is drawn again.
 */
export const createRectLightPicturesGate = (): SlotGate => ({ drawn: true })
