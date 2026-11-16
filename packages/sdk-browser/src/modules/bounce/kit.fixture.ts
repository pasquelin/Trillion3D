// The bounce's kit: what the tests, fixtures, proofs and bench outside its folder read of it beyond
// its door (`./engine.ts`) — the screen probes' kernels and their store, the meshes' fields stage's
// kernels and the scene stage's texts.
export { kernelShapeOf, screenProbeSources } from './screen/kernels.ts'
export { screenProbeKernelsOf } from './screen/kernelStore.ts'
export { meshStageKernel } from './screen/meshStageKernel.ts'
export { traceMeshShader } from './screen/traceMeshWgsl.ts'
export {
  TRACE_SCENE_BINDINGS,
  TRACE_SCENE_HIT,
  traceMeshSceneEntries,
  traceSceneEntries,
} from './screen/traceSceneWgsl.ts'
