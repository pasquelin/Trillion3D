// The cube captures' look at an image submitted and their start of the one due, as the
// renderer's sky light step calls them between two images (`frame/render/encodeSkyLight.ts`,
// `skyLightSubmitted`, through `engine.ts`' `cubeCapturesLooked` and `cubeCaptureStarted`): lent by
// the `cubeCaptures` family's code as it loads (`./cubeCapturesCode.ts`), none before.
// Read side, always loaded: while the code is absent the runtime holds no capture, so the image
// finds none due and the lighting reads none (`ContractKey.captureless`), as one whose setting
// turns the captures off.
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { cubeCapturesSubmitted, startCubeCapture } from './encodeCubeCapture.ts'

/** What the code lends: its look at the image submitted and its start of the capture due. */
interface CapturesLent {
  readonly submitted: typeof cubeCapturesSubmitted
  readonly start: typeof startCubeCapture
}

/** What the code lent, none before it arrived. */
let lent: CapturesLent | undefined

/** Lends the code's look and start (`cubeCapturesSubmitted`, `startCubeCapture`): told
 *  once, by the code as its family loads it. */
export const lendCubeCaptures = (code: CapturesLent) => void (lent = code)

/** The main view's image of `rt` was submitted: the captures looked at by their code
 *  (`cubeCapturesSubmitted`), whether one is due; `undefined` while the code is absent. */
export const capturesLookedByCode = (rt: WebgpuPagesRuntime) => lent?.submitted(rt)

/** The capture the last look found due drawn aside by the code (`startCubeCapture`); nothing
 *  while the code is absent, whose look finds none due. */
export const cubeCaptureStarted = (rt: WebgpuPagesRuntime) => void lent?.start(rt)
