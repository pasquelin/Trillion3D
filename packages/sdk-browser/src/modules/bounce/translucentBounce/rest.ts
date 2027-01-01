// The translucent light volume at rest: wanted, and read by nothing the image shows. Where all that would read it is a water well out of
// view, neither its passes nor its probe cache's are encoded; what they write is kept or made ready, so that the volume starts again in
// the very image that needs it.
import type { TranslucentBounceValues } from '../../../../../sdk-core/src/contracts/translucentBounceOptions.ts'
import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import { clamp, clampLowWins } from '../../../../../math/src/scalar/reals.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { readBesideBlends } from '../../../lighting/translucentBounce/settings.ts'
import type {
  CellWindow,
  TranslucentBounceGrid,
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
const restMargin = (v: TranslucentBounceValues) => REST_CELLS * v.translucentBounceGridPixelSize

const RECT = new Float64Array(4)

/** The cells about those a surface reads the filter's result is carried from while the view moves: the history mixes the cells beside at each image, a tenth
 *  less of them each time. */
const HISTORY_CELLS = 2

/** The cells about a surface that make its light what the whole grid would: the one its read mixes, those the filter averages about that one, and
 *  `HISTORY_CELLS`. */
const cellsAbout = (v: TranslucentBounceValues) =>
  1 +
  (v.translucentBounceSpatialFilter ? v.translucentBounceSpatialFilterSampleCount : 0) +
  (v.translucentBounceTemporalReprojection ? HISTORY_CELLS : 0)

/** The cells this image makes, into `out`: those about the water (`cellsAbout`) where the water alone reads them, none for one far enough from the image for the
 *  volume to rest (`REST_CELLS`), at least one on each axis; else all of
 *  `grid`. The water's own cells keep their history: a point of it lay in these cells at the image before too. */
export function cellsRead(
  out: CellWindow,
  rt: WebgpuPagesRuntime,
  v: TranslucentBounceValues,
  grid: Pick<TranslucentBounceGrid, 'x' | 'y'>,
) {
  const alone = !readBesideBlends(rt) && onlyWater(rt),
    rect = alone ? waterRect(RECT, rt, restMargin(v)) : undefined,
    about = cellsAbout(v)
  for (let axis = 0; axis < 2; axis++) {
    // A surface reads the grid by its place in the image: a cell is the share of it the grid cuts, not a whole number of pixels.
    const cells = axis ? grid.y : grid.x,
      size = rt.gpu.targetSize[axis]!,
      first = rect ? Math.floor((rect[axis]! * cells) / size) - about : 0,
      end = rect ? ceilDiv(rect[axis + 2]! * cells, size) + about : cells
    out[axis] = clampLowWins(first, 0, cells - 1)
    out[axis + 2] = clamp(end, 1, cells)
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
  !readBesideBlends(rt) && onlyWaterFar(rt, restMargin(v))
