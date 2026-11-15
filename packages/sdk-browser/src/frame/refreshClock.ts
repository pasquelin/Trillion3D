import { SECOND_MS } from './scale/scaleTargets.ts'
/** Frame intervals the refresh is measured over, at most, and the time they span (`SECOND_MS`): a
 *  period no interval of the last second stands for is gone (a window moved, a browser that slowed the
 *  page). */
const REFRESH_WINDOW = 120
/** An interval longer than this says nothing of the vsync grid (under 10 fps): any period divides
 *  it within the tolerance by chance, so the clock reads no period from it, and the GPU timeline
 *  publishes no idle across it (`../diagnostic/time/gpu/timeline.ts`). Not the loop's pause
 *  (`loopPace.ts`). */
export const PAUSE_MS = 100
/** Share of the period an interval may stray from a whole number of periods (timer jitter), and
 *  the shortest period sought: no display refreshes faster than 500 Hz. */
export const GRID_TOLERANCE = 0.1
const SHORTEST_PERIOD_MS = 2
/** A timer rounded to whole milliseconds (Safari, a page not cross-origin isolated) strays by up
 *  to this much, 8 or 9 ms at 120 Hz; a period under this many roundings is not sought, since
 *  its grid would then cover almost any interval. */
export const COARSE_MS = 1
const COARSE_PERIODS = 4
/** Intervals that must sit together for their value to be a period — a lone late or early frame
 *  is none —, and the share of the window a period must hold on its grid. */
export const SUPPORT = 3
const ON_GRID = 0.9
/** How long the browser must give the page display frames at another cadence than the refresh for
 *  it to be the page's refresh, ms (`given`). */
const GIVEN_MS = 500

/** How far an interval may stray from a whole number of `period`s, a timer rounded to
 *  `resolution` ms. */
const slack = (period: number, resolution: number) => Math.max(GRID_TOLERANCE * period, resolution)
/** The timer's rounding once a timestamp `now` was read: whole milliseconds (`COARSE_MS`) until a
 *  timestamp shows a fraction, none after. */
export const resolutionAfter = (now: number, resolution: number) => (now % 1 !== 0 ? 0 : resolution)
/** Whether `gap` is a whole number of `period`s, one at least, within `tolerance`. */
const onGrid = (gap: number, period: number, tolerance: number) =>
  Math.abs(gap - Math.max(1, Math.round(gap / period)) * period) <= tolerance
/** Whether `period` is `reference`'s, within the share of it a timer strays (`GRID_TOLERANCE`).
 *  The world's frames write `slack`, `onGrid` and this test out on their own fields, never calling
 *  them: a call would box the numbers it is handed (`../session/world/frames/frameGrid.ts`). A
 *  change to one of them here is made there too. */
export const samePeriod = (period: number, reference: number) =>
  Math.abs(period - reference) <= GRID_TOLERANCE * reference

/**
 * The period the first `length` ascending `gaps` hold, near `period`: where nine in ten of them are
 * a whole number of it, the one that fits them best (their sum over the refreshes they span), which
 * a rounded timer's 8 and 9 ms bring back to 8.33; NaN otherwise. A wrong period stops at its
 * first misses past the tenth, so a window no grid holds costs little.
 */
function fit(gaps: Float64Array, length: number, period: number, resolution: number) {
  const tolerance = slack(period, resolution)
  let misses = (1 - ON_GRID) * length,
    time = 0,
    refreshes = 0
  for (let i = 0; i < length; i++) {
    if (onGrid(gaps[i], period, tolerance)) {
      time += gaps[i]
      refreshes += Math.max(1, Math.round(gaps[i] / period))
    } else if (--misses < 0) return Number.NaN
  }
  return time / refreshes
}

/** Writes into `into.cadence` the period of the first `length` ascending `gaps`: from the shortest
 *  group of `SUPPORT` intervals within the tolerance of each other, its median over the smallest
 *  divisor whose grid holds the window, a divisor no finer than `floor`; the next group where none
 *  does. Returns that divisor, 0 where no group gives one. The period is written in a field, never
 *  returned: a call boxes the number it returns.
 *
 *  A group's own value was seen; a divisor of it is only inferred, and a finer grid always holds
 *  the window better — a variable-refresh display presenting a late frame between two refreshes
 *  puts it on the half or quarter grid. Hence `floor`: the refresh once a group was seen at it. */
function gridPeriod(
  gaps: Float64Array,
  length: number,
  at: { resolution: number; floor: number },
  into: { cadence: number },
) {
  // `resolution` and `floor` are read of their fields: a call that is not inlined (the window
  // sorter and this are too large to both be, in `tick`) boxes a fractional number it is passed.
  const { resolution, floor } = at,
    shortest = Math.max(SHORTEST_PERIOD_MS, COARSE_PERIODS * resolution),
    finest = Math.max(shortest, floor)
  for (let i = 0, j = 0; i < length; i = j) {
    while (j < length && gaps[j] <= gaps[i] + slack(gaps[i], resolution)) j++
    if (j - i < SUPPORT) continue
    const base = gaps[(i + j - 1) >> 1]
    for (let k = 1; base / k >= (k === 1 ? shortest : finest); k++) {
      const period = fit(gaps, length, base / k, resolution)
      if (!Number.isNaN(period)) {
        into.cadence = period
        return k
      }
    }
  }
  return 0
}

/** Slides the window of `count` intervals (`gaps`, ascending, and when each `ends` ended) to `now`:
 *  the intervals past a second out, the oldest too when it is full, then `gap` in its place. The
 *  new count. `now` and `gap` are read of the fields they sit in (`at.last`, `clock.gap`): a call
 *  boxes a fractional number it is passed. */
function admitInterval(
  gaps: Float64Array,
  ends: Float64Array,
  count: number,
  at: { last: number },
  clock: { gap: number },
) {
  const { last: now } = at,
    { gap } = clock
  // Out: the intervals that ended a second ago or more, then, the window full, the oldest.
  let n = 0,
    oldest = -1
  for (let i = 0; i < count; i++)
    if (ends[i] > now - SECOND_MS) {
      gaps[n] = gaps[i]
      ends[n] = ends[i]
      if (oldest < 0 || ends[n] < ends[oldest]) oldest = n
      n++
    }
  if (n === REFRESH_WINDOW) {
    n--
    gaps.copyWithin(oldest, oldest + 1, REFRESH_WINDOW)
    ends.copyWithin(oldest, oldest + 1, REFRESH_WINDOW)
  }
  // In: the new interval, after the ones not longer.
  let i = n
  for (; i > 0 && gaps[i - 1] > gap; i--) {
    gaps[i] = gaps[i - 1]
    ends[i] = ends[i - 1]
  }
  gaps[i] = gap
  ends[i] = now
  return n + 1
}

/** Reads the period the first `count` intervals of the window (`gaps`) hold into `clock.cadence`,
 *  and the refresh from it into `clock.display`: at once where none was found yet or the cadence
 *  is the refresh's or shorter, the grid no finer than the refresh once intervals of one period
 *  were seen (`at.seen`). Nothing where the window holds no period. */
function readPeriod(
  gaps: Float64Array,
  count: number,
  at: { resolution: number; floor: number; seen: boolean },
  clock: { display: number; cadence: number; settled: boolean; vsync: number },
) {
  at.floor = at.seen ? (1 - GRID_TOLERANCE) * clock.display : 0
  const divisor = gridPeriod(gaps, count, at, clock)
  if (divisor === 0) return
  if (!clock.settled || clock.cadence <= (1 + GRID_TOLERANCE) * clock.display) {
    clock.display = clock.cadence
    at.seen ||= divisor === 1
    // Ticks at the display's own refresh again: the page's refresh is the display's.
    if (!(clock.display > (1 + GRID_TOLERANCE) * clock.vsync)) clock.vsync = Number.NaN
  }
  clock.settled = true
}

/** Whether the display frame the browser gave the page at `now`, ms, the last frame's script `cpu`
 *  ms, ends a run of gaps off the refresh held `GIVEN_MS` (`createRefreshClock`'s `given`): a gap
 *  off the refresh joins the run of them — another run where it strays from theirs —; a pause, the
 *  refresh itself and a gap the script outlasted end the run. `now` and `cpu` are `given`'s own
 *  arguments, passed on as they came: no number is worked out to be passed, which a call boxes. */
function givenRunHeld(
  browser: { last: number; from: number; sum: number; count: number },
  clock: { display: number; settled: boolean },
  now: number,
  cpu: number,
) {
  const gap = now - browser.last,
    { display } = clock
  if (!(now <= browser.last)) browser.last = now
  if (!(gap > 0) || !clock.settled) return false
  // A pause, the refresh itself, a gap the last frame's script outlasted: no cadence.
  if (gap >= PAUSE_MS || samePeriod(gap, display) || (gap > display && cpu > gap - display)) {
    browser.count = 0
    return false
  }
  if (browser.count > 0 && !samePeriod(gap, browser.sum / browser.count)) browser.count = 0
  if (browser.count === 0) {
    browser.from = now - gap
    browser.sum = 0
  }
  browser.sum += gap
  browser.count++
  return !(now - browser.from < GIVEN_MS)
}

/** The run of gaps off the refresh the browser held `GIVEN_MS` made the page's refresh (`given`):
 *  the display's own kept beside it where the run is longer, the run's cadence its refresh, the
 *  frames' window restarted (the caller's count of it set to none). */
function takeGiven(
  browser: { sum: number; count: number },
  clock: { display: number; cadence: number; vsync: number },
  at: { seen: boolean },
) {
  const given = browser.sum / browser.count
  // Longer than the refresh: the display's own kept beside it, the shortest seen.
  clock.vsync =
    given > clock.display ? Math.min(clock.display, clock.vsync || Infinity) : Number.NaN
  clock.display = given
  clock.cadence = Number.NaN
  at.seen = false
  browser.count = 0
}

/** Another display (`reset`): the frames' window restarted (the caller's count of it set to none),
 *  the refresh held until a new one is found. */
function restart(
  at: { last: number; seen: boolean },
  browser: { last: number; count: number },
  clock: { cadence: number; vsync: number; settled: boolean },
) {
  at.last = browser.last = Number.NaN
  at.seen = false
  browser.count = 0
  clock.cadence = clock.vsync = Number.NaN
  clock.settled = false
}

/**
 * The display's refresh interval, measured on the vsync grid rAF timestamps land on: the
 * longest period nine in ten of the last second's frame intervals are a whole number of, from a
 * value several of them share. A frame that met the cadence gives it exactly; a device that never
 * meets it still does, from its missed frames — at 16 fps on a 120 Hz display its frames take 7
 * and 8 refreshes, 58.3 and 66.7 ms, whose grid is 8.3 ms —, so slow frames never pass for a slow
 * display. A lone late frame sets nothing. The whole window is searched again at every frame: that
 * period is the cadence, which rises once the shorter intervals are a second old.
 *
 * The refresh is not the cadence: every interval is a whole number of refreshes, so the refresh is
 * at most the shortest period the display was seen to hold, and a cadence of two refreshes — a page
 * whose frames the GPU holds that long — says nothing of a slower display. The refresh falls at
 * once to a shorter cadence, follows one within the tolerance, and holds above a longer one. Once
 * intervals of one refresh were seen, no grid finer than it is sought: a variable-refresh display's
 * late frames would hold one (`gridPeriod`). A steady cadence of two refreshes from the first frame
 * is read as the display's, there being no shorter period yet: the frames held to measure it draw
 * nothing (`scale/scaleControl.ts`). `fallback` until a period is found.
 *
 * What a page's refresh IS is what the browser gives it, sustained: the display frames it begins,
 * drawn or not (`given`), held half a second (`GIVEN_MS`) at another cadence than the refresh —
 * longer or shorter — make that cadence the refresh, the frames' window measured anew from it. A
 * display that falls to 60 Hz and a browser that gives every other refresh of 120 Hz are one thing
 * to the page. A gap the last frame's script outlasted is the page's own, no cadence of the
 * browser's; a pause (a hidden page), a lone late tick and a tick run twice hold none.
 *
 * The window is kept sorted as it moves — the intervals past a second or past `REFRESH_WINDOW`
 * taken out, the new one put in its place —, so a frame sorts nothing and allocates nothing. The
 * timestamps only move forward (rAF, the document timeline, `performance.now()`): an interval
 * past a second never comes back, and the oldest is the one that ended first.
 */
export function createRefreshClock(fallback: number) {
  /** The window's intervals, ascending, the first `count`, and when each ended. */
  const gaps = new Float64Array(REFRESH_WINDOW),
    ends = new Float64Array(REFRESH_WINDOW),
    /** The last frame's timestamp and the timer's rounding — whole milliseconds until a
     *  timestamp shows a fraction —, ms; whether the refresh was seen, intervals of one period. */
    at = { last: Number.NaN, resolution: COARSE_MS, floor: 0, seen: false },
    /** The display frames the browser gives (`given`): the last one's timestamp, ms, and the run of
     *  gaps off the refresh — when it began, their sum and count. */
    browser = { last: Number.NaN, from: 0, sum: 0, count: 0 }
  let count = 0
  /** What the clock reads, as fields its readers load in place: a number read through a getter
   *  or a return is boxed anew at each read. */
  const clock = {
    /** The display's refresh interval, ms: the fallback until a period is found, never raised by
     *  a cadence the frames hold, only by the one the browser gives (`given`) — what the page reads
     *  as the display's refresh. */
    display: fallback,
    /** The period the last second's intervals hold, ms: NaN until one is found. */
    cadence: Number.NaN,
    /** The display's own refresh where the browser gives the page a longer cadence (`given`), ms:
     *  the shortest refresh it was seen to hold, the display refreshing at it still for all the page
     *  knows — an image put on the canvas at a tick is shown at its first refresh after it, not at
     *  the next tick. NaN while the page's refresh is the display's. A display that fell to that
     *  cadence reads the same: its images are judged a refresh of it later, never two apart. */
    vsync: Number.NaN,
    /** The interval from the frame before the last `tick` to it, ms: NaN after the first. */
    gap: Number.NaN,
    /** Whether a period was found since the clock began or was reset. */
    settled: false,
    /** Another display: the window restarts, the refresh held until a new one is found. */
    reset() {
      restart(at, browser, clock)
      count = 0
    },
    /** A display frame the browser gave the page at `now`, ms, drawn or not, the last frame's
     *  script `cpu` ms: a gap off the refresh joins the run of them — another run where it strays
     *  from theirs —, and a run held `GIVEN_MS` is the refresh, the frames' window restarted. */
    given(now: number, cpu: number) {
      if (!givenRunHeld(browser, clock, now, cpu)) return
      takeGiven(browser, clock, at)
      count = 0
    },
    /** A frame began at `now`, ms (the rAF timestamp); `gap` the interval since the last. */
    tick(now: number) {
      const gap = (clock.gap = now - at.last)
      at.last = now
      at.resolution = resolutionAfter(now, at.resolution)
      if (!(gap > 0 && gap < PAUSE_MS)) return
      count = admitInterval(gaps, ends, count, at, clock)
      readPeriod(gaps, count, at, clock)
    },
  }
  // Read-only to its readers: only `tick`, `given` and `reset` write it.
  return clock as Readonly<typeof clock>
}
