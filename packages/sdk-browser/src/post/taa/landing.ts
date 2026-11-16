import type { TaaFrameState } from './frameState.ts'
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
  frame.hasHistory = false
  frame.sample = 0
  frame.accumulated = 0
  frame.stood = 0
  frame.reachFrom = 0
  dropFrames(frame.ring)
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
 *  (`TaaFrameState.stood`): one more where it stood (`cameraStood`), none where it moved or the
 *  history holds no image. */
export function standCamera(frame: TaaFrameState, cam: EngineCamera) {
  frame.stood = cameraStood(frame, cam) ? frame.stood + 1 : 0
}

/** How a still pixel's reach grows as the camera stands (`stillReachOf`), images drawn `render`
 *  pixels wide on a display `display` wide: from the images a history of one takes to fill
 *  (`filled`, `taaHistoryImages`) over those it then takes to forget the view before it (`span`,
 *  one at least), and the samples a history of one holds (`samples`). */
function reachGrowth(frame: TaaFrameState, render: number, display: number, maxSamples: number) {
  const samples = historySamples(frame.historyScale, maxSamples)
  const filled = historyImages(frame, render, display, samples)
  const forgotten = historyImages(frame, render, display, imagesToForget(samples))
  return { samples, filled, span: Math.max(forgotten - filled, 1) }
}

/** The whole histories beyond one a still pixel's history weighs on an image whose camera has stood
 *  `stood` images in a row, its reach growing from `filled` over `span` (`reachGrowth`). */
const reachBeyondOne = (stood: number, filled: number, span: number) =>
  (STILL_HISTORIES - 1) * saturate((stood - filled) / span)

/**
 * The whole histories beyond one a still pixel's history may weigh on this image (`stillReach`,
 * `resolveWgsl.ts`, through `TaaView.layers.w`), images drawn `render` pixels wide on a display
 * `display` wide, still or not: none until the camera has stood (`TaaFrameState.stood`) the images a
 * history takes to fill (`taaHistoryImages`), `STILL_HISTORIES − 1` once it has stood those a history
 * of one takes to forget the view before it, in proportion between. A pixel's history the camera's
 * motion left keeps that motion's softer samples — its four, a quarter of a whole history, when it
 * fills again —: a reach of four at once would forget them four times slower and keep the view
 * softer for seconds after the camera stops; grown while a history of one forgets them, about a
 * fiftieth of the history is still theirs at full reach, by estimate. A still view is held once its
 * history has forgotten the view before at the reach its images were given (`taaForgettingImages`).
 */
export function stillReachOf(
  frame: TaaFrameState,
  render: number,
  display: number,
  maxSamples = TEMPORAL_DEFAULTS.temporalHistorySampleCount,
) {
  const { filled, span } = reachGrowth(frame, render, display, maxSamples)
  return reachBeyondOne(frame.stood, filled, span)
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

/**
 * The images a history that followed a change takes to forget the view before it, under one display
 * step, as the other histories do (`imagesToForget`), at the reach its images give a still pixel
 * (`stillReachOf`): counted from the image that began its still run, whose camera had then stood
 * `TaaFrameState.reachFrom` images, in whole cycles of the jitter's phases. A sample blended into a
 * history `R` histories long keeps `16R / (16R + 1)` of it at the default sixteen: a history of one
 * forgets the view before in `imagesToForget` samples, one of four in some four times as many
 * (`forgettingAtReach`). A view held sooner keeps a residue of the view before, which a world opened
 * on the view does not have.
 */
export function taaForgettingImages(
  frame: TaaFrameState,
  render: number,
  display: number,
  maxSamples = TEMPORAL_DEFAULTS.temporalHistorySampleCount,
) {
  const { samples, filled, span } = reachGrowth(frame, render, display, maxSamples)
  return forgettingAtReach(frame, hitsPerCycle(frame, render, display), filled, span, samples)
}

/** The terms a count of `forgettingAtReach` is made of, and the images counted: none yet. */
const COUNT_TERMS = { from: NaN, phases: 0, perCycle: 0, filled: 0, span: 0, samples: 0, images: 0 }
/** A view's last count, by its frame: its hold asks it at every image of a still run with the same
 *  terms, and reads it again with nothing allocated. */
const counts = new WeakMap<TaaFrameState, typeof COUNT_TERMS>()

/**
 * The images, in whole cycles of the jitter's phases, a still pixel's history takes to forget the view
 * before it at the reach each image gives it: a cycle blends `perCycle` samples into it, each image
 * its share of them; a sample at a reach of `R` histories forgets as much of the view before as
 * `ln(1 + 1 / (samples·R)) / ln(1 + 1 / samples)` of a sample of a history of one, the reach an
 * image's that of the images its camera stood, from `frame.reachFrom` on (`reachBeyondOne`, which
 * `stillReachOf` gives the pass); forgotten once the samples weigh those a history of one forgets in
 * (`imagesToForget`). Each image of a cycle where the reach grows is summed, the other cycles taken
 * whole. A grid of no pixels counts what `historyImages` counts, none of its cycles reaching one.
 */
function forgettingAtReach(
  frame: TaaFrameState,
  perCycle: number,
  filled: number,
  span: number,
  samples: number,
) {
  const { reachFrom: from, phases } = frame
  const hits = imagesToForget(samples)
  if (!(perCycle > 0)) return phases * ceilDiv(hits, perCycle)
  let c = counts.get(frame)
  if (!c) counts.set(frame, (c = { ...COUNT_TERMS }))
  const same = c.from === from && c.phases === phases && c.perCycle === perCycle
  if (same && c.filled === filled && c.span === span && c.samples === samples) return c.images
  const one = Math.log(1 + 1 / samples)
  const share = (stood: number) =>
    Math.log(1 + 1 / (samples * (1 + reachBeyondOne(stood, filled, span)))) / one
  let forgotten = 0,
    cycles = 0
  while (forgotten < hits) {
    const first = from + cycles * phases
    let sum = 0
    if (first + phases - 1 <= filled) sum = phases
    else if (first >= filled + span) sum = phases * share(first)
    else for (let k = 0; k < phases; k++) sum += share(first + k)
    forgotten += perCycle * (sum / phases)
    cycles++
  }
  c.from = from
  c.phases = phases
  c.perCycle = perCycle
  c.filled = filled
  c.span = span
  c.samples = samples
  c.images = cycles * phases
  return c.images
}

/** The samples a cycle of the jitter's phases blends into a history pixel: `phases`, fewer where the
 *  history is finer than the render. */
function hitsPerCycle(frame: TaaFrameState, render: number, display: number) {
  return frame.phases * Math.min(1, (render / (display * frame.historyScale)) ** 2)
}

/** The images, in whole cycles of the jitter's phases, that blend `hits` samples into a history pixel
 *  (`hitsPerCycle`). */
function historyImages(frame: TaaFrameState, render: number, display: number, hits: number) {
  return frame.phases * ceilDiv(hits, hitsPerCycle(frame, render, display))
}
