// The pace grid's rows (`paceGrid60.test.ts` and the others): a cost on a display of its refresh,
// behind a CPU lead of 0, 2 or 6 ms, steady, wobbling ±5 %, with one spike of 40 or 100 ms, a step
// of +30 % or a drift of ±20 %, played through the loop (`paceGrid.fixture.ts`) and held to the
// rule (`paceGridRule.fixture.ts`). Each family is one test: it plays every row, prints every row
// (`t.diagnostic`) and fails once, with the line of every row that breaks the rule — the table the
// pace's author works from.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createStage, play, type Load } from './paceGrid.fixture.ts'
import { fastestHolding, unpaced } from './paceGridOracle.fixture.ts'
import { display, PRESENT_MS, type Shot } from './paceGridQueue.fixture.ts'
import {
  ALL,
  allowed,
  broken,
  FASTEST,
  fixed,
  floors,
  judge,
  keysOf,
  MARGIN_MS,
  SHARE_C,
  shows,
  tally,
  type Judged,
} from './paceGridRule.fixture.ts'

/** The CPU leads every cost is played behind, ms. */
const LEADS = [0, 2, 6] as const
/** When the pace is judged settled, ms: four of its two-second windows. */
const SETTLE_MS = 8000
/** When a spike or a step comes, ms. */
const EVENT_MS = 9000
/** How long a real change is given to be followed, "about one second", ms. */
export const FOLLOW_MS = 1250
/** The end of a settled run and of a run with an event, ms; the images begun in the last `TAIL_MS`
 *  are not judged, as they may still be owed as the run ends. */
const SETTLED_END_MS = 12000,
  EVENT_END_MS = 14000
export const TAIL_MS = 500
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

/** What a `variant` of a cost of `cost` ms behind a lead of `lead` ms costs, frame by frame. */
function loadOf(variant: Variant, cost: number, lead: number): Load {
  const behind = () => lead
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

/** A row of a table: its line, and what it breaks of the rule. */
export type Row = { line: string; breaks: string[] }
export const row = (head: string, body: string, breaks: string[]): Row => ({
  line: `${head}: ${body} — ${breaks.length ? `BREAKS ${breaks.join(', ')}` : 'holds'}`,
  breaks,
})
const headOf = (hz: number, cost: number, lead: number, variant: Variant) =>
  `${hz} Hz ${cost} ms lead ${lead} ${variant}`

/** Rule (g): every refresh a new image, at the unpaced loop's delay where it keeps one. */
function paysNothing(j: Judged, unpacedRun: Judged, hz: number) {
  const delay = unpacedRun.delays.size !== 1 || keysOf(unpacedRun.delays) === keysOf(j.delays)
  return j.rate >= ALL * hz && keysOf(j.intervals) === '1' && delay
}

/** A steady or wobbling cost, judged once settled: rules (a), (b), (c), (d), (g). */
async function settledRow(hz: number, cost: number, lead: number, variant: 'steady' | 'wobble') {
  const stage = await createStage(),
    shown = display(hz, SETTLED_END_MS / 1000),
    to = SETTLED_END_MS - TAIL_MS
  const paced = await play(stage, shown, loadOf(variant, cost, lead)),
    j = judge(paced.shots, paced.vsyncs, SETTLE_MS, to),
    free = await play(stage, shown, loadOf(variant, cost, lead), unpaced()),
    u = judge(free.shots, free.vsyncs, SETTLE_MS, to),
    fastest = variant === 'steady' ? await fastestHolding(stage, hz, cost, lead) : undefined,
    breaks = broken(j, hz, cost)
  if (u.rate >= ALL * hz && j.rate < ALL * u.rate) breaks.push('a fewer than unpaced')
  if (fastest && j.rate < FASTEST * fastest.rate) breaks.push('a slower than one that holds')
  if (Math.max(cost, lead) + MARGIN_MS <= 1000 / hz && !paysNothing(j, u, hz)) breaks.push('g')
  if (paced.failures.length) breaks.push(`engine said ${paced.failures.join(' ')}`)
  const oracle = fastest
    ? `, fastest holding ${fixed(fastest.rate)}/s at ${fixed(fastest.spacing)} composed ${fastest.after} on`
    : ''
  const unpacedSays = `unpaced ${fixed(u.rate)}/s delays ${tally(u.delays)}${oracle}`
  return row(
    headOf(hz, cost, lead, variant),
    `${shows(j)}; ${floors(hz, cost)}; ${unpacedSays}`,
    breaks,
  )
}

/** One spike among steady costs: it never changes the schedule (rule (e)), which holds (b), (c)
 *  and (d) before it and once its queue drained. */
async function spikeRow(hz: number, cost: number, lead: number, variant: 'spike 40' | 'spike 100') {
  const to = EVENT_END_MS - TAIL_MS,
    shown = display(hz, EVENT_END_MS / 1000)
  const { shots, vsyncs, failures } = await play(
    await createStage(),
    shown,
    loadOf(variant, cost, lead),
  )
  const before = judge(shots, vsyncs, SETTLE_MS, EVENT_MS),
    after = judge(shots, vsyncs, EVENT_MS + spikeOf(variant) + DRAIN_MS, to),
    all = judge(shots, vsyncs, SETTLE_MS, to),
    breaks = [...broken(before, hz, cost, ' before'), ...broken(after, hz, cost, ' after')]
  if (all.turns > 0) breaks.push('e the schedule turned')
  const same =
    keysOf(before.delays) === keysOf(after.delays) &&
    keysOf(before.intervals) === keysOf(after.intervals)
  if (!same) breaks.push('e another schedule after')
  if (failures.length) breaks.push(`engine said ${failures.join(' ')}`)
  const body = `before ${shows(before)}; after ${shows(after)}; pace turns ${all.turns}; ${floors(hz, cost)}`
  return row(headOf(hz, cost, lead, variant), body, breaks)
}

/** A step of +30 %: followed within `FOLLOW_MS` — (b), (c), (d) at the new cost from then on —
 *  with one change of delay at most (rule (e)). */
async function stepRow(hz: number, cost: number, lead: number) {
  const to = EVENT_END_MS - TAIL_MS,
    shown = display(hz, EVENT_END_MS / 1000)
  const { shots, vsyncs, failures } = await play(
    await createStage(),
    shown,
    loadOf('step', cost, lead),
  )
  const after = judge(shots, vsyncs, EVENT_MS + FOLLOW_MS, to),
    all = judge(shots, vsyncs, SETTLE_MS, to),
    breaks = broken(after, hz, STEP * cost)
  if (all.turns > 1) breaks.push('e more than one change of delay')
  if (failures.length) breaks.push(`engine said ${failures.join(' ')}`)
  const body = `from ${FOLLOW_MS} ms after the step ${shows(after)}; over the run pace turns ${all.turns}, delay changes ${all.delayChanges}; ${floors(hz, STEP * cost)}`
  return row(headOf(hz, cost, lead, 'step'), body, breaks)
}

/** The refresh bounds a drifting cost crosses, image to image: its GPU time and margin, and its
 *  lead, GPU time, margin and present, each passing a whole number of refreshes. */
function crossingsOf(shots: readonly Shot[], hz: number, from: number, to: number) {
  const period = 1000 / hz,
    bounds = (shot: Shot) => [
      Math.ceil((shot.gpu + MARGIN_MS) / period),
      Math.ceil((shot.lead + shot.gpu + MARGIN_MS + PRESENT_MS) / period),
    ]
  let crossings = 0,
    last: number[] | undefined
  for (const shot of shots) {
    if (shot.at < from || shot.at >= to) continue
    const now = bounds(shot)
    if (last) crossings += Number(now[0] !== last[0]) + Number(now[1] !== last[1])
    last = now
  }
  return crossings
}

/** A drift of ±20 %: one change of delay per crossing at most (rule (e)), the pace's and the
 *  images', none skipped, twice or out of order, and every two-second window from `FOLLOW_MS` in
 *  at (c) of its costliest frame. */
async function driftRow(hz: number, cost: number, lead: number) {
  const end = SETTLE_MS + DRIFT_MS,
    shown = display(hz, (end + 2 * TAIL_MS) / 1000)
  const { shots, vsyncs, failures } = await play(
    await createStage(),
    shown,
    loadOf('drift', cost, lead),
  )
  const all = judge(shots, vsyncs, SETTLE_MS, end),
    crossings = crossingsOf(shots, hz, SETTLE_MS, end),
    breaks: string[] = []
  const worst = { ratio: Infinity, from: NaN }
  for (let from = SETTLE_MS + FOLLOW_MS; from + 2000 <= end; from += 1000) {
    const j = judge(shots, vsyncs, from, from + 2000),
      ratio = j.rate / (SHARE_C * allowed(hz, j.gpu))
    if (ratio < worst.ratio) Object.assign(worst, { ratio, from })
  }
  if (worst.ratio < 1) breaks.push('c')
  if (all.turns > crossings) breaks.push('e pace turns past the crossings')
  if (all.delayChanges > crossings) breaks.push('e delay changes past the crossings')
  if (all.skipped || all.twice || all.outOfOrder) breaks.push('b')
  if (all.maxHeld > 1 + 1e-9) breaks.push('d')
  if (all.unmeasured) breaks.push('f unmeasured')
  if (failures.length) breaks.push(`engine said ${failures.join(' ')}`)
  const body = `${shows(all)}; crossings ${crossings}; worst two-second window from ${worst.from} ms at ${fixed(worst.ratio)} of (c)`
  return row(headOf(hz, cost, lead, 'drift'), body, breaks)
}

/** One test named `name` playing `rows` in turn — a row that throws is a row that breaks —,
 *  printing every row and failing once, with the line of each row that breaks the rule. */
export function table(name: string, rows: () => (readonly [string, () => Promise<Row>])[]) {
  test(name, async (t) => {
    const played: Row[] = []
    for (const [head, next] of rows())
      played.push(
        await next().catch((error: unknown) => row(head, `threw ${String(error)}`, ['threw'])),
      )
    t.diagnostic(played.map(({ line }) => line).join('\n'))
    const red = played.filter(({ breaks }) => breaks.length > 0)
    const lines = red.map(({ line }) => line).join('\n')
    assert.equal(red.length, 0, `${red.length} of ${played.length} rows break the rule:\n${lines}`)
  })
}

/** Every `(cost, lead)` of `costs` and `LEADS` at `hz`, each giving the rows `of` plays. */
const each =
  (
    hz: number,
    costs: readonly number[],
    variants: readonly Variant[],
    of: (cost: number, lead: number, variant: Variant) => Promise<Row>,
  ) =>
  () =>
    costs.flatMap((cost) =>
      LEADS.flatMap((lead) =>
        variants.map(
          (variant) => [headOf(hz, cost, lead, variant), () => of(cost, lead, variant)] as const,
        ),
      ),
    )

/** The grid at `hz` over `costs`: three tables, one a family of rules. */
export function gridTests(hz: number, costs: readonly number[]) {
  table(
    `at ${hz} Hz a steady or wobbling cost behind a CPU lead is shown at one delay, at the two whole intervals about its spacing, as fast as the fastest schedule that holds, as the unpaced loop where it shows every refresh, at 95 % of what its cost allows`,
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
