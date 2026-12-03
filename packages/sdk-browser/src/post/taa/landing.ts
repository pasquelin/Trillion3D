import type { TaaFrameState } from './frameState.ts'
import { resetHistory, stampFor } from '../../gpu/core/stampOnSubmit.ts'
import { historySamples, STILL_HISTORIES } from './historyWgsl.ts'
import { TEMPORAL_DEFAULTS } from '../../../../sdk-core/src/contracts/temporalOptions.ts'
import { dropFrames } from './historyFrames.ts'
import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { saturate } from '../../../../math/src/scalar/reals.ts'
import { sameMatrixBits } from '../../../../math/src/matrix/matrixElements.ts'
import { imagesToForget } from '../../lighting/bounce/screen/historyReady.ts'
import { NEVER_SEEN } from '../../frame/backend/state/previousCamera.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'

/** The history describes no image the view can still show — a view cut, new targets, the pass
 *  switched: dropped, and the jitter back to phase zero, so the new history starts on the
 *  sequence's first, best spread samples. */
export function dropTaaHistory(frame: TaaFrameState | undefined) {
  if (!frame) return
  // The images in flight drew on the history dropped: none of their stamps — on the state, on its
  // ring, one history (`linkHistories`) — is applied.
  resetHistory(frame, DROPPED)
  dropFrames(frame.ring)
}

/** What a dropped history holds (`dropTaaHistory`). */
const DROPPED: Partial<TaaFrameState> = {
  hasHistory: false,
  sample: 0,
  accumulated: 0,
  followedMotion: false,
  stood: 0,
  stoodKept: 0,
}

/** Drops the history of `frame` where its view was cut since the image it holds — the view's
 *  temporal `revision` (`gate.temporalRevision`) moved —, the revision noted: the temporal pass's
 *  entry and the velocity stage both follow it, so a view whose temporal pass is off measures no
 *  vector from the camera of the view before either. A view with no revision told cuts nothing. */
export function followViewCut(frame: TaaFrameState, revision: number | undefined) {
  if (revision === undefined || revision === frame.viewSeen) return
  dropTaaHistory(frame)
  frame.viewSeen = revision
}

/** Whether the camera of the image about to be drawn stood since the image the history holds: that
 *  image's camera kept (`TaaFrameState.before`, which the velocity stage sets for this image) and its
 *  view-projection this camera's to the bit. */
export const cameraStood = (frame: TaaFrameState, cam: EngineCamera) =>
  frame.hasHistory &&
  frame.before.image !== NEVER_SEEN &&
  sameMatrixBits(frame.before.viewProjection, cam.viewProjection)

/** Counts the image about to be drawn among those its camera stood in a row
 *  (`TaaFrameState.stood`): one more than the last image submitted left (`stoodKept`) where it
 *  stood (`cameraStood`), none where it moved or the history holds no image. Kept for the next once
 *  `encoder` is submitted (`stampFor`): an image dropped counts for none. */
export function standCamera(frame: TaaFrameState, cam: EngineCamera, encoder: GPUCommandEncoder) {
  frame.stood = cameraStood(frame, cam) ? frame.stoodKept + 1 : 0
  stampFor(encoder, frame).set('stoodKept', frame.stood)
}

/**
 * The whole histories beyond one a still pixel's history may weigh on this image (`stillReach`,
 * `resolveWgsl.ts`, through `TaaView.layers.w`), images drawn `render` pixels wide on a display
 * `display` wide: none until the camera has stood (`TaaFrameState.stood`) the images a history takes
 * to fill (`taaHistoryImages`), `STILL_HISTORIES − 1` once it has stood those a history takes to
 * forget the view before it (`taaForgettingImages`), in proportion between. A pixel's history the
 * camera's motion left keeps that motion's softer samples — its four, a quarter of a whole history,
 * when it fills again —: a reach of four at once would forget them four times slower and keep the
 * view softer for seconds after the camera stops; grown while a history of one forgets them, about
 * a fiftieth of the history is still theirs at full reach, by estimate. The pass gives it an image
 * where something moves alone (`layersOf`, `frame.ts`): a still image weighs one whole history, and
 * its view is held once a history of one forgot the view before (`taaConverging`).
 */
export function stillReachOf(
  frame: TaaFrameState,
  render: number,
  display: number,
  maxSamples = TEMPORAL_DEFAULTS.temporalHistorySampleCount,
) {
  const filled = taaHistoryImages(frame, render, display, maxSamples),
    forgotten = taaForgettingImages(frame, render, display, maxSamples)
  const grown = saturate((frame.stood - filled) / Math.max(forgotten - filled, 1))
  return (STILL_HISTORIES - 1) * grown
}

/**
 * Whether a view has settled still (`TaaLayerTerms.settled`, `TaaView.draws.z`): the images before
 * this one still as many in a row (`TaaFrameState.accumulated`, which an image where anything
 * moved — the camera, a placement, a deformation, the scene or its resources — or a dropped history
 * restarts) as a history takes to forget the view before (`taaForgettingImages`), images drawn
 * `render` pixels wide on a display `display` wide. What its history then holds, the images of that
 * still view showed, each at its phase of the jitter: nothing in it can have left since, and what
 * came before is forgotten under a display step. The pass tells it on a still image alone
 * (`Velocity.still`, `writeLayers`, `view.ts`): an image where something moves restarts the count
 * only once kept.
 */
export const viewSettled = (
  frame: TaaFrameState,
  render: number,
  display: number,
  maxSamples = TEMPORAL_DEFAULTS.temporalHistorySampleCount,
) => frame.accumulated >= taaForgettingImages(frame, render, display, maxSamples)

/**
 * Whether a still view's history is whole and may be held (`holdWebgpuFrame`): it accumulated the
 * images it fills with (`taaHistoryImages`, counted only then), held at the end of a cycle of the
 * jitter's phases (`sample` back to zero), so the history averages every phase alike. Its validity
 * is then full on every pixel the image keeps, and a further image of the same view only cycles
 * the jitter over the same samples.
 */
export const taaConverged = (
  frame: TaaFrameState,
  render: number,
  display: number,
  maxSamples = TEMPORAL_DEFAULTS.temporalHistorySampleCount,
) =>
  frame.hasHistory &&
  frame.sample === 0 &&
  frame.accumulated >= taaHistoryImages(frame, render, display, maxSamples)

/** Counts the image just kept among the still images in a row (`TaaFrameState.accumulated`): one
 *  more where it was still; where it was not, a run begun anew, and a motion the history followed
 *  (`followedMotion`). */
export function countStillImage(frame: TaaFrameState, still: boolean) {
  frame.accumulated = stillCount(frame, still)
  frame.followedMotion ||= !still
}

/** The still images in a row `frame` counts once an image `still` or not is kept (`countStillImage`). */
export const stillCount = (frame: TaaFrameState, still: boolean) =>
  still ? frame.accumulated + 1 : 1

/** Whether a history still forgets the view before it (`taaConverging`): the images since the view
 *  last changed (`since`, a revision told) or since the last motion it followed — the still images
 *  since (`TaaFrameState.accumulated`), none to forget where it followed none (`followedMotion`) —,
 *  the fewer, short of `forgetting` (`taaForgettingImages`). A motion no revision tells, a
 *  deformation playing, restarts the second count and not the first: held at the first alone, a
 *  view kept about a third of what that motion left at half the display's side. */
export const forgetsViewBefore = (frame: TaaFrameState, since: number, forgetting: number) =>
  Math.min(since, frame.followedMotion ? frame.accumulated : Infinity) < forgetting

/** The images a history accumulates before it holds its most samples (`taaConverged`): what a
 *  still view's `accumulated` climbs to. Images drawn `render` pixels wide reach each pixel of a
 *  history `display · historyScale` wide `phases · (render / history)²` times a cycle of the
 *  jitter's phases, so it holds its most samples (`historySamples` of the history's scale,
 *  `maxSamples` a display pixel's: `temporalHistorySampleCount`) after `⌈samples / that⌉` whole
 *  cycles. */
export const taaHistoryImages = (
  frame: TaaFrameState,
  render: number,
  display: number,
  maxSamples = TEMPORAL_DEFAULTS.temporalHistorySampleCount,
) => historyImages(frame, render, display, historySamples(frame.historyScale, maxSamples))

/** The images a history that followed a change takes to forget the view before it, under one display
 *  step, as the other histories do (`imagesToForget`), at one whole history: the reach a still image
 *  gives every pixel (`stillReachOf`). A view held sooner keeps a residue of the view before, which a
 *  world opened on the view does not have. */
export const taaForgettingImages = (
  frame: TaaFrameState,
  render: number,
  display: number,
  maxSamples = TEMPORAL_DEFAULTS.temporalHistorySampleCount,
) =>
  historyImages(
    frame,
    render,
    display,
    imagesToForget(historySamples(frame.historyScale, maxSamples)),
  )

/** The images, in whole cycles of the jitter's phases, that blend `hits` samples into a history pixel:
 *  a cycle reaches it `phases` times, fewer where the history is finer than the render. */
function historyImages(frame: TaaFrameState, render: number, display: number, hits: number) {
  const perCycle = frame.phases * Math.min(1, (render / (display * frame.historyScale)) ** 2)
  return frame.phases * ceilDiv(hits, perCycle)
}
