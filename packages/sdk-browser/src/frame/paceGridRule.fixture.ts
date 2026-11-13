// The rule the frame pace is held to, for the pace grid (`paceGrid*.test.ts`) and the device's
// played display (`tests/gpu/frame`), written from the rule and from nothing the pace computes:
// what a window of a played run shows (`judge`), whether it is even (`even`, rule (b)), the images
// a second a cost allows (`allowed`, rules (c) and (d)), and the line a row prints. A page given
// fewer ticks than its display has refreshes is judged in those ticks (`onTicks`, `evenOnTicks`);
// any other, as it always was.
import { countBy } from '../../../math/src/sequence/counts.ts'
import { periodAt, PRESENT_MS, type Display, type Shot } from './paceGridQueue.fixture.ts'

/** The margin the rule gives a frame's GPU cost, ms: one image every cost and 1 ms. */
export const MARGIN_MS = 1
/** (c): every row shows 95 % at least of the images a second its cost allows. */
export const SHARE_C = 0.95
/** (d): a row falls under (c) only as the law's named bound, never more than 5 % under 90 % of the
 *  images its cost allows — the grid's hard floor; a row between it and (c) is listed, its rate to
 *  compare with the bound's formula, never failed. And a frame holds its submit one refresh at
 *  most — one tick on a page given fewer ticks than refreshes (`onTicks`). */
const SHARE_D = 0.9 * 0.95
/** (a), (g): the share of the unpaced loop's images, or of the display's refreshes, that counts as
 *  all of them — a window's first and last image fall where they fall. */
export const ALL = 0.995
/** (a): of two schedules that hold, one at the same delay or an earlier one is better where it
 *  shows 1 % more images, one at a later delay — a refresh more of latency — where it shows 3 %
 *  more. */
export const BETTER_SAME = 1.01,
  BETTER_LATER = 1.03

/** The images a second the rule allows a GPU cost of `gpu` ms on a page given `hz` ticks a second:
 *  `min(hz, 1000 / (gpu + 1 ms))` (rules (c), (d)). */
export const allowed = (hz: number, gpu: number) => Math.min(hz, 1000 / (gpu + MARGIN_MS))

/** What the images begun in `[from, to)` ms of a run show: the images a second shown, the mean
 *  interval between them (`spacing`, refreshes), the histograms of their delays — the refreshes from
 *  each frame's begin to its image shown — and of the intervals, the changes of delay from image to
 *  image, the turns of the pace's `presentsAfter`, the images never shown, shown twice or out of
 *  order, the frames that held their submit and the longest hold (refreshes), the frames the pace
 *  slotted on a refresh it had not measured, the costliest GPU time, and the costliest of a frame's
 *  lead and GPU time with the next frame's GPU time (`pair`, `bound`); on a page `given` fewer
 *  ticks than its display has refreshes, the gaps and hold in ticks (`onTicks`). */
export function judge(
  shots: readonly Shot[],
  vsyncs: Float64Array,
  from: number,
  to: number,
  given?: Given,
) {
  const begun = shots.filter((shot) => shot.at >= from && shot.at < to),
    seen = begun.filter((shot) => Number.isFinite(shot.shown)),
    delays = new Map<number, number>(),
    intervals = new Map<number, number>()
  let delayChanges = 0,
    outOfOrder = 0,
    turns = 0,
    maxHeld = 0,
    gpu = 0,
    pair = 0
  for (let j = 0; j < seen.length; j++) {
    countBy(delays, seen[j].shown - seen[j].k, 1)
    if (j === 0) continue
    countBy(intervals, seen[j].shown - seen[j - 1].shown, 1)
    if (seen[j].shown - seen[j].k !== seen[j - 1].shown - seen[j - 1].k) delayChanges++
    if (seen[j].order < seen[j - 1].order) outOfOrder++
  }
  for (let j = 0; j < begun.length; j++) {
    if (j > 0 && begun[j].after !== begun[j - 1].after) turns++
    if (begun[j].held) maxHeld = Math.max(maxHeld, begun[j].heldMs / periodAt(vsyncs, begun[j].k))
    gpu = Math.max(gpu, begun[j].gpu)
    if (j > 0) pair = Math.max(pair, begun[j - 1].lead + begun[j - 1].gpu + begun[j].gpu)
  }
  const first = seen[0],
    last = seen[seen.length - 1],
    span = seen.length > 1 ? vsyncs[last.shown] - vsyncs[first.shown] : 0,
    ticked = onTicks(begun, seen, vsyncs, given)
  return {
    images: seen.length,
    rate: span > 0 ? ((seen.length - 1) * 1000) / span : 0,
    spacing: seen.length > 1 ? (last.shown - first.shown) / (seen.length - 1) : NaN,
    delays,
    intervals,
    delayChanges,
    turns,
    outOfOrder,
    skipped: begun.length - seen.length,
    twice: begun.filter((shot) => shot.presents > 1).length,
    held: begun.filter((shot) => shot.held).length,
    maxHeld: ticked ? ticked.maxHeld : maxHeld,
    unmeasured: begun.filter((shot) => shot.refresh === null && shot.after > 0).length,
    gpu,
    pair,
    /** On a page given fewer ticks than refreshes (`onTicks`): the gaps in ticks and their mean,
     *  whether the display shows the page between them, whether the delays follow the gaps. */
    ticks: ticked ? ticked.gaps : null,
    tickSpacing: ticked ? ticked.spacing : NaN,
    between: ticked ? ticked.between : false,
    locked: ticked ? ticked.locked : true,
  }
}
export type Judged = ReturnType<typeof judge>

/** What a display gives a page (`paceGridQueue.fixture.ts` `Display`): the refreshes its animation
 *  frame runs at, and those the display shows its images at. */
export type Given = Pick<Display, 'ticks' | 'shows'>

/**
 * What the rule counts on a page `given` fewer ticks than its display has refreshes — a refresh
 * from the window's first frame to its last that the browser gives no tick for —; null where it
 * gives every one, whose rule stays as it is. A frame begins only on a tick and a held one is
 * released only at one: the gaps between the frames of the images seen are counted in the ticks
 * given after the one before (`gaps`, their mean `spacing`), and a hold in the time to the next
 * tick given (`maxHeld`). `between`: the display shows the page at refreshes it gives no tick for
 * (`Display.shows`). `locked`: every image's delay is the one its place in its run of short gaps
 * gives — the gaps since the last long one, whose work queued behind the run ends its image before
 * or past the refresh between two ticks —, from the first long gap on; with one gap length, all
 * one delay.
 */
function onTicks(
  begun: readonly Shot[],
  seen: readonly Shot[],
  vsyncs: Float64Array,
  given?: Given,
) {
  if (!given || begun.length === 0) return null
  const { ticks, shows: displayed } = given,
    ticked = (k: number) => (ticks[k]?.length ?? 0) > 0,
    ticksIn = (from: number, to: number) => {
      let n = 0
      for (let k = from + 1; k <= to; k++) if (ticked(k)) n++
      return n
    }
  let left = false,
    between = false
  for (let k = begun[0].k; k <= begun[begun.length - 1].k; k++)
    if (!ticked(k)) {
      left = true
      between ||= displayed[k]
    }
  if (!left) return null
  const gaps = new Map<number, number>(),
    steps: number[] = []
  for (let j = 1; j < seen.length; j++) {
    steps.push(ticksIn(seen[j - 1].k, seen[j].k))
    countBy(gaps, steps[j - 1], 1)
  }
  const spacing = seen.length > 1 ? ticksIn(seen[0].k, seen.at(-1)!.k) / (seen.length - 1) : NaN,
    low = Math.floor(spacing + 1e-9),
    high = Math.ceil(spacing - 1e-9),
    byRun = new Map<number, number>()
  let locked = true,
    run = low === high ? 0 : -1
  for (let j = 0; j < seen.length; j++) {
    if (j > 0 && low !== high)
      run = steps[j - 1] === high ? 0 : run >= 0 && steps[j - 1] === low ? run + 1 : -1
    if (run < 0) continue
    const delay = seen[j].shown - seen[j].k,
      was = byRun.get(run)
    if (was === undefined) byRun.set(run, delay)
    else locked &&= was === delay
  }
  let maxHeld = 0
  for (const shot of begun) {
    if (!shot.held) continue
    let next = shot.k + 1
    while (next < vsyncs.length - 1 && !ticked(next)) next++
    maxHeld = Math.max(maxHeld, shot.heldMs / (vsyncs[next] - vsyncs[shot.k]))
  }
  return { gaps, spacing, between, locked, maxHeld }
}

/** Rule (b): every image shown the same number of refreshes after its frame began, the intervals
 *  between them the two whole numbers about their mean, none shown twice, left unshown or out of
 *  order; on a page given fewer ticks than its display has refreshes, in those ticks
 *  (`evenOnTicks`). */
export function even(j: Judged) {
  if (j.ticks) return evenOnTicks(j, j.ticks)
  const low = Math.floor(j.spacing + 1e-9),
    high = Math.ceil(j.spacing - 1e-9)
  let around = true
  for (const n of j.intervals.keys()) around &&= n === low || n === high
  return around && j.delays.size === 1 && j.skipped === 0 && j.twice === 0 && j.outOfOrder === 0
}

/**
 * Rule (b) on a page given fewer ticks than its display has refreshes (`onTicks`, `ticks` its
 * gaps). WHY: its frames begin on those ticks alone, so one delay shows them whole ticks apart — 2
 * and 4 refreshes at every other one, which (b) in refreshes refuses at any mean between; it held
 * there at 30 a second, which 40 ms cannot keep, or 15, under (d)'s floor: no law could hold it.
 *
 * So the gaps are the two whole numbers of ticks about their mean. The delay is one where the
 * display shows the page at its ticks alone. Where it shows it at its own refreshes between them,
 * an image whose work ends before the refresh between two ticks is shown a refresh sooner than one
 * whose work ends after it, which no pace that sees only ticks tells apart: two delays at most, a
 * refresh apart, each image's the one its place in its run of short gaps gives (`locked`), the
 * pace never turned. The rate stays (c)'s: no image left out cures it.
 */
function evenOnTicks(j: Judged, ticks: Map<number, number>) {
  const low = Math.floor(j.tickSpacing + 1e-9),
    high = Math.ceil(j.tickSpacing - 1e-9),
    [soon, late] = [...j.delays.keys()].sort((a, b) => a - b)
  let around = true
  for (const n of ticks.keys()) around &&= n === low || n === high
  const delays =
    j.delays.size === 1 ||
    (j.between && j.delays.size === 2 && late - soon === 1 && j.locked && j.turns === 0)
  return around && delays && j.skipped === 0 && j.twice === 0 && j.outOfOrder === 0
}

/** The keys of `counts` in order, joined: two histograms over the same values say the same. */
export const keysOf = (counts: Map<number, number>) =>
  [...counts.keys()].sort((a, b) => a - b).join(' ')

/** A histogram as a row prints it: `{value:count …}`. */
export const tally = (counts: Map<number, number>) =>
  `{${[...counts]
    .sort(([a], [b]) => a - b)
    .map(([value, count]) => `${value}:${count}`)
    .join(' ')}}`

/** A number as a row prints it. */
export const fixed = (n: number) => (Number.isFinite(n) ? n.toFixed(2) : String(n))

/** What a window shows, as a row prints it: on a page given fewer ticks than refreshes, its gaps in
 *  ticks too and its hold in ticks. */
export const shows = (j: Judged) =>
  `${fixed(j.rate)}/s, delays ${tally(j.delays)}, intervals ${tally(j.intervals)} (spacing ${fixed(j.spacing)})${j.ticks ? `, ticks ${tally(j.ticks)} (spacing ${fixed(j.tickSpacing)})` : ''}, delay changes ${j.delayChanges}, pace turns ${j.turns}, skipped ${j.skipped}, twice ${j.twice}, out of order ${j.outOfOrder}, held ${j.held} (${fixed(j.maxHeld)} ${j.ticks ? 'tick' : 'refresh'} at most)`

/**
 * (d)'s floor for window `j` at a cost of `gpu` ms on a page given `hz` ticks a second: 5 % under
 * 90 % of what the cost allows — or, where under it, every `n + 1` refreshes, `n + 1` those the cost
 * and its margin fill, where the costliest frame begun a short interval of `n` after another, its
 * work behind that one's, ends past what any schedule gives it: its lead, the two GPU times, the
 * margin and two presents past `2n + 2` refreshes, the latest its image is shown at — a refresh
 * later than its whole ones, by a frame held one refresh at most (`loop/slot.ts`); a delay further
 * on would take a second image held, another mechanism. 10 ms ± 5 % behind 6 ms at 144 Hz: 6 +
 * 20.62 + 1.5 = 28.12 ms past 4 × 6.94 = 27.78, every second refresh, 72 a second, where 5 % under
 * 90 % of 90.9 is 77.7; steady, 6 + 20 + 1.5 = 27.5 fits, and the floor is the cost's.
 */
function floorD(j: Judged, hz: number, gpu: number) {
  const period = 1000 / hz,
    n = Math.floor((gpu + MARGIN_MS) / period),
    past = j.pair + MARGIN_MS + 2 * PRESENT_MS > (2 * n + 2) * period
  return Math.min(SHARE_D * allowed(hz, gpu), past ? (ALL * hz) / (n + 1) : Infinity)
}

/** What window `j` breaks of rules (b) and (d) — its cost `gpu` ms on a page given `hz` ticks a
 *  second (`floorD`) — and of (f) — a frame slotted on a refresh never measured —, said with
 *  `tag`. */
export function broken(j: Judged, hz: number, gpu: number, tag = '') {
  const breaks: string[] = []
  if (!even(j)) breaks.push(`b${tag}`)
  if (j.rate < floorD(j, hz, gpu) || j.maxHeld > 1 + 1e-9) breaks.push(`d${tag}`)
  if (j.unmeasured > 0) breaks.push(`f unmeasured${tag}`)
  return breaks
}

/** The changes of delay one image shown off its neighbours' delay makes, out and back — 2 —, where
 *  the images begun in `[from, to)` show one; 0 otherwise. A drift's onset
 *  (`paceGridRows.fixture.ts` `driftRow`): a cost rising at its steepest from a steady one is known
 *  a delay late and read by a two-second window that the steady costs outweigh, so a run of short
 *  intervals begun before its rise is read may end one image past its slot — 20 ms behind 2 ms at
 *  60 Hz drifting ±20 %, 0.026 ms an image at its onset: a run of four sized on 20.00/20.06 ms with
 *  0.17 ms to spare, its true costs 20.10 to 20.17 ms, 0.39 ms more, its last image 0.19 ms past its
 *  vsync —, as a step is given `FOLLOW_MS` to be followed. One image, once. */
export function onsetSlip(shots: readonly Shot[], from: number, to: number) {
  const seen = shots.filter((s) => s.at >= from && s.at < to && Number.isFinite(s.shown)),
    delay = (j: number) => seen[j].shown - seen[j].k
  for (let j = 1; j + 1 < seen.length; j++)
    if (delay(j) !== delay(j - 1) && delay(j + 1) === delay(j - 1)) return 2
  return 0
}

/** Window `j` under (c) and over (d)'s floor: listed, with its rate, for the law's bound. */
export const underC = (j: Judged, hz: number, gpu: number, tag = '') =>
  j.rate < SHARE_C * allowed(hz, gpu) && j.rate >= SHARE_D * allowed(hz, gpu)
    ? [`under c${tag} at ${fixed(j.rate)}/s`]
    : []

/** The floors of (c) and of (d) for a cost of `gpu` ms on a page given `hz` ticks a second. */
export const floors = (hz: number, gpu: number) =>
  `c ≥ ${fixed(SHARE_C * allowed(hz, gpu))}, floor ≥ ${fixed(SHARE_D * allowed(hz, gpu))}`

/** A ratio of images a second to what a cost allows, as rules (c) and (d) judge it: listed under
 *  (c), broken under the floor. */
export const ratioOf = (ratio: number) =>
  ratio < SHARE_D ? 'broken' : ratio < SHARE_C ? 'listed' : 'holds'
