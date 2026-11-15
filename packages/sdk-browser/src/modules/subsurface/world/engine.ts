/**
 * The subsurface scattering's world door to the core: the module's word on a world's images
 * (`SubsurfaceGate`), which the world's switches hold and every session it opens reads, and the
 * module's life turns (a slot module's, `session/world/slotLife.ts`). It reaches none of the
 * scattering's code: its passes load behind the code families (`check:module-borders`), and the
 * renderer reads its row through `../engine.ts`.
 */
export { createSubsurfaceGate, type SubsurfaceGate } from './gate.ts'
