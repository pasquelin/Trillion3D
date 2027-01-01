/** The deformation's kit: what the tests and the GPU proofs outside the module read of it beyond
 *  its doors — a session's records and their layout, the per-image frame and the sources it
 *  reads, the skin palettes, the stage's WGSL and its bindings, the stage's code whole, the label
 *  module whole (each of its `…_PASS` labels), and the runtime fixture the shadow casters' proof
 *  deforms in. None of it reaches the whole fake device (`tests/kit/fakeDevice/fakeDevice.ts`).
 *  Test code (`*.fixture.ts`): only a test, a fixture, `bench/`, `scripts/` or `tests/` may import
 *  it (`check:module-borders`). */
export { ANIMATION_BANK_WGSL } from './bankWgsl.ts'
export { createDeformationCompute } from './compute.ts'
export {
  DEFORMATION_BINDING,
  DEFORMATION_COMPUTE_WGSL,
  deformationBindings,
} from './computeWgsl.ts'
export * as deformationCode from './deformationCode.ts'
export { deformationRuntime, unitRoot } from './deformationRuntime.fixture.ts'
export { createDeformationFrame, type Deformed } from './frame.ts'
export * as deformationLabels from './labels/pass.ts'
export {
  KIND_MORPH,
  KIND_SKIN,
  KIND_SOFT,
  KIND_WAVE,
  RECORD_HEAD,
  RECORD_WORD,
  recordLayout,
} from './layout.ts'
export { placementDeformation } from './placementSource.ts'
export { createSessionDeformation } from './session.ts'
export { createSkinPalettes } from './skinPalettes.ts'
export { deformedOf } from './source.ts'
export { boundsReach } from './bankScreen.ts'
export { tracedJobs } from './tracedMeshes.ts'
export { TRACED_JOB_WORDS, TRACED_MESH_WGSL } from './tracedMeshesWgsl.ts'
