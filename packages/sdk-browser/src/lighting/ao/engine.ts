// The ambient occlusion's door: what the renderer reads of it while its code may be absent — its
// row of the pass slots (`AMBIENT_OCCLUSION_SLOT`), the format of the texture the lighting binds
// in its place (`AO_OCCLUSION_FORMAT`), and whether an image casts its ray-traced method's rays,
// for which the surface cache's lighting keeps the image's scene trace (`rayTracedAoTraced`). Its code, the passes, their programs and the view's state, is
// the `ambientOcclusion` family's (`./aoCode.ts`), fetched by the first image that wants it.
import type { PassSlot } from '../../frame/slots/passSlot.ts'
import { occlusionIdleMetric, occlusionWanted } from './wanted.ts'

export { AO_OCCLUSION_FORMAT } from './layout.ts'
export { rayTracedAoTraced } from './rayTraced/rayTracedAoGate.ts'

/** The occlusion's row of the pass slots: drawn at the `occlusion` point, the lighting's texture
 *  (`DirectLightResources.ambientOcclusion`) its to fill, its history's convergence the
 *  `occlusion` reason, its metric `ambientOcclusion`, read while its code is absent as the code reads
 *  it for a view that draws none (`occlusionIdleMetric`). */
export const AMBIENT_OCCLUSION_SLOT: PassSlot = {
  family: 'ambientOcclusion',
  points: ['occlusion'],
  fills: ['ambientOcclusion'],
  settles: 'occlusion',
  metric: 'ambientOcclusion',
  idleMetric: occlusionIdleMetric,
  wanted: occlusionWanted,
}
