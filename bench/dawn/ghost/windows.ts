// The disocclusion windows of the ghost measure (#1598): what a surface just uncovered looks like
// over the frames that follow — the mean error inside frame k's disocclusion mask at frames
// k … k + 7, eight numbers a window, then their mean and worst over the windows, offset by offset.
// Frames come one at a time and nothing waits for the path's end: a window holds its mask only
// while it is open, so a path holds at most eight masks, never a map.
import { mean } from '../../../packages/math/src/scalar/quantile.ts'
import { maxOf } from '../../../packages/math/src/sequence/lists.ts'
import { mapMeanIn } from '../../runner/references/flip.ts'

/** The frames a window reads: the one its mask was made at and the seven after it. */
export const WINDOW_FRAMES = 8

/** One window: the frame its mask was made at, the mask's pixels, and the mean error inside it at
 *  each frame of the window, `null` for a frame that was not judged. */
export interface DisocclusionWindow {
  frame: number
  pixels: number
  errors: (number | null)[]
}

/** The windows of a path and, per offset in the window, the mean and worst of their errors there:
 *  `null` where no window holds a number. */
export interface WindowErrors {
  windows: DisocclusionWindow[]
  mean: (number | null)[]
  worst: (number | null)[]
}

/** The windows of a path, fed frame by frame. */
export class DisocclusionWindows {
  private readonly open: { window: DisocclusionWindow; mask: Uint8Array }[] = []
  private readonly windows: DisocclusionWindow[] = []
  private readonly size: number
  private last = -Infinity

  /** Windows of `size` frames. */
  constructor(size = WINDOW_FRAMES) {
    this.size = size
  }

  /** Frame `frame`'s error map and its disocclusion mask (`null` where none was made, as at a
   *  path's first frame): the map is read inside every open window's mask, the mask opens a window
   *  when it holds a pixel. Frames come in ascending order; a frame left out leaves a `null`. */
  add(frame: number, map: Float32Array, mask: Uint8Array | null) {
    if (!(frame > this.last))
      throw new Error(`BENCH_GHOST_ORDER: frame ${frame} after frame ${this.last}`)
    this.last = frame
    let pixels = 0
    if (mask) for (const held of mask) if (held) pixels++
    if (mask && pixels) {
      const window = { frame, pixels, errors: Array<number | null>(this.size).fill(null) }
      this.windows.push(window)
      this.open.push({ window, mask })
    }
    for (const { window, mask: held } of this.open) {
      const at = frame - window.frame
      if (at < this.size) window.errors[at] = mapMeanIn(map, held)
    }
    // A window closes once its last frame is read or passed: its mask goes with it.
    for (let i = this.open.length - 1; i >= 0; i--)
      if (frame - this.open[i].window.frame >= this.size - 1) this.open.splice(i, 1)
  }

  /** The windows so far, and the mean and worst of their errors at each offset. */
  result(): WindowErrors {
    const offsets = Array.from({ length: this.size }, (_, at) =>
      this.windows.map(({ errors }) => errors[at]).filter((e): e is number => e !== null),
    )
    return {
      windows: this.windows.map((window) => ({ ...window, errors: [...window.errors] })),
      mean: offsets.map((errors) => (errors.length ? mean(errors) : null)),
      worst: offsets.map((errors) => (errors.length ? maxOf(errors) : null)),
    }
  }
}
