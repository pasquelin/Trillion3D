// The displacement's kit: what the tests and fixtures outside its folder read of it beyond its doors
// (`./engine.ts`, `./shadows/engine.ts`) — the kernels' texts and what they are made of, the
// patterns' table, the graph masks of the dicing, the shadow maps' chain, its programs and texts, the
// uniform written as a pass writes it —, and its code loaded as its family loads it. Production
// files and a light fixture alone: no fixture of a device.
export { CHILDREN_WGSL, TESS_READ_PLAIN_WGSL } from './queueWgsl.ts'
export { diceSource } from './diceWgsl.ts'
export { planSource } from './planWgsl.ts'
export { seedSource } from './seedWgsl.ts'
export { splitSource } from './splitWgsl.ts'
export { diceMasks } from './diceMasks.ts'
export { patchSightWgsl, SIGHT_GONE, SIGHT_HIDDEN } from './sightWgsl.ts'
export { boxGrownByDisplacement } from './patchWgsl.ts'
export { CORNER_FACTORS_WGSL } from './viewWgsl.ts'
export * as domainWgsl from './domainWgsl.ts'
export * as patchWgsl from './patchWgsl.ts'
export { buildTessellationTable } from './table/build.ts'
export { writtenUniform } from './uniform.fixture.ts'
export { pagedShadowTessArgsSource, pagedShadowTessSource } from './shadows/shadowKernelsWgsl.ts'
export {
  PAGED_SHADOW_TESS_DICE_TESS_GROUP,
  pagedShadowTessDiceWgsl,
} from './shadows/shadowDiceWgsl.ts'
export { pagedShadowWindowFillSource } from './shadows/shadowWindowWgsl.ts'
export { PAGED_SHADOW_TESS_VIEW_WGSL } from './shadows/shadowViewWgsl.ts'
export { createShadowPrograms } from './shadows/shadowPrograms.ts'
export { pagedShadowMapTessellation } from './shadows/shadowChain.ts'

/** The displacement's code, loaded as its family loads it (`session/host/families.ts`): it lends the
 *  renderer the tessellation — the follow of a raster's instance and the shadow maps' chain — and
 *  the image tessellates from then on (`tessellationArrived`), for a test that drives the raster,
 *  the frame's asks or the shadow maps over displaced surfaces itself. */
export const loadDisplacementCode = () => import('./displacementCode.ts')
