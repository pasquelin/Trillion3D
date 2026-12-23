import { contextReader } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { LOADING_RULES } from '../../../../sdk-core/src/contracts/loadingOptions.ts'
import { clearValueOf } from '../../../../sdk-core/src/world/math/packedColour.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { bandAhead, bandOne } from '../loop/unsettled.ts'
import type { BoxHolds } from '../../session/world/readingHolds.ts'
import { boxPointDistance } from '../../../../math/src/geometry/boxDistance.ts'

/**
 * THE LOADING MIST: while a world loads, the far world not loaded yet stands in a light mist, which
 * draws back as it arrives (`loadingMist`, `world.loadingDisplay`). It starts at the nearest box
 * still on its way ahead in the view past its band one — what the first image waited for —, read
 * from what the world says arrives (`EngineContext.arriving`), and is full `MIST_SPAN` times
 * farther: what is near, or beside and behind the eye, is never veiled. A thing on its way whose box
 * is not known yet leaves the mist as it stands. Its start
 * eases toward that box image after image; nothing left on its way, it draws back
 * `MIST_DRAWS_BACK` times farther each image, and stands no more once past `MIST_GONE`.
 *
 * The fog pass lays it (`../../lighting/fog/fogPassWgsl.ts`, its mist program, bound only while
 * one stands): loaded, the image is the one the fog pass draws without it, and nothing of it is
 * read. Cost: a search of `SEARCH_STEPS` questions to the world an image while one stands, none
 * otherwise.
 */

/** The mist's opacity where it is full: light, the world behind it seen.
 *  @internal */
export const MIST_OPACITY = 0.35
/** How many times farther than its start the mist is full.
 *  @internal */
export const MIST_SPAN = 2
/** How many times farther the mist starts each image once nothing is on its way. */
const MIST_DRAWS_BACK = 1.25
/** The share of the way to the nearest box on its way the mist's start makes each image. */
const MIST_EASE = 0.2
/** Metres past which the mist stands no more.
 *  @internal */
export const MIST_GONE = 1e6
/** Metres from the eye the nearest box on its way is searched between. */
const SEARCH_NEAR = 1
/** Halvings of the search, in the logarithm of the distance: an answer within 2^(log2(MIST_GONE)/2^14). */
const SEARCH_STEPS = 14

const readLoading = contextReader(LOADING_RULES)

/** The mist each runtime shows: its start, metres. */
const shown = new WeakMap<object, { start: number; frame: number }>()

/** The eight floats of the fog's view block the mist writes (`FOG_VIEW_SLOT.mist`, `mistColour`). */
const block = new Float32Array(8)

/** Whether the loading mist stands in this image of `rt`: worked out by its fog view block
 *  (`loadingMistOf`) earlier in the image. */
export function mistStands(rt: WebgpuPagesRuntime) {
  const held = shown.get(rt)
  return !!held && held.frame === rt.run.frame
}

/**
 * The distance from `eye` to the nearest box the world still has on its way past band one
 * (`inBand`, none: no band) and ahead in the view (`ahead`, none: everywhere) — what the image can
 * show of the far world —, searched by halving its logarithm between `SEARCH_NEAR` and `MIST_GONE`
 * metres; `Infinity` where none is on its way; `NaN` while a thing on its way has no box known yet,
 * which answers every test and so says nothing of where the far world stands.
 * @internal
 */
export function nearestArriving(
  arriving: ((holds?: BoxHolds) => boolean) | undefined,
  eye: ArrayLike<number>,
  inBand?: BoxHolds,
  ahead?: (box: ArrayLike<number>) => boolean,
) {
  if (!arriving) return Infinity
  // A box beside or behind the eye is never seen: the mist it would set would veil what is near.
  const past = (box: ArrayLike<number>, standIn?: number) =>
    !inBand?.(box, standIn) && (ahead?.(box) ?? true)
  if (arriving(() => false)) return NaN
  if (!arriving(past)) return Infinity
  let low = Math.log2(SEARCH_NEAR),
    high = Math.log2(MIST_GONE)
  for (let step = 0; step < SEARCH_STEPS; step++) {
    const mid = (low + high) / 2,
      reach = 2 ** mid
    const within: BoxHolds = (box, standIn) =>
      past(box, standIn) && boxPointDistance(box, 0, eye[0], eye[1], eye[2]) < reach
    if (arriving(within)) high = mid
    else low = mid
  }
  return 2 ** high
}

/** The next start of a mist that stood at `start` (`undefined`: none yet) toward the nearest box on
 *  its way, `target` metres away (`Infinity`: none; `NaN`: not known, the mist kept as it stands):
 *  eased toward it, or drawn back; `undefined` once it stands no more.
 *  @internal */
export function mistStart(start: number | undefined, target: number) {
  if (Number.isNaN(target)) return start
  if (Number.isFinite(target))
    return start === undefined ? target : start + (target - start) * MIST_EASE
  if (start === undefined) return undefined
  const next = start * MIST_DRAWS_BACK
  return next > MIST_GONE ? undefined : next
}

/**
 * The loading mist of this image of `rt`'s view seen from `eye`, as the fog's view block holds it
 * (`FOG_VIEW_SLOT.mist`, then `mistColour`: the view's background), or none where none stands: the
 * switch off, or the world loaded and the mist drawn back past `MIST_GONE`; none in a capture, in
 * reference mode (`EngineContext.reference`), a view other than the page's, or a view with no band
 * one (`bandOne`: orthographic). Moved once an image, however many times it is read.
 */
export function loadingMistOf(rt: WebgpuPagesRuntime, eye: ArrayLike<number>) {
  // A capture, reference mode, whose captures are the main view's own frames, and a view other than
  // the page's show none: the image as the page made it.
  if (rt.context.reference) return undefined
  if (rt.capture.capturing || rt.views.active !== rt.views.main) return undefined
  const held = shown.get(rt)
  const frame = rt.run.frame
  if (held?.frame !== frame) {
    let start: number | undefined
    // No band one — an orthographic view, a slab with no cone, or no camera known yet — tells
    // nothing of what is near: no mist, so none veils the foreground.
    const inBand = readLoading(rt, 'loadingMist') ? bandOne(rt) : undefined
    if (inBand)
      start = mistStart(held?.start, nearestArriving(rt.context.arriving, eye, inBand, bandAhead))
    if (start === undefined) shown.delete(rt)
    else shown.set(rt, { start, frame })
  }
  const start = shown.get(rt)?.start
  if (start === undefined) return undefined
  const clear = clearValueOf(rt.run.clearColor)
  block[0] = start
  block[1] = start * MIST_SPAN
  block[2] = MIST_OPACITY
  block[4] = clear.r
  block[5] = clear.g
  block[6] = clear.b
  return block
}
