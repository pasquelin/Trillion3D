// The pace grid's rows (`paceGrid60.test.ts` and the others): a cost on a display of its refresh,
// behind a CPU lead of 0, 2 or 6 ms — or one that sways (`swayTests`) —, steady, wobbling ±5 %, with
// one spike of 40 or 100 ms, a step of +30 % or a drift of ±20 %, played through the loop
// (`paceGrid.fixture.ts`) and held to the rule (`paceGridRule.fixture.ts`), one table a family of
// rules (`paceGridTable.fixture.ts`).
import { createStage, play, type Load } from './paceGrid.fixture.ts'
import { holdingSchedules, unpaced, type Holding } from './paceGridOracle.fixture.ts'
import { display, PRESENT_MS, type Shot } from './paceGridQueue.fixture.ts'
import {
  ALL,
  allowed,
  BETTER_LATER,
  BETTER_SAME,
  broken,
  fixed,
  floors,
  judge,
  keysOf,
  MARGIN_MS,
  onsetSlip,
  ratioOf,
  shows,
  tally,
  underC,
  type Judged,
} from './paceGridRule.fixture.ts'
import { FALL_MS, FOLLOW_MS, row, table, TAIL_MS, type Row } from './paceGridTable.fixture.ts'

/** A CPU lead: its mean, ms, and how far it sways — each frame's that much over or under its mean
 *  in an even spread, a standard deviation of `sway`. */
type Lead = { mean: number; sway: number }
/** The CPU leads every cost is played behind. */
const LEADS: readonly Lead[] = [0, 2, 6].map((mean) => ({ mean, sway: 0 }))
/** When the pace is judged settled, ms: four of its two-second windows. */
const SETTLE_MS = 8000
/** When a spike or a step comes, ms. */
const EVENT_MS = 9000
/** The end of a settled run and of a run with an event, ms. */
const SETTLED_END_MS = 12000,
  EVENT_END_MS = 14000
/** A spike's queue is given this long to drain past the spike's own cost, ms. */
const DRAIN_MS = 250
/** The wobble's and the drift's share of the cost, the drift's period (+20 % 5 s in, −20 % 10 s
 *  later), the step's factor. */
const WOBBLE = 0.05,
  DRIFT = 0.2,
  DRIFT_MS = 20000,
  STEP = 1.3

type Variant = 'steady' | 'wobble' | 'drift' | 'step' | 'spike 40' | 'spike 100'

/** −1 to 1, spread evenly over the images: the golden ratio's turns. */
const evenly = (i: number) => 2 * ((i * 0.618034) % 1) - 1
/** A spike's GPU time, ms. */
const spikeOf = (variant: Variant) => (variant === 'spike 40' ? 40 : 100)

/** What a `variant` of a cost of `cost` ms behind `lead` costs, frame by frame. */
function loadOf(variant: Variant, cost: number, { mean, sway }: Lead): Load {
  const behind = (i: number) => mean + sway * Math.sign(evenly(i))
  if (variant === 'steady') return { gpu: () => cost, lead: behind }
  if (variant === 'wobble') return { gpu: (i) => cost * (1 + WOBBLE * evenly(i)), lead: behind }
  if (variant === 'step')
    return { gpu: (_, t) => (t < EVENT_MS ? cost : STEP * cost), lead: behind }
  if (variant === 'drift') {
    const turn = (t: number) => (2 * Math.PI * Math.max(0, t - SETTLE_MS)) / DRIFT_MS
    return { gpu: (_, t) => cost * (1 + DRIFT * Math.sin(turn(t))), lead: behind }
  }
  // The first frame begun at the event costs the spike.
  const spike = spikeOf(variant),
    at = { image: -1 }
  const gpu = (i: number, t: number) => {
    if (at.image < 0 && t >= EVENT_MS) at.image = i
    return i === at.image ? spike : cost
  }
  return { gpu, lead: behind }
}

const headOf = (hz: number, cost: number, { mean, sway }: Lead, variant: Variant) =>
  `${hz} Hz ${cost} ms lead ${sway ? `${mean} ± ${sway}` : mean} ${variant}`
const said = (failures: readonly string[]) =>
  failures.length ? [`engine said ${failures.join(' ')}`] : []

/** Whether a window shows every refresh a new image: all of them, one refresh apart, none left
 *  unseen. */
const everyRefresh = (j: Judged, hz: number) =>
  j.rate >= ALL * hz && keysOf(j.intervals) === '1' && j.skipped === 0

/** Rule (g): every refresh a new image, at the unpaced loop's delay where it keeps one and shows
 *  every refresh itself. An unpaced loop that leaves images unseen names no delay: its delays count
 *  the images it showed alone, and the ones it drops are those its work does not fit at that delay
 *  — 2 ms of script then 14 ms ± 5 % at 60 Hz ends past the refresh for its costliest frames, so
 *  no schedule shows every image one refresh after its frame began. */
function paysNothing(j: Judged, unpacedRun: Judged, hz: number) {
  const delay =
    !everyRefresh(unpacedRun, hz) ||
    unpacedRun.delays.size !== 1 ||
    keysOf(unpacedRun.delays) === keysOf(j.delays)
  return j.rate >= ALL * hz && keysOf(j.intervals) === '1' && delay
}

/** Rule (a): a schedule that holds and is better than the one shown — 1 % more images at the
 *  delay shown most or an earlier one, 3 % more at a later one. */
function betterThan(j: Judged, holding: readonly Holding[]) {
  let delay = NaN,
    most = 0
  for (const [value, count] of j.delays) if (count > most) [delay, most] = [value, count]
  return holding.find((s) => s.rate > (s.delay <= delay ? BETTER_SAME : BETTER_LATER) * j.rate)
}

/** A steady or wobbling cost, judged once settled: rules (a), (b), (c), (d), (g). */
async function settledRow(hz: number, cost: number, lead: Lead, variant: 'steady' | 'wobble') {
  const stage = await createStage(),
    shown = display(hz, SETTLED_END_MS / 1000),
    to = SETTLED_END_MS - TAIL_MS
  const paced = await play(stage, shown, loadOf(variant, cost, lead)),
    j = judge(paced.shots, paced.vsyncs, SETTLE_MS, to),
    free = await play(stage, shown, loadOf(variant, cost, lead), unpaced()),
    u = judge(free.shots, free.vsyncs, SETTLE_MS, to),
    holding =
      variant === 'steady'
        ? await holdingSchedules(stage, hz, [cost, lead.mean], loadOf(variant, cost, lead))
        : [],
    better = betterThan(j, holding),
    breaks = [...broken(j, hz, cost), ...said(paced.failures)]
  if (u.rate >= ALL * hz && j.rate < ALL * u.rate) breaks.push('a fewer than unpaced')
  if (better) breaks.push(`a slower than ${fixed(better.rate)}/s at delay ${better.delay}`)
  const under = Math.max(cost, lead.mean + lead.sway) + MARGIN_MS <= 1000 / hz
  if (under && !paysNothing(j, u, hz)) breaks.push('g')
  const schedules = holding.map((s) => `${fixed(s.rate)}/s at ${fixed(s.spacing)} delay ${s.delay}`)
  const body = `${shows(j)}; ${floors(hz, cost)}; unpaced ${fixed(u.rate)}/s delays ${tally(u.delays)}; holding ${schedules.join(', ') || 'not sought'}`
  return row(headOf(hz, cost, lead, variant), body, breaks, underC(j, hz, cost))
}

/** How long the work one spike of `spike` ms leaves behind a cost of `cost` ms takes to drain, ms:
 *  at most `spike − cost` of it, and a schedule that changes not (rule (e)) and shows the most
 *  images that hold (rules (a), (c)) gives each frame of `cost + 1` ms its 1 ms margin, of which
 *  its present spends `PRESENT_MS`, to drain. */
const drainOf = (spike: number, cost: number) =>
  (Math.max(0, spike - cost) / (MARGIN_MS - PRESENT_MS)) * (cost + MARGIN_MS)

/** One spike among steady costs: it never changes the schedule (rule (e)) — no turn of the delay
 *  there and back, the same delays and intervals before and after —, which holds (b), (c) and (d)
 *  before it and once its queue drained (`drainOf`), judged two seconds. */
async function spikeRow(hz: number, cost: number, lead: Lead, variant: 'spike 40' | 'spike 100') {
  const spike = spikeOf(variant),
    from = EVENT_MS + spike + DRAIN_MS + drainOf(spike, cost),
    to = from + 2000,
    shown = display(hz, (to + TAIL_MS) / 1000)
  const { shots, vsyncs, failures } = await play(
    await createStage(),
    shown,
    loadOf(variant, cost, lead),
  )
  const before = judge(shots, vsyncs, SETTLE_MS, EVENT_MS),
    drain = judge(shots, vsyncs, EVENT_MS + spike + DRAIN_MS, from),
    after = judge(shots, vsyncs, from, to),
    all = judge(shots, vsyncs, SETTLE_MS, to),
    breaks = [...broken(before, hz, cost, ' before'), ...broken(after, hz, cost, ' after')]
  if (all.turns > 1) breaks.push('e the schedule turned and back')
  const same =
    keysOf(before.delays) === keysOf(after.delays) &&
    keysOf(before.intervals) === keysOf(after.intervals)
  if (!same) breaks.push('e another schedule after')
  const listed = [...underC(before, hz, cost, ' before'), ...underC(after, hz, cost, ' after')]
  // The spike's work drained behind it: judged by none of the rule's rows, shown for the law.
  if (keysOf(drain.delays) !== keysOf(before.delays))
    listed.push(`e drained at delays ${tally(drain.delays)} until ${fixed(from - EVENT_MS)} ms`)
  const body = `before ${shows(before)}; after, from ${fixed(from - EVENT_MS)} ms past the spike, ${shows(after)}; pace turns ${all.turns}; ${floors(hz, cost)}`
  return row(headOf(hz, cost, lead, variant), body, [...breaks, ...said(failures)], listed)
}

/** A step of +30 %, a rise: followed within `FOLLOW_MS` — (b), (c), (d) at the new cost from then
 *  on — with one change of delay at most (rule (e)). */
async function stepRow(hz: number, cost: number, lead: Lead) {
  const to = EVENT_END_MS - TAIL_MS,
    shown = display(hz, EVENT_END_MS / 1000)
  const { shots, vsyncs, failures } = await play(
    await createStage(),
    shown,
    loadOf('step', cost, lead),
  )
  const after = judge(shots, vsyncs, EVENT_MS + FOLLOW_MS, to),
    all = judge(shots, vsyncs, SETTLE_MS, to),
    breaks = [...broken(after, hz, STEP * cost), ...said(failures)]
  if (all.turns > 1) breaks.push('e more than one change of delay')
  const body = `from ${FOLLOW_MS} ms after the step ${shows(after)}; over the run pace turns ${all.turns}, delay changes ${all.delayChanges}; ${floors(hz, STEP * cost)}`
  return row(headOf(hz, cost, lead, 'step'), body, breaks, underC(after, hz, STEP * cost))
}

/** The refresh bounds a drifting cost crosses, image to image: its GPU time and margin, and its
 *  lead, GPU time, margin and present, each passing a whole number of refreshes, `n + 1`; and, `n`
 *  the same, a frame begun `n` refreshes after another (a fraction's short interval), its work
 *  behind that one's, ending past its image's `n + 1`: lead, two GPU times, margin, 2 presents past
 *  `2n + 1` refreshes, no fraction holding there — 20 ms behind 2 at 60 Hz till 23.25 ms. */
function crossingsOf(shots: readonly Shot[], hz: number, from: number, to: number) {
  const period = 1000 / hz,
    pair = (shot: Shot) => shot.lead + 2 * shot.gpu + MARGIN_MS + 2 * PRESENT_MS
  let crossings = 0,
    last: number[] | undefined
  for (const shot of shots) {
    if (shot.at < from || shot.at >= to) continue
    const n = Math.ceil((shot.gpu + MARGIN_MS) / period) - 1,
      serial = Math.ceil((shot.lead + shot.gpu + MARGIN_MS + PRESENT_MS) / period),
      now = [n, serial, pair(shot) > (2 * n + 1) * period ? 1 : 0]
    if (last) crossings += Number(now[0] !== last[0]) + Number(now[1] !== last[1])
    if (last && now[0] === last[0]) crossings += Number(now[2] !== last[2])
    last = now
  }
  return crossings
}

/** A drift of ±20 %: one change of delay per crossing at most (rule (e)), the pace's and the
 *  images' — one image off its delay in its first `FOLLOW_MS` aside (`onsetSlip`) —, none skipped,
 *  twice or out of order, and every two-second window from `FOLLOW_MS` in at (c) of the costliest
 *  frame begun in it or the `FALL_MS` before it — a rise followed within a second, a fall 2.5 s. */
async function driftRow(hz: number, cost: number, lead: Lead) {
  const end = SETTLE_MS + DRIFT_MS,
    shown = display(hz, (end + 2 * TAIL_MS) / 1000)
  const { shots, vsyncs, failures } = await play(
    await createStage(),
    shown,
    loadOf('drift', cost, lead),
  )
  const all = judge(shots, vsyncs, SETTLE_MS, end),
    crossings = crossingsOf(shots, hz, SETTLE_MS, end),
    onset = onsetSlip(shots, SETTLE_MS, SETTLE_MS + FOLLOW_MS),
    breaks = said(failures),
    worst = { ratio: Infinity, from: NaN }
  for (let from = SETTLE_MS + FOLLOW_MS; from + 2000 <= end; from += 1000) {
    const costliest = judge(shots, vsyncs, from - FALL_MS, from + 2000).gpu,
      ratio = judge(shots, vsyncs, from, from + 2000).rate / allowed(hz, costliest)
    if (ratio < worst.ratio) Object.assign(worst, { ratio, from })
  }
  if (ratioOf(worst.ratio) === 'broken') breaks.push('d')
  if (all.turns > crossings) breaks.push('e pace turns past the crossings')
  if (all.delayChanges - onset > crossings) breaks.push('e delay changes past the crossings')
  if (all.skipped || all.twice || all.outOfOrder) breaks.push('b')
  if (all.maxHeld > 1 + 1e-9) breaks.push('d held')
  if (all.unmeasured) breaks.push('f unmeasured')
  const listed = ratioOf(worst.ratio) === 'listed' ? [`under c from ${worst.from} ms`] : []
  const body = `${shows(all)}; crossings ${crossings}; worst two-second window from ${worst.from} ms at ${fixed(worst.ratio)} of its cost's images`
  return row(headOf(hz, cost, lead, 'drift'), body, breaks, listed)
}

/** Every `(cost, lead)` of `costs` and `leads` at `hz`, each giving the rows `of` plays. */
const each =
  (
    hz: number,
    costs: readonly number[],
    variants: readonly Variant[],
    of: (cost: number, lead: Lead, variant: Variant) => Promise<Row>,
    leads: readonly Lead[] = LEADS,
  ) =>
  () =>
    costs.flatMap((cost) =>
      leads.flatMap((lead) =>
        variants.map(
          (variant) => [headOf(hz, cost, lead, variant), () => of(cost, lead, variant)] as const,
        ),
      ),
    )

/** The grid at `hz` over `costs`: three tables, one a family of rules. */
export function gridTests(hz: number, costs: readonly number[]) {
  table(
    `at ${hz} Hz a steady or wobbling cost behind a CPU lead is shown at one delay, at the two whole intervals about its spacing, as fast as the unpaced loop where it shows every refresh and as any schedule that holds, at 95 % of what its cost allows, listed under it down to the floor`,
    each(hz, costs, ['steady', 'wobble'], (cost, lead, variant) =>
      settledRow(hz, cost, lead, variant as 'steady' | 'wobble'),
    ),
  )
  table(
    `at ${hz} Hz one spike of 40 or 100 ms among steady costs never changes the schedule`,
    each(hz, costs, ['spike 40', 'spike 100'], (cost, lead, variant) =>
      spikeRow(hz, cost, lead, variant as 'spike 40' | 'spike 100'),
    ),
  )
  table(
    `at ${hz} Hz a step of +30 % is followed within about a second, one change of delay at most, and a drift of ±20 % with one change of delay per crossing at most`,
    each(hz, costs, ['step', 'drift'], (cost, lead, variant) =>
      variant === 'step' ? stepRow(hz, cost, lead) : driftRow(hz, cost, lead),
    ),
  )
}

/** Rows whose CPU lead sways, `[hz, GPU ms, lead mean, sway]`: its mean bounds the schedule, its
 *  spread is a late start the delay's slack absorbs — steady and wobbling, rules (a) to (d), (g). */
export function swayTests(rows: readonly (readonly [number, number, number, number])[]) {
  for (const [hz, cost, mean, sway] of rows)
    table(
      `at ${hz} Hz ${cost} ms behind a CPU lead of ${mean} ms swaying ${sway} either way is shown as the lead's mean allows, at one delay`,
      each(
        hz,
        [cost],
        ['steady', 'wobble'],
        (_, lead, variant) => settledRow(hz, cost, lead, variant as 'steady' | 'wobble'),
        [{ mean, sway }],
      ),
    )
}
