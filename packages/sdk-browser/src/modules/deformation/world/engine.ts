/**
 * The deformation's world door to the core: the module's word on a world's sessions (`SlotGate`),
 * which the world's switches hold and every session it opens reads, and the module's life that
 * turns it (`createDeformationLife`). It reaches none of the deformation's code: its stage loads
 * behind the code families (`check:module-borders`), and the renderer reads the rest through
 * `../engine.ts`.
 */
export { createDeformationGate, createDeformationLife } from './gate.ts'
