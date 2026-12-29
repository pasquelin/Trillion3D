// The translucent light volume at rest: wanted, and read by nothing the image shows. Where all that would read it is a water well out of
// view, neither its passes nor its probe cache's are encoded; what they write is kept or made ready, so that the volume starts again in
// the very image that needs it.
import type { TranslucentBounceValues } from '../../../../../sdk-core/src/contracts/translucentBounceOptions.ts'
import { alignDown, alignUp } from '../../../../../math/src/scalar/integers.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { readBesideBlends } from '../../../lighting/translucentBounce/settings.ts'
import {
  TRANSLUCENT_BOUNCE_GROUP,
  type CellWindow,
  type TranslucentBounceGrid,
} from '../../../lighting/translucentBounce/layout.ts'
import { onlyWater, onlyWaterFar, waterRect } from '../../water/engine.ts'

/**
 * The cells past the image's edge a water must lie for the volume to rest. A cell takes its history where its point lay in the image
 * before, none off its edge: the cells of a water that comes into view are new, whether the volume was made before or not. What a rest
 * loses is the history of the cells the images before held; each image reads it one cell further at most, at a tenth less each time, so
 * from this far it reaches the water's cells weaker than the volume's own precision.
 * A water put back in view at once, by a page that had removed it, starts its cells anew too.
 */
const REST_CELLS = 8

const RECT = new Float64Array(4)

/** The cells this image makes, into `out`: those that lie less than `REST_CELLS` from the water, in whole workgroups, where the water alone reads them; else
 *  all of `grid`. A cell that comes in takes no history, as one that comes into the image does: the margin is the one a water comes into view by. */
export function cellsRead(
  out: CellWindow,
  rt: WebgpuPagesRuntime,
  grid: Pick<TranslucentBounceGrid, 'x' | 'y' | 'shift'>,
) {
  const alone = !readBesideBlends(rt) && onlyWater(rt),
    rect = alone ? waterRect(RECT, rt) : undefined,
    cell = 2 ** grid.shift
  for (let axis = 0; axis < 2; axis++) {
    const cells = axis ? grid.y : grid.x
    out[axis] = 0
    out[axis + 2] = cells
    if (!rect) continue
    const first = alignDown(rect[axis]! / cell - REST_CELLS, TRANSLUCENT_BOUNCE_GROUP),
      end = alignUp(rect[axis + 2]! / cell + REST_CELLS, TRANSLUCENT_BOUNCE_GROUP)
    // None in the image: the volume starts again whole.
    if (first >= cells || end <= 0) continue
    out[axis] = Math.max(first, 0)
    out[axis + 2] = Math.min(end, cells)
  }
}

/** Whether every cell this image makes was made by the image before (`TranslucentBounceState.window`, `past`). */
export const cellsHeld = ({ window, past }: Record<'window' | 'past', CellWindow>) =>
  window[0]! >= past[0]! &&
  window[1]! >= past[1]! &&
  window[2]! <= past[2]! &&
  window[3]! <= past[3]!

/** Whether the volume, wanted (`wanted`), rests this image: the same answer all through it. */
export const volumeRests = (rt: WebgpuPagesRuntime, v: TranslucentBounceValues) =>
  !readBesideBlends(rt) && onlyWaterFar(rt, REST_CELLS * v.translucentBounceGridPixelSize)
