// The still-view flicker of the ghost measure (#1598): over N held frames of a standing camera and
// world, the share of pixels whose second temporal difference exceeds 3, 10 and 25 levels of 255.
// The second difference `a − 2b + c` of three frames in a row is zero for a pixel that holds and
// for one that drifts evenly (an exposure settling), and twice the step for one that alternates:
// what a still picture must not do. The frames are read one at a time, three held at most.
import type { Picture } from './judge.ts'

/** The frames read, and the share of (pixel, frame) pairs whose second difference exceeds 3, 10
 *  and 25 levels, over every frame that has one before and one after. */
export interface FlickerShares {
  frames: number
  over3: number
  over10: number
  over25: number
}

/** The largest second difference: a channel moves 510 levels at most. */
const MOST = 2 * 255

/**
 * The flicker of a still view: for each pixel of each frame but the first and the last, the
 * largest of its colour channels' second differences (alpha is not read), counted when it exceeds
 * 3, 10 and 25; each share is its count over the pixels times the frames counted. `frames` may
 * be a generator that decodes each frame when it is asked: only three are held.
 */
export function stillFlicker(frames: Iterable<Picture>): FlickerShares {
  const counts = new FlickerCounts()
  for (const frame of frames) counts.add(frame)
  return counts.result()
}

/** `stillFlicker` fed a frame at a time, as frames come (`add`), three held at most; its shares
 *  once they are all in (`result`). */
export class FlickerCounts {
  /** How many (pixel, frame) pairs reach each second difference, 0 … 510: exact in doubles. */
  readonly #counts = new Float64Array(MOST + 1)
  #older: Picture | undefined
  #previous: Picture | undefined
  #read = 0

  add(frame: Picture) {
    const [older, previous, counts] = [this.#older, this.#previous, this.#counts]
    if (previous && (frame.width !== previous.width || frame.height !== previous.height))
      throw new Error(
        `BENCH_GHOST_SIZE: frame ${this.#read} is ${frame.width}×${frame.height}, the one before ${previous.width}×${previous.height}`,
      )
    if (older && previous) {
      const [a, b, c] = [older.rgba, previous.rgba, frame.rgba]
      for (let p = 0; p < c.length; p += 4) {
        let most = 0
        for (let k = p; k < p + 3; k++) most = Math.max(most, Math.abs(a[k] - 2 * b[k] + c[k]))
        counts[most]++
      }
    }
    ;[this.#older, this.#previous] = [previous, frame]
    this.#read++
  }

  result(): FlickerShares {
    const [previous, read, counts] = [this.#previous, this.#read, this.#counts]
    if (!previous || read < 3)
      throw new Error(`BENCH_GHOST_FRAMES: ${read} frames, a second difference needs 3`)
    const pairs = (read - 2) * previous.width * previous.height
    const over = (level: number) => counts.subarray(level + 1).reduce((s, n) => s + n, 0) / pairs
    return { frames: read, over3: over(3), over10: over(10), over25: over(25) }
  }
}
