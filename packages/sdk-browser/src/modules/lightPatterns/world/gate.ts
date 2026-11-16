import type { SlotGate } from '../../../session/world/worldModules.ts'

/**
 * THE LIGHT PATTERNS MODULE'S WORD ON A WORLD'S IMAGES, one for the world's life, held with its
 * switches and handed by reference to every session it opens (`EngineContext.lightPatternsGate`),
 * so each reads it live (`lightPatternsDrawn`): whether the session's lamps wear the light
 * patterns they name (`drawn`) — written in place by the module's life alone (`createSlotLife`),
 * drawn before it, as the module is on by default. Not drawn, every lamp shines as one that wears
 * none, as a view that draws no light pattern shows them: no atlas drawn, no lamp evaluated apart
 * from it, no sun function for the fog, every lamp's entry none. The lamps keep the materials they
 * wear, worn again once it is drawn again.
 */
export const createLightPatternsGate = (): SlotGate => ({ drawn: true })
