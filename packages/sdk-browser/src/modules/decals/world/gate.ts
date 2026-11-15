/**
 * THE DECALS MODULE'S WORD ON A WORLD'S DECALS, one for the world's life, held with its switches
 * and handed by reference to every session it opens (`EngineContext.decalsGate`), so each reads it
 * live: whether the session's views draw the decals of its scene (`drawn`) — written in place by
 * the module's life alone (`createDecalsLife`), drawn before it. Not drawn, every decal is a
 * declaration the frame passes by: none laid, no emission added, no program asked, and the decals'
 * row of the pass slots wants no image, so their code is never fetched (`../wanted.ts`).
 */
export interface DecalsGate {
  drawn: boolean
}

/** A world's gate on its decals (`DecalsGate`), drawn. */
export const createDecalsGate = (): DecalsGate => ({ drawn: true })
