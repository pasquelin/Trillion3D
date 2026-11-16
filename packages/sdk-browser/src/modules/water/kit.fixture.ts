// The single-layer water's kit: what the tests and fixtures outside its folder read of it beyond
// its door (`./engine.ts`) — the layout of its passes' group, a tile's side, its own programs on a
// device and their texts —, and its code loaded as its family loads it. Light: the session its pass
// slot's tests draw it in, which loads the whole fake device, is `./waterSession.fixture.ts`.
export { waterGroupLayout } from './waterPipelines.ts'
export { WATER_TILE_PIXELS } from './waterLayout.ts'
export { waterScenePipelines } from './passes/waterSceneStages.ts'
export { waterCopyShader, waterMaskShader } from './passes/waterPassWgsl.ts'
export { SUN_SHADOW_WGSL } from './passes/waterSunShadow.ts'
export { waterTileKernels } from './passes/waterTileWgsl.ts'


/** The water's code, loaded as its family loads it (`session/host/families.ts`): for a test that
 *  serves the family itself (`frame/slots/passSlot.fixture.ts`, `servedFamily`). */
export const loadWaterCode = () => import('./passes/waterCode.ts')
