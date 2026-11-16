/**
 * The bounce's world door to the core and the renderer: the module's word on a world's images
 * (`SlotGate`), which the world's switches hold, every session it opens reads (`bounceRuns`) and the
 * module's life turns (a slot module's, `session/world/slotLife.ts`). It reaches none of the
 * bounce's code: its passes load behind the code families (`check:module-borders`), and the renderer
 * reads its row through `../engine.ts`.
 */
export { bounceRuns, createBounceGate } from './gate.ts'
