import type { EngineCamera } from '../../camera/engineCamera.ts'
import { viewState } from '../backend/state/viewState.ts'

/** The eye, then the point the view vectors leave from, or the direction an orthographic view looks along (`EngineCamera.viewPoint`). */
const EYE = 3,
  WORDS = EYE + 4

/** Where each view last looked from, at the precision the GPU reads it. */
const looked = viewState<Float32Array>(() => {})

/**
 * WHETHER THE VIEW DRAWN MOVED SINCE ITS OWN LAST IMAGE (#1598): the tiles a probe is traced in and its cost follow the eye, so a view that
 * moved is a move of the bounce's probes (`followProbeInputs`), and so is a view's first image. Each view is judged against itself: the
 * probes are the scene's, so two still views drawn in turn — a placed view beside the main one — read as one camera that jumps from one to the other
 * would keep the probes' series open, and neither would ever hold.
 */
export function probeViewMoved(
  gpu: { viewKey?: object },
  { eye, viewPoint }: Pick<EngineCamera, 'eye' | 'viewPoint'>,
) {
  let last = looked.get(gpu)
  if (!last) looked.set(gpu, (last = new Float32Array(WORDS).fill(NaN)))
  let moved = false
  for (let k = 0; k < WORDS; k++) {
    const now = Math.fround(k < EYE ? eye[k]! : viewPoint[k - EYE]!)
    if (last[k] === now) continue
    last[k] = now
    moved = true
  }
  return moved
}
