// The sky light's capture as other families compose it (a code door, `scripts/check/module-doors.ts`):
// the reflection captures draw, filter and keep their cubes as the sky light's capture does
// (`../reflectionCaptures/`), and the planar reflections ask their pipelines the way it does
// (`../planarReflections/`) — a chunk those families share with the sky's, out of the renderer.
export { askedPipelines } from './skyLight/askedPipelines.ts'
export { createFilterStage, filter, mipChain, type FilterStage } from './skyLight/captureFilter.ts'
export { writeBlock } from './skyLight/captureInputs.ts'
export { faceViewCamera } from './skyLight/captureScene.ts'
export { cubeFilterLayouts, cubeFilterStages } from './skyLight/cubeFilterPipelines.ts'
export {
  cubeFaceTargets,
  cubeMipView,
  filterBindGroup,
  storageMip,
  wholeCube,
  wholeCubeArray,
} from './skyLight/cubeViews.ts'
