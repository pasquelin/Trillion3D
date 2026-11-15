/**
 * THE SUBSURFACE MODULE'S WORD ON A WORLD'S IMAGES, one for the world's life, held with its switches
 * and handed by reference to every session it opens (`EngineContext.subsurfaceGate`), so each reads
 * it live: whether the session's views scatter the light under the surfaces of a subsurface model
 * (`drawn`) — written in place by the module's life alone (`createSlotLife`), drawn before it. Not
 * drawn, such a surface is a declaration lit as a plain one: no pass, no target, no program, and the
 * scattering's row of the pass slots wants no image, so its code is never fetched (`../wanted.ts`).
 */
export interface SubsurfaceGate {
  drawn: boolean
}

/** A world's gate on its subsurface scattering (`SubsurfaceGate`), drawn. */
export const createSubsurfaceGate = (): SubsurfaceGate => ({ drawn: true })
