import type { SlotGate } from '../../../session/world/worldModules.ts'

/**
 * THE LIGHT FUNCTIONS MODULE'S WORD ON A WORLD'S IMAGES, one for the world's life, held with its
 * switches and handed by reference to every session it opens (`EngineContext.lightFunctionsGate`),
 * so each reads it live (`lightFunctionsDrawn`): whether the session's lamps wear the light
 * functions they name (`drawn`) — written in place by the module's life alone (`createSlotLife`),
 * drawn before it, as the module is on by default. Not drawn, every lamp shines as one that wears
 * none, as a view that draws no light function shows them: no atlas drawn, no lamp evaluated apart
 * from it, no sun function for the fog, every lamp's entry none. The lamps keep the materials they
 * wear, worn again once it is drawn again.
 */
export const createLightFunctionsGate = (): SlotGate => ({ drawn: true })
