/**
 * The shadows' world door to the core and the renderer: the module's word on a world's images
 * (`SlotGate`), which the world's switches hold, every session it opens reads (`shadowsRun`) and the
 * module's life turns (a slot module's, `session/world/slotLife.ts`). It reaches none of the
 * shadows' code: their passes load behind the code families (`check:module-borders`), and the
 * renderer reads their row through `../engine.ts`.
 */
export { createShadowsGate, shadowsRun } from './gate.ts'
