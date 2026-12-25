import type { EngineCamera } from '../../camera/engineCamera.ts'
import { viewState } from '../backend/state/viewState.ts'

/** The eye, then the point the view vectors leave from, or the direction an orthographic view looks along (`EngineCamera.viewPoint`), then
 *  the matrix the view frames the world by. */
const EYE = 3,
  FROM = EYE + 4,
  WORDS = FROM + 16

/** Where each view last looked from and what it framed, at the precision the GPU reads it. */
const looked = viewState<Float32Array>(() => {})

/** What a view did since its own last image: nothing, `VIEW_TURNED` — it frames something else from the same eye —, `VIEW_MOVED`, or both. */
export const VIEW_MOVED = 1,
  VIEW_TURNED = 2

/** `values` kept in `last` from the word `at`: whether one changed. */
function follow(last: Float32Array, at: number, values: ArrayLike<number>, count: number) {
  let changed = false
  for (let k = 0; k < count; k++) {
    const now = Math.fround(values[k]!)
    if (last[at + k] === now) continue
    last[at + k] = now
    changed = true
  }
  return changed
}

/**
 * WHETHER THE VIEW DRAWN MOVED OR TURNED SINCE ITS OWN LAST IMAGE (#1598): the tiles a probe is traced in and its cost follow the eye, so a
 * view that moved is a move of the bounce's probes (`followProbeInputs`), and so is a view's first image. One that turned about its eye, or
 * whose field changed, traces nothing again: it only reads other cells, and the probes behind it are let go in time (#1773). Each view is
 * judged against itself: the probes are the scene's, so two still views drawn in turn — a placed view beside the main one — read as one
 * camera that jumps from one to the other would keep the probes' series open, and neither would ever hold.
 */
export function probeViewChange(
  gpu: { viewKey?: object },
  { eye, viewPoint, viewProjection }: Pick<EngineCamera, 'eye' | 'viewPoint' | 'viewProjection'>,
) {
  let last = looked.get(gpu)
  if (!last) looked.set(gpu, (last = new Float32Array(WORDS).fill(NaN)))
  const eyeMoved = follow(last, 0, eye, EYE),
    pointMoved = follow(last, EYE, viewPoint, FROM - EYE),
    turned = follow(last, FROM, viewProjection, WORDS - FROM)
  return (eyeMoved || pointMoved ? VIEW_MOVED : 0) | (turned ? VIEW_TURNED : 0)
}
