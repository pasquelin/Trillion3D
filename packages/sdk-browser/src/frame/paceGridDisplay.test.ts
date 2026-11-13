// Rule (f) of the frame pace (`paceGrid.fixture.ts`, `paceGridTable.fixture.ts`): a display whose rate
// changes mid-session — 120 Hz falling to 60, a browser giving the page every other refresh, a tick
// a third of a refresh late or run twice, a hidden page given no tick for five seconds — is followed
// again within about a second of the change: from then on one delay, the two whole intervals about
// the spacing and (c) at the ticks the page is given (listed under it down to (d)'s floor), the pace
// never turning again (no cycle), never slotting a frame on a refresh it has not measured nor on one
// the display no longer refreshes at. A page given every other refresh is judged in its ticks, as
// the display's masks say (`paceGridRule.fixture.ts` `onTicks`): one delay where the display shows
// it at those ticks alone, two a refresh apart that follow the gaps where it shows it between them.
import { isDeepStrictEqual } from 'node:util'
import { createStage, play } from './paceGrid.fixture.ts'
import { display, type Events } from './paceGridQueue.fixture.ts'
import { broken, floors, judge, shows, underC } from './paceGridRule.fixture.ts'
import { FOLLOW_MS, row, table, TAIL_MS } from './paceGridTable.fixture.ts'

/** A display's change: its name, the display's refresh before it, the run's length, what the
 *  display does, when the change is complete (ms), the ticks a second the page is then given, the
 *  refresh the display then has (where it is not the first), and the costs played, ms. */
type Change = {
  name: string
  hz: number
  seconds: number
  events: Events
  from: number
  rate: number
  refresh?: number
  costs: readonly number[]
}

/** The CPU leads each change is played behind, ms. */
const LEADS = [0, 6] as const

/** The changes at 60 and 120 Hz of a tick late or run twice and of a hidden page. */
const ticksAt = (hz: number, costs: readonly number[]): Change[] => [
  {
    name: 'a tick a third of a refresh late at 9 s',
    ...{ hz, seconds: 14, from: 9000, rate: hz, costs },
    events: { late: { at: 9000, by: 1000 / hz / 3 } },
  },
  {
    name: 'a tick run twice at 9 s',
    ...{ hz, seconds: 14, from: 9000, rate: hz, costs },
    events: { twice: { at: 9000 } },
  },
  {
    name: 'a hidden page given no tick for 5 s from 8 s',
    ...{ hz, seconds: 19, from: 13000, rate: hz, costs },
    events: { hidden: { at: 8000, ms: 5000 } },
  },
]

const CHANGES: Change[] = [
  {
    name: 'a display falling from 120 to 60 Hz at 6 s',
    ...{ hz: 120, seconds: 12, from: 6000, rate: 60, refresh: 1000 / 60 },
    events: { rate: { at: 6000, hz: 60 } },
    costs: [5, 9, 14, 20],
  },
  {
    name: 'a browser giving the page every other refresh of 60 Hz from 6 s',
    ...{ hz: 60, seconds: 12, from: 6000, rate: 30 },
    events: { cap: { at: 6000, every: 2 } },
    costs: [5, 14, 25, 40],
  },
  {
    name: 'a browser giving the page every other refresh of 60 Hz from 6 s, shown at those alone',
    ...{ hz: 60, seconds: 12, from: 6000, rate: 30 },
    events: { cap: { at: 6000, every: 2, onTicks: true } },
    costs: [40],
  },
  ...ticksAt(60, [8, 17.5, 25]),
  ...ticksAt(120, [5, 14]),
]

/** The row of `change` at `cost` ms behind `lead` ms, as the table prints it and `PACE_TRACE` names
 *  it (`paceGridTrace.fixture.ts`). */
const headOf = (change: Change, cost: number, lead: number) =>
  `${change.name}, ${change.hz} Hz ${cost} ms lead ${lead}`

/** `change` played at a cost of `cost` ms behind a lead of `lead` ms, judged from `FOLLOW_MS`
 *  after it. */
async function changeRow(change: Change, cost: number, lead: number) {
  const end = change.seconds * 1000 - TAIL_MS,
    from = change.from + FOLLOW_MS,
    shown = display(change.hz, change.seconds, change.events)
  const { shots, vsyncs, failures } = await play(await createStage(), shown, {
    gpu: () => cost,
    lead: () => lead,
  })
  const j = judge(shots, vsyncs, from, end, shown),
    breaks = broken(j, change.rate, cost)
  if (j.turns > 0) breaks.push('f cycles')
  // A page given every refresh of the window is judged with the display's masks as without them.
  if (!j.ticks && !isDeepStrictEqual(j, judge(shots, vsyncs, from, end)))
    breaks.push('masks moved a page given every refresh')
  if (judge(shots, vsyncs, 0, end).unmeasured > 0) breaks.push('f unmeasured before')
  const { refresh } = change,
    stale = shots.filter(
      (shot) =>
        shot.at >= from &&
        shot.at < end &&
        refresh !== undefined &&
        shot.refresh !== null &&
        Math.abs(shot.refresh - refresh) > 0.1 * refresh,
    ).length
  if (stale > 0) breaks.push(`f ${stale} frames on a refresh the display no longer has`)
  if (failures.length) breaks.push(`engine said ${failures.join(' ')}`)
  return row(
    headOf(change, cost, lead),
    `from ${FOLLOW_MS} ms after it ${shows(j)}; ${floors(change.rate, cost)}`,
    breaks,
    underC(j, change.rate, cost),
  )
}

for (const change of CHANGES)
  table(
    `${change.name} at ${change.hz} Hz is followed again within about a second and never cycles`,
    () =>
      change.costs.flatMap((cost) =>
        LEADS.map(
          (lead) =>
            [headOf(change, cost, lead), () => changeRow(change, cost, lead)] as const,
        ),
      ),
  )
