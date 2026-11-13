// Rule (h) of the frame pace, beside the grid's (`paceGridRows.fixture.ts`): a load whose costliest
// frame and its present fit `n` refreshes, its script and that frame within the refresh after, is
// shown every `n` refreshes at one delay — the whole spacing, held on what each frame gives back of
// its `n` refreshes past its work and present (`framePaceLaw.ts` `wholeHolds`): 16.1 ms of GPU
// swaying 0.2 either way behind 1.6 ms of script at 120 Hz, every second refresh. The same load
// rising to where its frames give nothing back leaves the whole spacing before an image is late:
// the band that keeps a schedule counts each frame's present too (`leastIn`, `holds`).
import { createStage, play } from './paceGrid.fixture.ts'
import { display, PRESENT_MS } from './paceGridQueue.fixture.ts'
import { ALL, broken, floors, judge, keysOf, shows } from './paceGridRule.fixture.ts'
import { row, table, TAIL_MS } from './paceGridTable.fixture.ts'

/** When the pace is judged settled and the run's end, ms (`paceGridRows.fixture.ts`'s). */
const SETTLE_MS = 8000,
  END_MS = 12000

/** The rows: a display's refresh, the GPU time and how far it sways either way, the CPU lead, ms. */
const ROWS = [[120, 16.1, 0.2, 1.6]] as const

/** −1 to 1, spread evenly over the images: the golden ratio's turns. */
const evenly = (i: number) => 2 * ((i * 0.618034) % 1) - 1

/** One row: rules (b) and (d), and (h) — every `n` refreshes, `n` the refreshes the costliest frame
 *  and its present fill. */
async function fitRow(hz: number, gpu: number, sway: number, lead: number) {
  const period = 1000 / hz,
    every = Math.ceil((gpu + sway + PRESENT_MS) / period),
    shown = display(hz, END_MS / 1000),
    load = { gpu: (i: number) => gpu + sway * evenly(i), lead: () => lead }
  const { shots, vsyncs, failures } = await play(await createStage(), shown, load),
    j = judge(shots, vsyncs, SETTLE_MS, END_MS - TAIL_MS),
    breaks = broken(j, hz, gpu)
  if (j.rate < (ALL * hz) / every || keysOf(j.intervals) !== String(every))
    breaks.push(`h not every ${every} refreshes`)
  if (failures.length) breaks.push(`engine said ${failures.join(' ')}`)
  const body = `${shows(j)}; every ${every} refreshes is ${(hz / every).toFixed(2)}/s; ${floors(hz, gpu)}`
  return row(`${hz} Hz ${gpu} ± ${sway} ms lead ${lead}`, body, breaks)
}

table(
  'a load whose costliest frame and its present fit n refreshes, its script within them, is shown every n refreshes at one delay',
  () =>
    ROWS.map(
      ([hz, gpu, sway, lead]) =>
        [`${hz} Hz ${gpu} ± ${sway} ms lead ${lead}`, () => fitRow(hz, gpu, sway, lead)] as const,
    ),
)

/** The rising rows: a display's refresh, the GPU time before and after its rise and how far it
 *  sways either way, the CPU lead, ms. */
const RISING = [[120, 16.1, 16.5, 0.2, 1.6]] as const
/** When the rise begins, how long it takes, and the run's end, ms. */
const RISE_MS = 9000,
  RISING_MS = 2000,
  RISEN_END_MS = 14000

const risingHead = (hz: number, from: number, to: number, sway: number, lead: number) =>
  `${hz} Hz ${from} ± ${sway} ms rising to ${to} lead ${lead}`

/** One row of a load shown every `n` refreshes whose cost then rises past what they give back:
 *  rules (b) and (d) from the settled pace to the run's end — one delay, no image late, none
 *  skipped. At 16.5 ms each frame's work and present (16.75 ms) pass two refreshes (16.67): kept
 *  at them, the device's queue grows 0.08 ms a frame till an image misses its slot. */
async function riseRow(hz: number, from: number, to: number, sway: number, lead: number) {
  const rise = (t: number) => Math.min(1, Math.max(0, t - RISE_MS) / RISING_MS)
  const shown = display(hz, RISEN_END_MS / 1000),
    load = {
      gpu: (i: number, t: number) => from + (to - from) * rise(t) + sway * evenly(i),
      lead: () => lead,
    }
  const { shots, vsyncs, failures } = await play(await createStage(), shown, load),
    j = judge(shots, vsyncs, SETTLE_MS, RISEN_END_MS - TAIL_MS),
    breaks = broken(j, hz, to)
  if (failures.length) breaks.push(`engine said ${failures.join(' ')}`)
  return row(risingHead(hz, from, to, sway, lead), `${shows(j)}; ${floors(hz, to)}`, breaks)
}

table(
  'a load shown every n refreshes whose cost rises past what they give back leaves them before the device’s queue makes an image late: one delay, none skipped',
  () =>
    RISING.map(
      ([hz, from, to, sway, lead]) =>
        [risingHead(hz, from, to, sway, lead), () => riseRow(hz, from, to, sway, lead)] as const,
    ),
)
