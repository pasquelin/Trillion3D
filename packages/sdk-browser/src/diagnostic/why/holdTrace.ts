import { taaRuns } from '../../frame/backend/state/renderScale.ts'
import { lobesHeld } from '../../frame/prepare/lobesTarget.ts'
import { litProgramAwaitedWhy } from '../../frame/prepare/contractLight.ts'
import { heldCompiles, pipelinesCompiling } from '../../lighting/deferred/compileLedger.ts'
import { unsettledReasons } from '../../frame/loop/unsettled.ts'
import { everyImageTerms } from '../../frame/loop/everyImage.ts'
import { targetsRetryInMs } from '../../frame/loop/targetsRetry.ts'
import { surfaceAtlasWhy } from '../../lighting/surfaceAtlas/frame.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import {
  DEVICE_ANSWER,
  DEVICE_ANSWERS,
  DRAWN_BECAUSE,
  EVERY_IMAGE_TERMS,
  FRAME_VERDICTS,
} from './names.ts'
import { nameAt } from './naming.ts'

/**
 * Why a frame was drawn rather than held (`holdWebgpuFrame`), said as a trace — a session whose
 * `diagnosticDetail` asks past the summary —: the hold's decision, its `verdict` (`VERDICT`) and the
 * reason it drew by (`because`, `BECAUSE`, the term that drew a quiet view among them), every work
 * still unsettled by name (`unsettled`, the decision's own mask), every term that draws the view
 * again (`everyImage`, `everyImageTerms`), the compiles in flight, the temporal pass running, the
 * hold witness (`stable`, the revisions it kept and compared, the signature of the last frame),
 * the surface atlas and the lobes. A still view that never holds names the term that keeps
 * moving; a session without traces reads nothing. Taken as the hold decides, the state it read then
 * (`noteDrawnFrame`), and traced once the image is submitted (`traceDrawnFrame`).
 */
export function noteDrawnFrame(
  rt: WebgpuPagesRuntime,
  verdict: number,
  because: number,
  unsettled: number,
) {
  const { gate } = rt.run,
    { hold } = gate
  const d = decidedOf(rt.run, hold.sample.length)
  d.asked = true
  d.frame = rt.run.frame
  d.verdict = verdict
  d.because = because
  d.unsettled = unsettled
  d.stable = hold.stable
  d.same = hold.same(gate.revisions)
  Object.assign(d.revisions, gate.revisions)
  d.signature.set(hold.sample)
  d.taaRuns = taaRuns(rt)
}

/** The hold's decision of a run's image under way, its cheap inputs as it read them
 *  (`noteDrawnFrame`), written in place: traced once the image is submitted (`traceDrawnFrame`),
 *  dropped where it is not (`dropDrawnFrame`). The trace itself is built only where it is sent. */
type Decided = {
  asked: boolean
  frame: number
  verdict: number
  because: number
  unsettled: number
  stable: boolean | undefined
  same: boolean
  revisions: Record<string, number>
  signature: Float64Array
  taaRuns: boolean
}

/** Each run's decision record, made at its first traced decision. */
const decisions = new WeakMap<object, Decided>()

/** `run`'s decision record, of a signature of `length` values. */
function decidedOf(run: object, length: number) {
  let d = decisions.get(run)
  if (!d || d.signature.length !== length) {
    d = {
      ...{ asked: false, frame: 0, verdict: -1, because: -1, unsettled: 0 },
      ...{ stable: undefined, same: false, revisions: {}, taaRuns: false },
      signature: new Float64Array(length),
    }
    decisions.set(run, d)
  }
  return d
}

/** The image the hold asked was submitted: its decision, as the hold took it, traced — built only
 *  where the trace takes it; what the decision did not read (the terms, the atlas, the compiles,
 *  the lobes) read now. */
export function traceDrawnFrame(rt: WebgpuPagesRuntime) {
  const d = decisions.get(rt.run)
  if (!d?.asked) return
  d.asked = false
  const { blendState } = rt
  rt.diag.traceDiagnostic('frame-drawn', 'Why the frame was drawn, not held', () => ({
    frame: d.frame,
    verdict: FRAME_VERDICTS[d.verdict],
    because: DRAWN_BECAUSE[d.because],
    term: nameAt(EVERY_IMAGE_TERMS, d.because),
    stable: d.stable,
    sameRevisions: d.same,
    revisions: { ...d.revisions },
    signature: Array.from(d.signature),
    reasons: unsettledReasons(d.unsettled),
    taaRuns: d.taaRuns,
    everyImage: everyImageTerms(rt),
    surfaceAtlas: surfaceAtlasWhy(rt),
    compiling: pipelinesCompiling(rt.gpu.device),
    lobes: { blended: blendState.lobed, held: lobesHeld(rt) },
  }))
}

/** The image the hold asked was not drawn: its decision is traced by none. */
export function dropDrawnFrame(rt: WebgpuPagesRuntime) {
  const d = decisions.get(rt.run)
  if (d) d.asked = false
}

/** What a frame held on an answer waits for (`holdWebgpuFrame`), said as a trace: the hold's
 *  `verdict` (`VERDICT`) and the answer it was held on (`run.heldOn`), the labels of the compiles
 *  the frames wait for, which the record lacks, and, held on targets refused, the whole
 *  milliseconds before they are asked again (`targetsRetryInMs`, `null` else). */
export function traceHeldOnAnswer(rt: WebgpuPagesRuntime, verdict: number) {
  rt.diag.traceDiagnostic('frame-held-on-answer', 'What the held frame waits for', () => {
    const retry = rt.run.heldOn === DEVICE_ANSWER['targets refused'] ? targetsRetryInMs(rt) : -1
    return {
      frame: rt.run.frame,
      verdict: FRAME_VERDICTS[verdict],
      answer: nameAt(DEVICE_ANSWERS, rt.run.heldOn),
      compiles: heldCompiles(rt.gpu.device),
      retryInMs: retry >= 0 ? retry : null,
      // Held on the lit program: which one, and why (`litProgramAwaitedWhy`).
      litProgram: rt.run.heldOn === DEVICE_ANSWER['lit program'] ? litProgramAwaitedWhy(rt) : null,
    }
  })
}
