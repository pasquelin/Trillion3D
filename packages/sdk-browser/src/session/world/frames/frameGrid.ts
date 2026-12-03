import { COARSE_MS, GRID_TOLERANCE, resolutionAfter, SUPPORT } from '../../../frame/refreshClock.ts'
import { frameStartInto } from '../../../frame/scheduling.ts'

/**
 * THE WORLD'S TIME ON THE DISPLAY'S GRID. A frame's timestamp is when its display frame began, the
 * rAF timestamp the refresh clock measures the display on (`frameStart`), and an image is shown a
 * whole number of refreshes after the one before: motion advanced by the timestamps' own interval
 * carries their jitter into the image. So, while the display's refresh is known, a frame's time is
 * `t_n = start + round((now − start) / period) · period` and its delta `t_n − t_{n−1}`, a whole
 * number of periods computed as such — one period on time, two for a frame the display dropped —,
 * the same number bit for bit from frame to frame.
 *
 * The grid is trusted only where the display keeps it. `period` is the display's refresh the scale
 * control measured (`ScaleControl.refreshMs`, `refreshed`), never the frame cap's slower one: a
 * frame the GPU held two refreshes is two periods. A frame's time is put on the grid only while
 * that refresh is known, the last `SUPPORT` intervals were each a whole number of periods — one
 * interval landing there by chance, a variable-refresh display presenting whenever a frame is
 * ready, puts nothing on it —, and the timestamp itself lies on the grid — each by the refresh
 * clock's own test (`onGrid`, its `slack`: `GRID_TOLERANCE` of the period, a millisecond on a
 * rounded timer), the one that found the period: what it counted as on the grid is on it here. That tolerance is far below what a
 * variable-refresh display presenting off the grid strays (an interval of 1.2 to 1.8 periods, a
 * cadence between two refreshes), and above the timestamps' own jitter, a few microseconds where
 * the timer is fine. Otherwise a frame takes its own timestamp, its delta the time since the last
 * frame's, and the grid starts again there.
 *
 * No drift: a frame's time is the grid's (`start` plus a whole number of periods, never a sum of
 * deltas) within the tolerance of its own timestamp, or that timestamp itself; a period measured a
 * hair off moves the timestamps off the grid, which then restarts at the frame's own time, its
 * delta taking the difference. The grid restarts likewise when the display changes or the clock
 * lost its refresh (`refreshed` with none), the refresh moves past the tolerance, or the loop was
 * paused (`restart`). A display frame read twice — a still frame whose step is taken again, a host
 * that draws twice in it — is no interval: its delta is 0 and its time stays.
 *
 * State in an object's fields, as the refresh clock keeps it: a number written there is stored in
 * place, never a new box a frame. The timestamp is read into a typed slot (`stamp`), and no call of
 * the grid's own takes or returns a number, which is boxed wherever the optimiser does not inline
 * the call (`docs/engine/rules-across-files.md`, "No garbage in a frame"); nor does one of the
 * refresh clock's: its one-line tests — the same period (`samePeriod`), the tolerance (`slack`), an
 * interval on the grid (`onGrid`) — are written out here on the grid's fields, their arithmetic and
 * `GRID_TOLERANCE` as they are, and the timer's rounding (`resolutionAfter`) is asked only until a
 * timestamp shows a fraction, handed till then a small whole number, which is never boxed.
 */
export function createFrameGrid() {
  const s: GridState = {
    period: Number.NaN,
    refresh: Number.NaN,
    start: Number.NaN,
    steps: 0,
    seen: Number.NaN,
    run: 0,
    resolution: COARSE_MS,
    stamp: new Float64Array(1),
  }
  const grid = {
    /** The last frame's time, ms: on the grid while `snapped`, else its own timestamp. NaN
     *  before the first. */
    time: Number.NaN,
    /** The last frame's time less the one before it, ms: a whole number of periods while
     *  `snapped`; 0 for the first frame and for a display frame read again. */
    delta: 0,
    /** Whether the last frame's time is on the grid. */
    snapped: false,
    /** The display's refresh, ms, as the scale control measured it (`refreshMs`), after a frame;
     *  `null` when it knows none — a new display, a clock that lost its period. One that moved
     *  past the tolerance is a new grid; a hair's change is taken when the grid next restarts,
     *  so the period, and with it the delta, stays the same number while the grid holds. */
    refreshed(ms: number | null | undefined) {
      refreshed(s, ms)
    },
    /** A display frame began: its timestamp read (`frameStartInto`), its time and delta are
     *  written in `time` and `delta`. */
    frame() {
      frame(s, grid)
    },
    /** The loop was paused (a still scene it slept through, a hidden tab): the intervals before
     *  it are not recent, and the grid starts again at the last frame's own timestamp. */
    restart() {
      s.run = 0
      if (!Number.isNaN(s.seen)) anchor(s, grid)
    },
  }
  return grid
}

/** What a grid keeps of the display between frames. */
type GridState = {
  /** The period the grid steps by, ms: NaN while no refresh is known. */
  period: number
  /** The display's refresh last published, ms: NaN when none is known. */
  refresh: number
  /** Where the grid starts, ms, and the steps from there to the last frame's time. */
  start: number
  steps: number
  /** The last frame's own timestamp, ms. */
  seen: number
  /** Intervals in a row on the grid. */
  run: number
  /** The timer's rounding, ms (`resolutionAfter`). */
  resolution: number
  /** The frame's timestamp, ms: written by `frameStartInto`, read by `frame`. */
  stamp: Float64Array
}

/** What a grid publishes of the last frame (`createFrameGrid`). */
type GridTime = { time: number; delta: number; snapped: boolean }

/** The grid starts again at the last frame's own timestamp (`seen`), at the last refresh
 *  published. */
function anchor(s: GridState, grid: GridTime) {
  s.start = grid.time = s.seen
  s.steps = 0
  grid.snapped = false
  if (s.refresh > 0) s.period = s.refresh
}

function refreshed(s: GridState, ms: number | null | undefined) {
  s.refresh = ms != null && ms > 0 ? ms : Number.NaN
  if (!(s.refresh > 0)) {
    s.period = Number.NaN
    s.run = 0
  } else if (
    !(s.period > 0) ||
    // Not the same period (`samePeriod`): further from it than a timer strays.
    !(Math.abs(s.refresh - s.period) <= GRID_TOLERANCE * s.period)
  ) {
    s.period = s.refresh
    s.run = 0
  }
}

function frame(s: GridState, grid: GridTime) {
  frameStartInto(s.stamp)
  const now = s.stamp[0],
    last = grid.time,
    period = s.period
  // The timer's rounding is asked only while one is held: once a timestamp showed a fraction there
  // is none for good (`resolutionAfter`), and no later timestamp is handed a call to say so.
  if (s.resolution !== 0) s.resolution = resolutionAfter(now, s.resolution)
  if (Number.isNaN(last)) {
    s.seen = now
    anchor(s, grid)
    grid.delta = 0
    return
  }
  if (period > 0) {
    // How far a timestamp may stray from the grid (`slack`): a share of the period, a rounded
    // timer's rounding at least.
    const tolerance = Math.max(GRID_TOLERANCE * period, s.resolution),
      gap = now - s.seen
    // The display frame read again: no time elapsed.
    if (Math.abs(gap) <= tolerance) {
      grid.delta = 0
      return
    }
    // The interval a whole number of periods, one at least, within the tolerance (`onGrid`).
    const whole = Math.max(1, Math.round(gap / period))
    s.run = Math.abs(gap - whole * period) <= tolerance ? s.run + 1 : 0
    s.seen = now
    if (s.run >= SUPPORT) {
      const k = Math.round((now - s.start) / period),
        on = s.start + k * period
      if (k > s.steps && Math.abs(now - on) <= tolerance) {
        grid.delta = (k - s.steps) * period
        s.steps = k
        grid.time = on
        grid.snapped = true
        return
      }
    }
  }
  grid.delta = now - last
  s.seen = now
  anchor(s, grid)
}
