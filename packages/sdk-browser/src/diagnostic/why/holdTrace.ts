import { taaRuns } from '../../frame/backend/state/renderScale.ts'
import { lobesHeld } from '../../frame/prepare/lobesTarget.ts'
import { heldCompiles, pipelinesCompiling } from '../../lighting/deferred/compileLedger.ts'
import { unsettledReasons } from '../../frame/loop/unsettled.ts'
import { everyImageTerms } from '../../frame/loop/everyImage.ts'
import { targetsRetryInMs } from '../../frame/loop/deviceAnswer.ts'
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
    { blendState } = rt
  asked.set(rt.run, {
    frame: rt.run.frame,
    verdict: FRAME_VERDICTS[verdict],
    because: DRAWN_BECAUSE[because],
    term: nameAt(EVERY_IMAGE_TERMS, because),
    stable: gate.hold.stable,
    sameRevisions: gate.hold.same(gate.revisions),
    revisions: { ...gate.revisions },
    signature: Array.from(gate.hold.sample),
    reasons: unsettledReasons(unsettled),
    taaRuns: taaRuns(rt),
    everyImage: everyImageTerms(rt),
    surfaceAtlas: surfaceAtlasWhy(rt),
    compiling: pipelinesCompiling(rt.gpu.device),
    lobes: { blended: blendState.lobed, held: lobesHeld(rt) },
  })
}

/** The hold's decision of each run's image under way, as it decided (`noteDrawnFrame`): traced
 *  once the image is submitted (`traceDrawnFrame`), dropped where it is not. */
const asked = new WeakMap<object, Record<string, unknown>>()

/** The image the hold asked was submitted: its decision, as the hold took it, traced. */
export function traceDrawnFrame(rt: WebgpuPagesRuntime) {
  const decided = asked.get(rt.run)
  if (!decided) return
  asked.delete(rt.run)
  rt.diag.traceDiagnostic('frame-drawn', 'Why the frame was drawn, not held', () => decided)
}

/** The image the hold asked was not drawn: its decision is traced by none. */
export const dropDrawnFrame = (rt: WebgpuPagesRuntime) => void asked.delete(rt.run)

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
    }
  })
}
