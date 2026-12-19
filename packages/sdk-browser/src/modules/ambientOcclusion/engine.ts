// The ambient occlusion's door: what the renderer reads of it while its code may be absent — its
// row of the pass slots (`AMBIENT_OCCLUSION_SLOT`), and whether an image casts its ray-traced
// method's rays, for which the surface atlas's lighting keeps the image's scene trace
// (`rayTracedAoTraced`). Its code, the passes, their programs and the view's state, is the
// `ambientOcclusion` family's (`./aoCode.ts`), fetched as the preparation starts where its image
// would want it (`ambientOcclusionAhead`), else by the first image that wants it. What the
// lighting reads of the occlusion whatever it draws — the texture's format, its stand-in, the read
// and the application in the lit passes — is the lighting's (`lighting/deferred/`).
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { PassSlot } from '../../frame/slots/passSlot.ts'
import { families } from '../../session/host/families.ts'
import { occlusionIdleMetric, occlusionWanted } from './wanted.ts'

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

/** The occlusion's code fetched as the preparation of the session `rt` starts, where its image
 *  would draw it (`occlusionWanted`, the row's own reading): on its way beside the preparation's
 *  steps, where it was asked only at their end, as the first image's passes were (`askPassSlots`),
 *  a round trip after them (#1677). Nothing awaited: the preparation's end waits for it as for any
 *  row it wants. A session whose occlusion is off, or whose view draws no light, fetches nothing. */
export function ambientOcclusionAhead(rt: WebgpuPagesRuntime) {
  if (occlusionWanted(rt)) families.ambientOcclusion.get()
}
