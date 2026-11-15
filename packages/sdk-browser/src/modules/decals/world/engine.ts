/**
 * The decals' world door to the core: the module's word on a world's decals (`DecalsGate`), which
 * the world's switches hold and every session it opens reads, and the module's life turns (a slot
 * module's, `session/world/slotLife.ts`). It reaches none of the decals' code: their passes load
 * behind the code families (`check:module-borders`), and the renderer reads their row through
 * `../engine.ts`.
 */
export { createDecalsGate, type DecalsGate } from './gate.ts'
