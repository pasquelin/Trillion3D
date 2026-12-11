import type { FrameMetrics } from '../../../../../sdk-core/src/contracts/metrics.ts'

/**
 * WHICH IMAGES A CAPTURE TAKES AND HOW IT TELLS IT RUNS (`capture.ts`): its choice of each drawn image on the world's
 * clock (`cadence`), where that choice cut it short (`CaptureCut`), and the progress it tells (`telling`).
 */

/** How a capture tells it runs: the images kept so far, the time since the first, ms. */
export type Progress = (count: number, sinceMs: number) => void

/** What a capture does with a drawn image: keeps it, keeps it as its last, leaves it, or ends
 *  without it. */
type Pick = 'take' | 'last' | 'skip' | 'stop'

/** Where a capture was cut short of what it was asked: the images it kept, the time since the
 *  first, ms, and by what — its `most` (`Cadence`), or no image drawn for `IMAGE_WAIT_MS` (`stall`:
 *  the page hidden, the view held). */
export interface CaptureCut {
  readonly kept: number
  readonly sinceMs: number
  readonly by: 'most' | 'stall'
}

/** A capture's choice of each drawn image, and where it cut the capture short (`cut`). */
export type Picker = ((metrics: FrameMetrics, kept: number) => Pick) & {
  readonly cut?: CaptureCut | null
}

/** What a capture keeps: an image every `everyMs` (`0`: every image) for `forMs` (`null` or `0`:
 *  until stopped), `most` at most — past it, it is cut —, none while `busy`. */
export interface Cadence {
  readonly everyMs: number
  readonly forMs: number | null
  readonly most: number
  readonly busy?: () => boolean
}

/** The time of the image `metrics` describe on the world's clock (`imageAtMs`), the page's
 *  without it. */
export const clockAt = (metrics: FrameMetrics) => metrics.imageAtMs ?? performance.now()

/** The capture's choice of images on the world's clock (`imageAtMs`, `Cadence`): one every
 *  `everyMs` from the first — on that grid while on time, never two within half a step after a
 *  stall —, while less than `forMs` past the first; cut, said in `cut` (its time the last one
 *  kept's), at `most` kept, none while `busy`. An image withheld from the screen (`frameVerdict`,
 *  a load blocks) is kept where the grid is due, at most one a step on a grid of its own, `busy`
 *  or not (it makes no picture): the grid is left as it was, so the first image shown after a
 *  load is taken at once. */
export function cadence({ everyMs, forMs, most, busy }: Cadence) {
  let first: number | null = null,
    next = -Infinity,
    nextWithheld = -Infinity,
    last = 0
  const pick = (metrics: FrameMetrics, kept: number): Pick => {
    const at = clockAt(metrics),
      withheld = metrics.frameVerdict === 'withheld'
    first ??= at
    if (forMs && at - first >= forMs) return 'stop'
    // A withheld image makes no picture: what keeps the pictures busy does not hold its record.
    if (at < next || (withheld ? at < nextWithheld : busy?.())) return 'skip'
    if (kept >= most) {
      pick.cut = { kept, sinceMs: last - first, by: 'most' }
      return 'stop'
    }
    last = at
    if (withheld) {
      nextWithheld = at + everyMs
      return 'take'
    }
    // On the grid while on time; a full step from this image once the grid's next would come
    // within half a step of it (late after a stall): two pictures never closer than half a step.
    const onGrid = next + everyMs
    next = onGrid - at >= everyMs / 2 ? onGrid : at + everyMs
    return 'take'
  }
  pick.cut = null as CaptureCut | null
  return pick
}

/** How often a capture tells it runs, ms of the world's clock. */
const TELL_EVERY_MS = 100

/** `progress` told of each image kept (`kept`), at most every `TELL_EVERY_MS` of the world's
 *  clock (the first always), and of the last once the images ended (`ended`): the count kept,
 *  the time since the first. */
export function telling(progress: Progress | undefined) {
  let first: number | null = null,
    at = 0,
    told = -Infinity,
    count = 0,
    toldCount = 0
  const tell = () => {
    told = at
    toldCount = count
    progress?.(count, at - first!)
  }
  return {
    kept(metrics: FrameMetrics) {
      at = clockAt(metrics)
      first ??= at
      count++
      if (at - told >= TELL_EVERY_MS || count === 1) tell()
    },
    ended: () => void (count > toldCount && tell()),
  }
}
