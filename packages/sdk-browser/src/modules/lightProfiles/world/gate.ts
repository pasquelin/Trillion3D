import type { SlotGate } from '../../../session/world/worldModules.ts'

/**
 * THE LIGHT PROFILES MODULE'S WORD ON A WORLD'S IMAGES, one for the world's life, held with its
 * switches and handed by reference to every session it opens (`EngineContext.lightProfilesGate`),
 * so each reads it live (`lightProfilesOn`): whether the session's lamps wear the profiles they
 * name (`drawn`) — written in place by the module's life alone (`createSlotLife`), drawn before
 * it, as the module is on by default. Not drawn, every lamp shines as one with no profile, the
 * image a scene that names none draws: no profile file asked of the cache, no atlas, the lit
 * programs asked and bound as for such a scene (the stand-in). The lamps keep the profiles they
 * name, worn again once it is drawn again.
 */
export const createLightProfilesGate = (): SlotGate => ({ drawn: true })
