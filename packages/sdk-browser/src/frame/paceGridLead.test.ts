// The frame pace behind a CPU lead whose mean fits a refresh and whose mean and two deviations pass
// it (`paceGridRows.fixture.ts` `swayTests`): only the lead's mean bounds a schedule, its spread is a
// late start the delay's slack absorbs. 7.2 ± 1.5 ms of script behind 8.9 ms of GPU at 120 Hz (the
// light load of the vehicle cadence proof): about 100 images a second at one delay, never 60; and
// 6 ± 0.8 ms behind 7 ms at 144 Hz. And a frame whose lead from its tick fits the refresh — its
// script, the page's callbacks and the rendering update after it — is drawn in its tick
// (`loop/interactiveFrame.ts` `drawsAfterUpdate`): drawn after the update, its work would begin
// past them for no earlier image.
import { createStage, play } from './paceGrid.fixture.ts'
import { display } from './paceGridQueue.fixture.ts'
import { broken, judge, shows } from './paceGridRule.fixture.ts'
import { swayTests } from './paceGridRows.fixture.ts'
import { row, table, TAIL_MS } from './paceGridTable.fixture.ts'

swayTests([
  [120, 8.9, 7.2, 1.5],
  [144, 7, 6, 0.8],
])

/** When the rows are judged settled, and their run's end, ms. */
const SETTLED_MS = 8000,
  END_MS = 12000

/** `cost` ms of GPU at 120 Hz behind 1 ms of script and 2 of the page's callbacks and the update:
 *  every frame drawn in its tick, the rule held. */
async function inTickRow(cost: number) {
  const hz = 120,
    head = `${hz} Hz ${cost} ms lead 1, callbacks and update 2`,
    load = { gpu: () => cost, lead: () => 1, update: 2 },
    shown = display(hz, END_MS / 1000),
    { shots, vsyncs, failures } = await play(await createStage(), shown, load),
    j = judge(shots, vsyncs, SETTLED_MS, END_MS - TAIL_MS),
    posted = shots.filter((shot) => shot.posted).length,
    breaks = broken(j, hz, cost)
  if (posted > 0) breaks.push(`${posted} frames drawn after the update`)
  if (failures.length) breaks.push(`engine said ${failures.join(' ')}`)
  return row(head, `${shows(j)}; ${posted} drawn after the update`, breaks)
}

table(
  'a frame whose lead from its tick fits the refresh is drawn in its tick, unpaced or paced',
  () => [6, 10].map((cost) => [`120 Hz ${cost} ms`, () => inTickRow(cost)] as const),
)
