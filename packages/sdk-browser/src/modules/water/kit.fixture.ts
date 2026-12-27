// The thin water's kit: what the tests and fixtures outside its folder read of it beyond
// its door (`./engine.ts`) — the layout of its passes' group, a tile's side and its programs'
// texts —, and its code loaded as its family loads it. Light: the session its pass
// slot's tests draw it in, which loads the whole fake device, is `./waterSession.fixture.ts`.
export { waterGroupLayout } from './waterPipelines.ts'
export { waterLevelShader } from './levels.ts'
export { rippleImageShader } from './ripples/ripplesWgsl.ts'
export { WATER_TILE_PIXELS } from './waterLayout.ts'
export { waterCopyShader, waterMaskShader } from './passes/waterPassWgsl.ts'
export { waterFogCopyShader } from './passes/waterFogCopyWgsl.ts'
export { SUN_SHADOW_WGSL } from './passes/waterSunShadow.ts'
export { waterTileKernels } from './passes/waterTileWgsl.ts'
export { waterBedMotionWgsl } from './passes/waterBedMotionWgsl.ts'
export { waterMoversWgsl } from './passes/waterMoversWgsl.ts'
export { causticDrawShader, causticReachShader } from './caustics/causticsWgsl.ts'
export { causticKit } from './caustics/causticKit.ts'
export { encodeCaustics, imageCaustics, planImageCaustics } from './caustics/causticsPass.ts'
export {
  CAUSTIC_DRAW_WORDS,
  CAUSTIC_QUADS,
  CAUSTIC_REACH_KEPT,
  CAUSTIC_SLICES,
  CAUSTIC_WINDOWS,
} from './caustics/layout.ts'
export { lookDown, sheet } from './caustics/plan.fixture.ts'
export { imageRipples } from './ripples/ripples.ts'

/** The water's code, loaded as its family loads it (`session/host/families.ts`): for a test that
 *  serves the family itself (`frame/slots/passSlot.fixture.ts`, `servedFamily`). */
export const loadWaterCode = () => import('./passes/waterCode.ts')
