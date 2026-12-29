// The translucent light volume at rest: wanted, and read by nothing the image shows. Where all that would read it is a water well out of
// view, neither its passes nor its probe cache's are encoded; what they write is kept or made ready, so that the volume starts again in
// the very image that needs it.
import type { TranslucentBounceValues } from '../../../../../sdk-core/src/contracts/translucentBounceOptions.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { readBesideBlends } from '../../../lighting/translucentBounce/settings.ts'
import { onlyWaterFar } from '../../water/engine.ts'

/**
 * The cells past the image's edge a water must lie for the volume to rest. A cell takes its history where its point lay in the image
 * before, none off its edge: the cells of a water that comes into view are new, whether the volume was made before or not. What a rest
 * loses is the history of the cells the images before held; each image reads it one cell further at most, at a tenth less each time, so
 * from this far it reaches the water's cells weaker than the volume's own precision.
 * A water put back in view at once, by a page that had removed it, starts its cells anew too.
 */
const REST_CELLS = 8

/** Whether the volume, wanted (`wanted`), rests this image: the same answer all through it. */
export const volumeRests = (rt: WebgpuPagesRuntime, v: TranslucentBounceValues) =>
  !readBesideBlends(rt) && onlyWaterFar(rt, REST_CELLS * v.translucentBounceGridPixelSize)
