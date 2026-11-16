/**
 * The virtual textures' world door to the core: the module's word on a world's images
 * (`SlotGate`), which the world's switches hold and every session it opens reads, and the module's
 * life turns (`session/world/slotLife.ts`). It reaches none of the streaming's code: the renderer
 * reads it through `../engine.ts` and its parts' doors.
 */
export { createVirtualTexturesGate } from './gate.ts'
