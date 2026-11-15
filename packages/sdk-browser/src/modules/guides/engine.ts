/**
 * The guides' light door to the rest of the engine: the world's guide set (`createGuideSet`) — the
 * declarations a page makes, held in the base download —, what reads which guides a set holds,
 * whether it shows one and marks the engine's own (`guidesHeld`, `anyGuideShown`, `engineGuide`),
 * the guides module's word on a set (`guidesGate`) and the life its hooks switch
 * (`createGuidesLife`), and the types of the pass and the pick the frame and the world's raycast
 * name. The pass, its packer and the pick load behind the code families (`guideCode.ts`), the
 * transform control's body behind its own (`transform/`), and the page's face is `index.ts`
 * (`check:module-borders`).
 */
export {
  anyGuideShown,
  createGuideSet,
  engineGuide,
  guidesGate,
  guidesHeld,
  type GuideHandle,
  type GuideSet,
  type Guides,
  type GuideShapeHandle,
} from './guideSet.ts'
export { createGuidesLife } from './guidesLife.ts'
export type { GuidePicked } from './guidePick.ts'
export type { PickView } from './guidePickView.ts'
export type { GuideViewer, WebgpuGuidePass } from './guidePass.ts'
