import type { SlotGate } from '../../../session/world/worldModules.ts'

/**
 * THE AUTOMATIC EXPOSURE MODULE'S WORD ON A WORLD'S IMAGES, one for the world's life, held with its
 * switches and handed by reference to every session it opens (`EngineContext.autoExposureGate`), so
 * each reads it live (`exposureMeasured`): whether the session's views may measure their exposure
 * (`drawn`) — written in place by the module's life alone (`createSlotLife`), drawn before it, as
 * the module is on by default. A switch over the scene's exposure and the session's
 * `exposureMethod`: drawn, they decide, as they do in a session opened with none, one no world
 * opened. Not drawn, nothing is measured whatever they say: an automatic exposure is held as the
 * manual method holds it, from the camera's settings, its row of the pass slots wants no image, so
 * its code is never fetched, and no view holds a measure.
 */
export const createAutoExposureGate = (): SlotGate => ({ drawn: true })
