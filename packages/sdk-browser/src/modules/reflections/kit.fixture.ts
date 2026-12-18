// The traced reflections' kit: what the tests, fixtures, proofs and bench outside its folder read of
// it beyond its door (`./engine.ts`) — the trace's program texts (its kernels, the scene stage, the
// closures' classification, the accumulation's filter, the traced translucency's trace,
// denoising and composition), its kernels and their encode, the hit shading's and the scene stage's kernels, the
// meshes' fields stage —, the runs of its texts in JavaScript (`scene.fixture.ts`,
// `sceneTrace.fixture.ts`, which hold no device) and the meshes' stage's run (`meshesRun.fixture.ts`).
export { REFLECTION_BILATERAL_WGSL } from './bilateralWgsl.ts'
export { hardwareOwnRayKernels, hardwareReflectionKernels } from './reflectionPipelines.ts'
export { createReflectionPipelines } from './reflectionStages.ts'
export { reflectionSceneTraceWgsl } from './sceneTrace.ts'
export { hitShadingKernels } from './hitShading/traceKernels.ts'
export { closureClassifyWgsl } from './trace/closureClassify.ts'
export { reflectionMeshKernel } from './trace/meshes.ts'
export { reflectionTraceShader } from './trace/trace.ts'
export { encodeReflectionTrace } from './trace/traceEncode.ts'
export {
  RTT_RESOLVE_ENTRY,
  RTT_SPATIAL_ENTRY,
  RTT_TEMPORAL_ENTRY,
  tracedTranslucencyDenoiseProgram,
} from './translucency/denoiseWgsl.ts'
export { TRACED_TRANSLUCENCY_COMPOSE_WGSL } from './translucency/composeWgsl.ts'
export { tracedTranslucencyProgram } from './translucency/traceWgsl.ts'
export { ringTap } from './bilateralTop.fixture.ts'
export { reflectionRunner, sceneFromDepth } from './scene.fixture.ts'
export { fogLights, sceneStage, UNCARDED } from './sceneTrace.fixture.ts'
export { MESHES_PROGRAM, meshRayRun } from './trace/meshesRun.fixture.ts'
