/**
 * The effects' door to the renderer: what the frame reads of the chain beside its passes — which
 * passes draw on each stage and whether the image shows them (`stagePlan.ts`), the programs asked
 * ahead, the view's settings of the kinds (`createKindSettings`), what a stage's passes read of the
 * frame —, the release of what a session holds of kinds the module switched off, and the display
 * rectangle a world box covers (`boxRect`), which the grass blades' laying reads. The passes'
 * code loads behind the code families (`effectCode.ts`); the core reads the module through
 * `world/engine.ts` alone (`check:module-borders`).
 */
export {
  askChainPrograms,
  askEffectPrograms,
  drawnDepthOfField,
  effectsShown,
  motionWanted,
  stagePlan,
  type PlanStage,
} from './stagePlan.ts'
export { createKindSettings, type KindSettings } from './kindSettings.ts'
export { askFusedVelocity } from './motionBlur/fusedAsk.ts'
export type {
  FusedBlend,
  OverlayFrame,
  ResolveFrame,
  ResolveTemporal,
  WebgpuEffects,
} from './webgpuKinds.ts'
export { releaseEffects } from './release.ts'
export { boxRect } from './rootsRect.ts'
