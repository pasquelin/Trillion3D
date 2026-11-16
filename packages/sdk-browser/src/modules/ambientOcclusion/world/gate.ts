import type { SlotGate } from '../../../session/world/worldModules.ts'

/**
 * THE AMBIENT OCCLUSION MODULE'S WORD ON A WORLD'S IMAGES, one for the world's life, held with its
 * switches and handed by reference to every session it opens (`EngineContext.ambientOcclusionGate`),
 * so each reads it live (`occlusionRuns`): whether the session's views may draw the screen-space
 * occlusion (`drawn`) — written in place by the module's life alone (`createSlotLife`), drawn
 * before it, as the module is on by default. A switch over the occlusion's settings: drawn, they
 * decide, as they do in a session opened with none, one no world opened. Not drawn, no view draws
 * it whatever they say, its ray-traced method's included: no pass, no target, no program, the
 * lighting applying none (its stand-in bound, the view's word 0), and the occlusion's row of the
 * pass slots wants no image, so its code is never fetched (`../wanted.ts`).
 */
export const createAmbientOcclusionGate = (): SlotGate => ({ drawn: true })
