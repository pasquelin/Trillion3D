import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { WebgpuRunState } from '../../frame/backend/state/run.ts'
import { DEVICE_ANSWERS } from './names.ts'

// The census of the images a session held empty (`FrameMetrics.imagesHeldEmpty`, `heldEmptyByAnswer`,
// `heldOn`): what it opens with, and each held-empty image of its main view counted. A leaf beside the
// names it counts by: the session's state (`../../frame/backend/state/runState.ts`) and the hold
// (`../../frame/loop/hold.ts`) both read it.

/** The census a session keeps in its run state. */
type HeldCensus = Pick<
  WebgpuRunState,
  'imagesHeldEmpty' | 'heldEmptyByAnswer' | 'heldEmptyOn' | 'programsAskedBefore'
>

/** No image held empty yet, the table never written (a held image replaces it). */
const NONE_HELD = Object.freeze({})

/** What a session opens with: no image held empty, no program asked before a first image
 *  (`followFirstImage`). */
export const newHeldCensus = (): HeldCensus => ({
  imagesHeldEmpty: 0,
  heldEmptyByAnswer: NONE_HELD,
  heldEmptyOn: -1,
  programsAskedBefore: 0,
})

/** A held image of the drawn view that drew nothing (`run.heldEmpty`): the main view's counted
 *  (`run.imagesHeldEmpty`) under the answer it was held on (`run.heldOn`), its table made anew
 *  (`run.heldEmptyByAnswer`: a reader keeps what it read). Asked by a held-empty image alone. */
export function noteHeldEmpty(rt: WebgpuPagesRuntime) {
  const { run, views } = rt
  if (views.active !== views.main) return
  const answer = DEVICE_ANSWERS[run.heldOn],
    byAnswer = run.heldEmptyByAnswer
  run.imagesHeldEmpty++
  run.heldEmptyOn = run.heldOn
  run.heldEmptyByAnswer = { ...byAnswer, [answer]: (byAnswer[answer] ?? 0) + 1 }
}
