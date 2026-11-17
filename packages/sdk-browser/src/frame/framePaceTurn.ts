// The delay of the frame pace (`framePaceJudge.ts` `repace`): the refreshes each image is shown
// after its frame began, turned on the costs as filed where they pass a bound by their noise.
import { raise, shift } from './framePaceWindow.ts'
import {
  better,
  choose,
  delayOf,
  EARLIER_GAIN,
  FRAME_MARGIN_MS,
  holds,
  stay,
} from './framePaceLaw.ts'
import type { FramePace } from './framePace.ts'

/** The display's own refresh as the law reads it on a refresh of `period` ms (`framePaceLaw.ts`
 *  `shownBy`): the pace's `vsync` where shorter, else the refresh itself. */
export const vsyncOf = (p: FramePace, period: number) => (p.vsync < period ? p.vsync : period)

/**
 * THE DELAY: the refreshes each image is shown after its frame began, a state on the costs as filed
 * — never on the rise they carry (`comingOf`), which comes and goes with a few costs. Each delay
 * holds a band of costs: while it shows a cadence under its own number of refreshes, the schedule
 * in force kept with no margin (`upward`). The band's two edges are a margin apart and moved apart
 * again by the reading's noise, `noise` ms (`noiseOf`), so that a reading that crosses one of them
 * and back within its noise turns nothing: one turn a crossing. (Out of its reach, the schedule
 * leaves it at once: `within`.)
 *
 * - Past its upper edge (`upward`), never while a fall is read: to the later delay.
 * - Under an earlier delay's edge, with no frame of the window late, no rise read — a delay
 *   turned down on a rise would turn back as it goes on — and no step down (`stepped`), whose
 *   reading mixes both levels, the costlier still read high while they are in the window: the
 *   reading raised by its noise as the schedule at a delay is sized on it (`raise`: its high as
 *   filed), the margin kept, at the delay the law takes for it (`choose`) where it is earlier — and
 *   past no upper edge of its own. Where it shows no more images (`EARLIER_GAIN`), a refresh of
 *   latency its only gain, once the costs read neither a rise nor a fall for the sample time
 *   (`still`): a cost that drifts through such an edge and back would turn twice for no image. A
 *   cost that steps down turns once the costlier leave the window: 30 ms stepping to 5 at 120 Hz
 *   turns after the step, on a reading still 30 ms high.
 */
export function turned(
  p: FramePace,
  noise: number,
  period: number,
  most: number,
  late: number,
  still: boolean,
) {
  const { reading, moved, fit, slotted } = p,
    delay = delayOf(p)
  if (upward(p, delay, noise, period, most)) return delayOf(fit)
  if (late > 0 || p.trend.slope > 0 || p.trend.stepped) return delay
  raise(reading, noise, false, moved)
  const vsync = vsyncOf(p, period),
    to = delayOf(choose(moved, period, FRAME_MARGIN_MS, slotted, most, fit, vsync))
  if (!(to < delay) || (!still && !(fit.spacing * EARLIER_GAIN <= p.spacing))) return delay
  return upward(p, to, noise, period, most) ? delay : to
}

/**
 * Whether `delay` is past its upper edge, for the reading lowered by its noise but where a rise is
 * read: no fall is read, the delay shows its whole refreshes or none — a refresh later, put on the
 * canvas at the next frame's tick, its images would be shown a refresh fewer apart —, and a later
 * delay shows `LATER_GAIN` more images (`better`), into `fit`. What the delay shows: the schedule in
 * force where it is the delay's and holds that reading with no margin — the band `within` keeps it
 * in —, else the least at the delay with the margin, as `within` sizes it. Never on a fall: where
 * the delay shows its whole refreshes, a later delay's least shrinks as the cost falls and passes
 * it. Nor on a step down (`stepped`), whose reading mixes both levels while it is in the window:
 * stepping from 24 to 16 at 120 Hz, its last costs read 16.2 with 24 high. A delay that no longer
 * holds the costs at all is left by its schedule (`within`).
 */
function upward(p: FramePace, delay: number, noise: number, period: number, most: number) {
  const { reading, moved, fit, same, slotted } = p,
    vsync = vsyncOf(p, period)
  if (p.trend.falls || p.trend.stepped) return false
  shift(reading, p.trend.slope > 0 ? 0 : -noise, moved)
  const shown =
    delay === delayOf(p) && holds(p, moved, period, slotted, vsync)
      ? p
      : stay(delay, moved, period, FRAME_MARGIN_MS, slotted, same, vsync)
  if (shown.spacing < delay) return false
  choose(moved, period, FRAME_MARGIN_MS, slotted, most, fit, vsync)
  return fit.spacing <= most && delayOf(fit) > delay && better(fit, shown)
}
