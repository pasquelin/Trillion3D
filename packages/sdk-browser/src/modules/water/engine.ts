// The single-layer water's door: what the renderer reads of it — the predicates the frame, the
// lights and the shadows decide by (whether an image draws water, its depth ahead of the marking and
// that depth marked, the sun kept apart, its reflection's trace and front layer); where the camera
// stands against it (`waterViewOf`), which orders the sky, the fog and the layers about it; the bytes
// its targets cost and their release at a session's close; its exclusion volumes and their table,
// which the front layer and the object shadows bind; and what other owners' programs are built with
// — the blend program's water stage and its pipelines, the body's lane, the group and format the
// clouds and the front pass bind. Its passes, their own programs, their groups and the view's uniform
// stand apart, under `./passes/`.
export { waterBytes } from './waterBytes.ts'
export { programAsks, withWaterBody } from './waterBodyLane.ts'
export { WATER_EXCLUSION_WGSL, waterTableLayout } from './waterExclusionTable.ts'
export {
  waterExclusionRevision,
  waterExclusionVolumes,
  waterTableGroup,
} from './waterExclusions.ts'
export { WATER_GROUP, WATER_SPECULAR_FORMAT } from './waterLayout.ts'
export { createWaterPipelines, type WaterPipelines } from './waterPipelines.ts'
export { waterFrontOf, waterTraces } from './waterReflection.ts'
export { waterWgsl } from './waterStageWgsl.ts'
export {
  disposeWaterTargets,
  waterDepthMarked,
  waterDepthPrepassWanted,
  waterSeparates,
  waterWanted,
  type WaterTargets,
} from './waterTargets.ts'
export { waterViewOf } from './waterView.ts'
