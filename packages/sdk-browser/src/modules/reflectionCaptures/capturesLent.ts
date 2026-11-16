// The reflection captures' look at an image submitted and their start of the one due, as the
// renderer's sky light step calls them between two images (`frame/render/encodeSkyLight.ts`,
// `skyLightSubmitted`, through `reflectionCapturesLooked` and `reflectionCaptureStarted`): lent by
// the `reflectionCaptures` family's code as it loads (`./reflectionCapturesCode.ts`), none before.
// Read side, always loaded: while the code is absent the runtime holds no capture, so the image
// finds none due and the lighting reads none (`ContractKey.captureless`), as one whose setting
// turns the captures off.
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type {
  reflectionCapturesSubmitted,
  startReflectionCapture,
} from './encodeReflectionCapture.ts'

/** What the code lends: its look at the image submitted and its start of the capture due. */
interface CapturesLent {
  readonly submitted: typeof reflectionCapturesSubmitted
  readonly start: typeof startReflectionCapture
}

/** What the code lent, none before it arrived. */
let lent: CapturesLent | undefined

/** Lends the code's look and start (`reflectionCapturesSubmitted`, `startReflectionCapture`): told
 *  once, by the code as its family loads it. */
export const lendReflectionCaptures = (code: CapturesLent) => void (lent = code)

/** The main view's image of `rt` was submitted: the captures looked at by their code
 *  (`reflectionCapturesSubmitted`), whether one is due; none while the code is absent. */
export const reflectionCapturesLooked = (rt: WebgpuPagesRuntime) => lent?.submitted(rt) ?? false

/** The capture the last look found due drawn aside by the code (`startReflectionCapture`); nothing
 *  while the code is absent, whose look finds none due. */
export const reflectionCaptureStarted = (rt: WebgpuPagesRuntime) => void lent?.start(rt)
