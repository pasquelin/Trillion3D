/**
 * The water's world door to the core: the module's word on a world's images (`SlotGate`), which the
 * world's switches hold and every session it opens reads, and the module's life turns (a slot
 * module's, `session/world/slotLife.ts`). It reaches none of the water's code: its passes load
 * behind the code families (`check:module-borders`), and the renderer reads its row and its read
 * side through `../engine.ts`.
 */
export { createWaterGate } from './gate.ts'
export { CAUSTIC_LEAST_FALL } from './causticSun.ts'
