// The rule the frame pace is held to, for the pace grid (`paceGrid*.test.ts`) and the device's
// played display (`tests/gpu/frame`), written from the rule and from nothing the pace computes:
// what a window of a played run shows (`judge`), whether it is even (`even`, rule (b)), the images
// a second a cost allows at a whole cadence (`allowed`, rules (c) and (d)), the bounds a drift crosses (`crossingsOf`,
// rule (e)), and the line a row prints.
import { LINE_COSTS } from './framePaceTrend.ts'
import { countBy } from '../../../math/src/sequence/counts.ts'
import { periodAt, PRESENT_MS, type Shot } from './paceGridQueue.fixture.ts'

/** The margin the rule gives a frame's GPU cost, ms: one image every cost and 1 ms. */
export const MARGIN_MS = 1
/** (c): every row shows 95 % at least of the images a second its cost allows. */
export const SHARE_C = 0.95
/** (d): a row falls under (c) only as the law's named bound, never more than 5 % under 90 % of the
 *  images its cost allows — the grid's hard floor; a row between it and (c) is listed, its rate to
 *  compare with the bound's formula, never failed. And a frame holds its submit one refresh at
 *  most. */
const SHARE_D = 0.9 * 0.95
/** (a), (g): the share of the unpaced loop's images, or of the display's refreshes, that counts as
 *  all of them — a window's first and last image fall where they fall. */
export const ALL = 0.995
/** (a): of two schedules that hold, one at the same delay or an earlier one is better where it
 *  shows 1 % more images, one at a later delay — a refresh more of latency — where it shows 3 %
 *  more. */
export const BETTER_SAME = 1.01,
  BETTER_LATER = 1.03

/** The images a second the rule allows a frame's cost of `cost` ms on a page given `hz` ticks a
 *  second: one image every fewest whole ticks the cost and 1 ms fit,
 *  `hz / ceil((cost + 1 ms) · hz / 1000)` (rules (c), (d)) — every interval the same: a cadence of
 *  two and three ticks in turn is uneven. */
export const allowed = (hz: number, cost: number) =>
  hz / Math.max(1, Math.ceil(((cost + MARGIN_MS) * hz) / 1000 - 1e-9))

/** What the images begun in `[from, to)` ms of a run show: the images a second shown, the mean
 *  interval between them (`spacing`, the page's refreshes), the histograms of their delays — the
 *  display's refreshes from each frame's begin to its image shown — and of the intervals, the
 *  changes of delay from image to image, the turns of the pace's `presentsAfter`, the images never
 *  shown, shown twice or out of order, the frames that held their submit and the longest hold (the
 *  page's refreshes), the frames the pace slotted on a refresh it had not measured, and the
 *  costliest frame's work: its GPU time, or its CPU lead where that is larger — a frame's cost as
 *  rule (g) reads it, which a whole cadence holds with the margin (`allowed`): 6 ms of lead and the
 *  margin pass a refresh of 144 Hz whatever the GPU time under it. The page's refresh spans
 *  `every` of the display's: two where the browser gives it every other — the ticks its frames
 *  are begun at, its schedule's whole intervals, and the tick a held frame waits for. */
export function judge(
  shots: readonly Shot[],
  vsyncs: Float64Array,
  from: number,
  to: number,
  every = 1,
) {
  const begun = shots.filter((shot) => shot.at >= from && shot.at < to),
    seen = begun.filter((shot) => Number.isFinite(shot.shown)),
    delays = new Map<number, number>(),
    intervals = new Map<number, number>()
  let delayChanges = 0,
    outOfOrder = 0,
    turns = 0,
    maxHeld = 0,
    work = 0
  for (let j = 0; j < seen.length; j++) {
    countBy(delays, seen[j].shown - seen[j].k, 1)
    if (j === 0) continue
    countBy(intervals, (seen[j].shown - seen[j - 1].shown) / every, 1)
    if (seen[j].shown - seen[j].k !== seen[j - 1].shown - seen[j - 1].k) delayChanges++
    if (seen[j].order < seen[j - 1].order) outOfOrder++
  }
  for (let j = 0; j < begun.length; j++) {
    if (j > 0 && begun[j].after !== begun[j - 1].after) turns++
    if (begun[j].held)
      maxHeld = Math.max(maxHeld, begun[j].heldMs / (every * periodAt(vsyncs, begun[j].k)))
    work = Math.max(work, begun[j].gpu, begun[j].lead)
  }
  const first = seen[0],
    last = seen[seen.length - 1],
    span = seen.length > 1 ? vsyncs[last.shown] - vsyncs[first.shown] : 0
  return {
    images: seen.length,
    rate: span > 0 ? ((seen.length - 1) * 1000) / span : 0,
    spacing: seen.length > 1 ? (last.shown - first.shown) / (seen.length - 1) / every : NaN,
    delays,
    intervals,
    delayChanges,
    turns,
    outOfOrder,
    skipped: begun.length - seen.length,
    twice: begun.filter((shot) => shot.presents > 1).length,
    held: begun.filter((shot) => shot.held).length,
    maxHeld,
    unmeasured: begun.filter((shot) => shot.refresh === null && shot.after > 0).length,
    work,
  }
}
export type Judged = ReturnType<typeof judge>

/** Rule (b): every image shown the same number of refreshes after its frame began, every interval
 *  between them the same whole number, none shown twice, left unshown or out of order. */
export const even = (j: Judged) =>
  j.intervals.size <= 1 &&
  j.delays.size === 1 &&
  j.skipped === 0 &&
  j.twice === 0 &&
  j.outOfOrder === 0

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

/** What a window shows, as a row prints it. */
export const shows = (j: Judged) =>
  `${fixed(j.rate)}/s, delays ${tally(j.delays)}, intervals ${tally(j.intervals)} (spacing ${fixed(j.spacing)}), delay changes ${j.delayChanges}, pace turns ${j.turns}, skipped ${j.skipped}, twice ${j.twice}, out of order ${j.outOfOrder}, held ${j.held} (${fixed(j.maxHeld)} refresh at most)`

/** The refresh bounds a drifting cost crosses from image to image of `costs` — each one's GPU time
 *  and CPU lead, ms — on refreshes of `period` ms, rule (e)'s: its GPU time and the margin; its
 *  lead, GPU time, the margin and its present; and two frames in flight, the one after a short
 *  interval behind the one before it — the lead, two GPU times, the margin and their two
 *  presents —; each passing a whole number of refreshes. */
export function crossingsOf(costs: readonly { gpu: number; lead: number }[], period: number) {
  const bounds = ({ gpu, lead }: { gpu: number; lead: number }) => [
    Math.ceil((gpu + MARGIN_MS) / period),
    Math.ceil((lead + gpu + MARGIN_MS + PRESENT_MS) / period),
    Math.ceil((lead + 2 * gpu + MARGIN_MS + 2 * PRESENT_MS) / period),
  ]
  let crossings = 0
  for (let i = 1; i < costs.length; i++) {
    const now = bounds(costs[i]),
      last = bounds(costs[i - 1])
    for (let b = 0; b < now.length; b++) crossings += Number(now[b] !== last[b])
  }
  return crossings
}

/** The images a drift may show a refresh late before its rise is read, rule (e)'s and
 *  framePaceDwell's drift test's alike: those begun before the trend holds the `LINE_COSTS` costs it
 *  reads a line through (`framePaceTrend.ts`), the first of them the drift's own. */
const UNREAD_RISE_IMAGES = LINE_COSTS - 1

/** Whether `shot` is shown a refresh past its schedule's delay, or later. */
export const shownLate = (shot: Shot) =>
  Number.isFinite(shot.shown) && shot.shown - shot.k > shot.after + 1

/** The images of a drift begun at `begin` ms that are `late` before the pace read its rise, which
 *  rule (e) excuses: those begun from `begin` to the first frame whose pace read its costs rising
 *  (`rising`), that one among them — each begun at an interval set before the rise was read —;
 *  none where more than `UNREAD_RISE_IMAGES` are, or where the pace never read it. Every other late
 *  image counts. Rule (e)'s and framePaceDwell's drift test's alike. */
export function unreadRise<T extends { at: number; rising: boolean }>(
  images: readonly T[],
  begin: number,
  late: (image: T) => boolean,
) {
  const read = images.find((image) => image.at >= begin && image.rising)
  if (!read) return new Set<T>()
  const early = images.filter((image) => image.at >= begin && image.at <= read.at && late(image))
  return new Set(early.length <= UNREAD_RISE_IMAGES ? early : [])
}

/** What window `j` breaks of rules (b) and (d) — its cost `gpu` ms on a page given `hz` ticks a
 *  second — and of (f) — a frame slotted on a refresh never measured —, said with `tag`. */
export function broken(j: Judged, hz: number, gpu: number, tag = '') {
  const breaks: string[] = []
  if (!even(j)) breaks.push(`b${tag}`)
  if (j.rate < SHARE_D * allowed(hz, gpu) || j.maxHeld > 1 + 1e-9) breaks.push(`d${tag}`)
  if (j.unmeasured > 0) breaks.push(`f unmeasured${tag}`)
  return breaks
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
