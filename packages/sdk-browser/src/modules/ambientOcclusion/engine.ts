// The ambient occlusion's door: what the renderer reads of it while its code may be absent — its
// row of the pass slots (`AMBIENT_OCCLUSION_SLOT`), and whether an image casts its ray-traced
// method's rays, for which the surface atlas's lighting keeps the image's scene trace
// (`rayTracedAoTraced`). Its code, the passes, their programs and the view's state, is the
// `ambientOcclusion` family's (`./aoCode.ts`), fetched as the preparation starts where its image
// would want it (`PassSlot.early`), else by the first image that wants it. What the
// lighting reads of the occlusion whatever it draws — the texture's format, its stand-in, the read
// and the application in the lit passes — is the lighting's (`lighting/deferred/`).
import type { PassSlot } from '../../frame/slots/passSlot.ts'
import { occlusionIdleMetric, occlusionWanted } from './wanted.ts'

export { rayTracedAoTraced } from './rayTraced/rayTracedAoGate.ts'

/** The occlusion's row of the pass slots: drawn at the `occlusion` point, the lighting's texture
 *  (`DirectLightResources.ambientOcclusion`) its to fill, its history's convergence the
 *  `occlusion` reason, its metric `ambientOcclusion`, read while its code is absent as the code reads
 *  it for a view that draws none (`occlusionIdleMetric`); its code fetched as the preparation
 *  starts (`early`, #1677). */
export const AMBIENT_OCCLUSION_SLOT: PassSlot = {
  family: 'ambientOcclusion',
  points: ['occlusion'],
  fills: ['ambientOcclusion'],
  settles: 'occlusion',
  metric: 'ambientOcclusion',
  idleMetric: occlusionIdleMetric,
  wanted: occlusionWanted,
  early: occlusionWanted,
}
