/**
 * The reflection captures' world door to the core and the renderer: the module's word on a world's
 * images (`SlotGate`), which the world's switches hold, every session it opens reads
 * (`reflectionCapturesRun`) and the module's life turns (a slot module's,
 * `session/world/slotLife.ts`). It reaches none of the captures' code: their passes load behind the
 * code families (`check:module-borders`), and the renderer reads their row through `../engine.ts`.
 */
export { createReflectionCapturesGate, reflectionCapturesRun } from './gate.ts'
