/**
 * THE SAMPLED LIGHTS MODULE'S WORD ON A WORLD'S IMAGES, one for the world's life, held with its
 * switches and handed by reference to every session it opens (`EngineContext.sampledLightsGate`), so
 * each reads it live (`followSampledLights`): whether the session's views are lit by the sampled
 * lighting (`drawn`) — written in place by the module's life alone (`createSlotLife`), off before its
 * first start, as the module is off by default. A session opened with none, one no world opened,
 * reads its own `sampledLights` setting instead. Not drawn, the lit passes walk the lights: no pass,
 * no target, no history, no program, and the sampled lighting's row of the pass slots wants no image,
 * so its code is never fetched (`../wanted.ts`).
 */
export interface SampledLightsGate {
  drawn: boolean
}

/** A world's gate on its sampled lighting (`SampledLightsGate`): no view lit by it until the module
 *  starts. */
export const createSampledLightsGate = (): SampledLightsGate => ({ drawn: false })
