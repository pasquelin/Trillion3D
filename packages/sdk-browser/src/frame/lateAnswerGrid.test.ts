// The loop played on a device whose answers come late (`lateAnswer.fixture.ts`) shows what it
// shows on the grid's device, which answers the instant its work ends: the same images a second at
// the same delays and intervals, none skipped, shown twice or out of order (rule (b)). An answer's
// lateness is the browser's way back to the page, never time the device spends: the device runs
// the same images either way. The mission's page first — 16.1 ms of GPU behind 1.7 ms of script at
// 120 Hz, every second refresh at delay 3 on the grid's device (`paceGridFit.test.ts`, rule (h)),
// where the page's answers, 4.7 ms late at the median and 20 ms past its 95th percentile, left the
// loop's ticks out while the device idled and showed one image in three refreshes —; the same edge
// at 60, 90 and 144 Hz. Then what the late answers must leave as it is: 17.5 ms at 120 Hz, which
// two refreshes do not hold, never let through faster than on the grid's device nor queued — every
// image at one delay, none skipped, twice or out of order —; and one spike the loop's account of
// the device cannot know, a device truly behind, still drained: the schedule shown before it shown
// again a quarter second after it; and one the GPU timer reads, every image read as at an automatic
// render scale, on answers 20 ms late — the device idle a refresh at most behind its queue, one
// interval past the spacing, where the loop waited for every answer. Last the page's answers as
// measured — 4.7 ms at the median, one in twenty past 20, the longest 25 — and a tick the browser
// gives 6 ms late: two or three answers in a hundred come past the loop's reading of how late
// answers come, each read as a device behind, so the forecast is no image twice or out of order
// and up to three in a hundred shown at another delay or left out — not none.
import { createStage, play, type Load, type Stage } from './paceGrid.fixture.ts'
import { display, type Events, type Shot } from './paceGridQueue.fixture.ts'
import { ALL, even, fixed, judge, keysOf, shows, tally } from './paceGridRule.fixture.ts'
import { row, table, TAIL_MS } from './paceGridTable.fixture.ts'
import { late, lateStage, measured, onTicks, tailed, type Answer } from './lateAnswer.fixture.ts'

/** When the pace is judged settled, and the end of a run, ms: the loop learns how late the answers
 *  come from the pace's first spaced images on. */
const SETTLE_MS = 10000,
  END_MS = 14000
/** The spike's frame begins at `EVENT_MS`, ms, and costs `SPIKE_MS` of GPU. */
const EVENT_MS = 11000,
  SPIKE_MS = 40
/** How soon after the spike's work the device has run out, ms: a drain is a few refreshes, where a
 *  queue drained by what each frame gives back takes seconds — 24 ms at 0.32 ms a frame, 1.25 s. */
const DRAINED_MS = 250

/** The loads, `[refresh Hz, GPU ms, script ms]`: the mission's page, then the same edge at the
 *  other refreshes — a whole spacing that gives a fraction of a millisecond back (`wholeHolds`). */
const LOADS = [
  [120, 16.1, 1.7],
  [60, 16.1, 1.7],
  [90, 10, 2],
  [144, 20, 2],
] as const
/** A cost two refreshes of 120 Hz do not hold, behind the page's script. */
const HEAVY = [120, 17.5, 1.7] as const

/** The devices' answers: a fixed lateness, on the display's ticks, and the wall page's. */
const ANSWERS: readonly (readonly [string, Answer])[] = [
  ['4.7 ms late', late(4.7)],
  ['on the ticks', onTicks],
  ['4.7 ms late, 20 one in 16', tailed(4.7, 20)],
]
const PAGE_ANSWERS = ANSWERS[2]

/** A steady cost: `gpu` ms of GPU behind `lead` ms of script. */
const steady = (gpu: number, lead: number): Load => ({ gpu: () => gpu, lead: () => lead })

/** `load` played on `stage` at `hz`, the display's `events` with it: what its images begun once
 *  settled show, and what the engine said. */
async function settled(stage: Promise<Stage>, hz: number, load: Load, events: Events = {}) {
  const shown = display(hz, END_MS / 1000, events),
    { shots, vsyncs, failures } = await play(await stage, shown, load)
  return { shown: judge(shots, vsyncs, SETTLE_MS, END_MS - TAIL_MS), failures }
}

/** Each load played once on the grid's device, which answers at once, for its rows. */
const atOnce = new Map<string, ReturnType<typeof settled>>()
function atOnceOf(hz: number, gpu: number, lead: number) {
  const key = `${hz} ${gpu} ${lead}`
  if (!atOnce.has(key)) atOnce.set(key, settled(createStage(), hz, steady(gpu, lead)))
  return atOnce.get(key)!
}

/** One load on a device answering as `answer` says, held to that load answered at once: the same
 *  images, or where it is `heavy`, none let through — no more images a second, one delay, none
 *  skipped, twice or out of order. */
async function lateRow(
  [hz, gpu, lead]: readonly [number, number, number],
  answer: Answer,
  heavy: boolean,
) {
  const once = (await atOnceOf(hz, gpu, lead)).shown,
    { shown, failures } = await settled(lateStage(answer), hz, steady(gpu, lead)),
    breaks: string[] = []
  if (heavy) {
    if (shown.rate * ALL > once.rate) breaks.push('more images than answered at once')
    if (shown.delays.size !== 1) breaks.push('queued: more than one delay')
    if (shown.skipped || shown.twice || shown.outOfOrder) breaks.push('b')
  } else {
    if (!even(once)) breaks.push('b answered at once: the law’s, not the answers’')
    if (!even(shown)) breaks.push('b')
    if (shown.rate < ALL * once.rate) breaks.push('fewer images than answered at once')
    if (keysOf(shown.delays) !== keysOf(once.delays)) breaks.push('another delay')
    if (keysOf(shown.intervals) !== keysOf(once.intervals)) breaks.push('other intervals')
  }
  if (failures.length) breaks.push(`engine said ${failures.join(' ')}`)
  return { body: `${shows(shown)}; answered at once ${shows(once)}`, breaks }
}

/** `gpu` ms of GPU behind `lead` ms of script, but the first frame begun at `EVENT_MS` costs
 *  `SPIKE_MS`: the load, and that frame's image once begun. */
function spikeAmong(gpu: number, lead: number) {
  const spiked = { image: -1 },
    load: Load = {
      gpu: (i, t) => {
        if (spiked.image < 0 && t >= EVENT_MS) spiked.image = i
        return i === spiked.image ? SPIKE_MS : gpu
      },
      lead: () => lead,
    }
  return { load, spiked }
}

/** The page's load with one spike of `SPIKE_MS` at `EVENT_MS`, on the page's answers: rule (b)
 *  before it, and its schedule shown again `DRAINED_MS` after the spike's work. */
async function spikeRow() {
  const [hz, gpu, lead] = LOADS[0],
    { load } = spikeAmong(gpu, lead),
    from = EVENT_MS + SPIKE_MS + DRAINED_MS,
    shown = display(hz, (from + 2000 + TAIL_MS) / 1000)
  const { shots, vsyncs, failures } = await play(await lateStage(PAGE_ANSWERS[1]), shown, load),
    before = judge(shots, vsyncs, SETTLE_MS, EVENT_MS),
    after = judge(shots, vsyncs, from, from + 2000),
    breaks: string[] = []
  if (!even(before)) breaks.push('b before')
  if (!even(after)) breaks.push('b after')
  if (keysOf(after.delays) !== keysOf(before.delays))
    breaks.push(`not drained: delays ${tally(after.delays)} from ${fixed(from - EVENT_MS)} ms on`)
  if (failures.length) breaks.push(`engine said ${failures.join(' ')}`)
  return {
    body: `before ${shows(before)}; from ${fixed(from - EVENT_MS)} ms on ${shows(after)}`,
    breaks,
  }
}

/** How long the device idled once it ran the spike's image `s` and the images queued behind it,
 *  ms: from its run of them, each begun at its submit or at the end of the one before, to the
 *  submit of the first it had run out before — the presents between left out, a hair more. */
function idleAfter(shots: readonly Shot[], s: number) {
  let free = shots[s].workAt + shots[s].gpu
  for (let j = s + 1; j < shots.length; j++) {
    if (shots[j].workAt > free) return shots[j].workAt - free
    free += shots[j].gpu
  }
  return 0
}

/** The refreshes between each image shown, of those begun from image `from` and before `to` ms,
 *  and the one shown before it. */
function shownIntervals(shots: readonly Shot[], from: number, to: number) {
  const at = shots
    .filter((shot, i) => i >= from && shot.at < to && Number.isFinite(shot.shown))
    .map((shot) => shot.shown)
  return at.slice(1).map((refresh, i) => refresh - at[i])
}

/** The page's load with one spike of `SPIKE_MS` at `EVENT_MS` on a device that answers 20 ms after
 *  the work — its 95th percentile — and whose timer reads every image, as the engine's does at an
 *  automatic render scale: the device idle a refresh at most once it ran the spike's queue, and
 *  of the images shown from the one before the spike for a second, one at most an interval past
 *  the longest shown before it — the spike's own. Where the loop waited for the device to answer
 *  every image it held, the device idled the answer's 20 ms and the frame's script, and the image
 *  begun after the wait came three refreshes past its spacing. */
async function timedSpikeRow() {
  const [hz, gpu, lead] = LOADS[0],
    { load, spiked } = spikeAmong(gpu, lead),
    shown = display(hz, (EVENT_MS + 1000 + TAIL_MS) / 1000),
    played = await play(await lateStage(late(20), true), shown, load),
    { shots, vsyncs, failures } = played,
    before = judge(shots, vsyncs, SETTLE_MS, EVENT_MS),
    spacing = Math.max(...before.intervals.keys()),
    idle = idleAfter(shots, spiked.image),
    past = shownIntervals(shots, spiked.image - 1, EVENT_MS + 1000).filter((n) => n > spacing),
    breaks: string[] = []
  if (!even(before)) breaks.push('b before')
  if (idle > 1000 / hz) breaks.push(`the device idle ${fixed(idle)} ms after the spike's queue`)
  if (past.length > 1) breaks.push(`${past.length} intervals past ${spacing}: ${past.join(' ')}`)
  if (failures.length) breaks.push(`engine said ${failures.join(' ')}`)
  const body = `before ${shows(before)}; idle ${fixed(idle)} ms after the spike's queue; intervals past ${spacing}: ${past.join(' ') || 'none'}`
  return { body, breaks }
}

/** Of the images a page shows a second, the share the measured answers may show at another delay
 *  or leave out: the answers past the loop's reading of how late they come (`measured`). */
const PAST_READING = 0.03
/** The tick the browser gives late in the measured row, and by how much, ms. */
const LATE_TICK = { at: 12000, by: 6 }

/** The page's load on its answers as measured, a tick given late, held to it answered at once: no
 *  image twice or out of order, and at most `PAST_READING` of them shown at another delay or left
 *  out — none is not asked: an answer past the reading is a device behind to the loop. */
async function measuredRow() {
  const [hz, gpu, lead] = LOADS[0],
    once = (await atOnceOf(hz, gpu, lead)).shown,
    played = settled(lateStage(measured), hz, steady(gpu, lead), { late: LATE_TICK }),
    { shown, failures } = await played,
    breaks: string[] = []
  let other = 0,
    all = 0
  for (const [delay, count] of shown.delays) {
    all += count
    if (!once.delays.has(delay)) other += count
  }
  const left = Math.max(0, 1 - shown.rate / once.rate),
    share = other / Math.max(1, all) + left
  if (shown.twice || shown.outOfOrder) breaks.push('b: twice or out of order')
  if (share > PAST_READING) breaks.push(`${fixed(100 * share)} % at another delay or left out`)
  if (failures.length) breaks.push(`engine said ${failures.join(' ')}`)
  const body = `${shows(shown)}, ${fixed(100 * share)} % off; answered at once ${shows(once)}`
  return { body, breaks }
}

/** A row's name: its load and the device's answers. */
const headOf = ([hz, gpu, lead]: readonly [number, number, number], answers: string) =>
  `${hz} Hz ${gpu} ms lead ${lead}, answers ${answers}`

/** The rows `load` plays, one a device's answers, `heavy` or not. */
const rowsOf = (load: readonly [number, number, number], heavy: boolean) =>
  ANSWERS.map(([name, answer]) => [headOf(load, name), () => lateRow(load, answer, heavy)] as const)

/** The rows: every load on every device's answers, the heavy one, then the spike. */
const ROWS: readonly (readonly [string, () => ReturnType<typeof spikeRow>])[] = [
  ...LOADS.flatMap((load) => rowsOf(load, false)),
  ...rowsOf(HEAVY, true),
  [headOf(LOADS[0], `${PAGE_ANSWERS[0]}, one ${SPIKE_MS}-ms spike`), spikeRow],
  [headOf(LOADS[0], `20 ms late, every image timed, one ${SPIKE_MS}-ms spike`), timedSpikeRow],
  [headOf(LOADS[0], 'as measured, a tick 6 ms late'), measuredRow],
]

table(
  'the loop on a device whose answers come late shows what it shows on one that answers at once, lets through no cost the refreshes do not hold, and still drains a device behind it',
  () =>
    ROWS.map(
      ([head, played]) =>
        [
          head,
          async () => {
            const { body, breaks } = await played()
            return row(head, body, breaks)
          },
        ] as const,
    ),
)
