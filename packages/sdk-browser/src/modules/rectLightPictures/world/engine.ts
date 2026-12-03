/**
 * The rect light pictures' world door to the core: the module's word on a world's images
 * (`SlotGate`), which the world's switches hold and every session it opens reads, and the module's
 * life turns (`session/world/slotLife.ts`). It reaches none of the pictures' code: the renderer
 * reads their frame's step through `../engine.ts`.
 */
export { createRectLightPicturesGate } from './gate.ts'
