/**
 * The baked light's world door to the core and the session: the module's word on a world's images
 * (`SlotGate`), which the world's switches hold, every session it opens reads (`bakedLightRuns`) and
 * the module's life turns (`session/world/slotLife.ts`). It reaches none of the lightmap's code: the
 * renderer reads its frame step through `../engine.ts`.
 */
export { createBakedLightGate } from './gate.ts'
