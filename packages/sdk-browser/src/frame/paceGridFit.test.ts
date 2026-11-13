// Rule (h) of the frame pace, beside the grid's (`paceGridRows.fixture.ts`): a load whose costliest
// frame and its present fit `n` refreshes, its script and that frame within the refresh after, is
// shown every `n` refreshes at one delay — the device runs each image in its `n` refreshes, its
// present among them; a run's margin is spent at its end, never a frame's (`framePaceLaw.ts`
// `leastIn`). The mission's page: 16.1 ms of GPU swaying 0.2 either way behind 1.6 ms of script at
// 120 Hz, every second refresh — 60 images a second, where 1 ms a frame refused two refreshes
// (16.1 + 1 > 16.67) and showed 58.5, and the page one in three.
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
