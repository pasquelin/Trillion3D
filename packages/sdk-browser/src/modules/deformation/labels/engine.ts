/**
 * The deformation's light door to the core: its passes' labels, which the core's pass table files
 * (`DEFORMATION_PASSES`) and the renderer's metrics read the stage's time by (`DEFORMATION_PASS`),
 * without its code. Its one file imports no other of the deformation, so the core, which holds it,
 * holds nothing more of it (`check:module-borders`).
 */
export { DEFORMATION_PASS, DEFORMATION_PASSES } from './pass.ts'
