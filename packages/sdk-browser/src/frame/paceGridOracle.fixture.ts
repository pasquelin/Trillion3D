// The pacers the pace grid plays beside the engine's (`paceGridRows.fixture.ts`), through the same
// loop, slot, queue and display (`paceGrid.fixture.ts`): the loop with no pace (rule (a): the
// unpaced loop's images, rule (g): its delay) and fixed schedules, of which rule (a)'s even ones
// that hold a cost, the least spacing at each delay (`holdingSchedules`).
import { play, type Load, type Pacer, type Stage } from './paceGrid.fixture.ts'
import { display, type Display } from './paceGridQueue.fixture.ts'
import { even, judge, MARGIN_MS } from './paceGridRule.fixture.ts'

/** The oracle's run and the window it judges, ms; how far past the cost's own spacing it seeks and
 *  its step, refreshes; the halvings that narrow it. */
const ORACLE_S = 2.25,
  ORACLE_FROM = 500,
  ORACLE_TO = 1750,
  REACH = 4,
  STEP_UP = 0.25,
  HALVINGS = 7

/** The loop with no pace: every refresh the device admits drawn, each image on the canvas with its
 *  own submit. */
export const unpaced = (): Pacer => ({
  skips: () => false,
  tick() {},
  presentsAfter: 0,
  refreshMs: null,
  pacing: false,
  drew() {},
  noteCpu() {},
  observe() {},
})

/** A fixed schedule on a display of `period` ms: frame `j` begun at the first tick from refresh
 *  `round(j · spacing)` after the first frame's, each image composed for its slot `after` refreshes
 *  on (none: with its own submit). */
export function scheduled(spacing: number, after: number, period: number): Pacer {
  const at = { first: NaN, frames: 0 }
  return {
    skips(now: number) {
      if (Number.isNaN(at.first)) at.first = now
      return Math.round((now - at.first) / period) < Math.round(at.frames * spacing)
    },
    tick() {
      at.frames++
    },
    presentsAfter: after,
    refreshMs: period,
    pacing: false,
    drew() {},
    noteCpu() {},
    observe() {},
  }
}

/** A fixed schedule's `spacing` and `after` (`scheduled`). */
type Schedule = { spacing: number; after: number }

/** A schedule that holds: its spacing, the refreshes its images are shown after their frames
 *  began, its images a second. */
export type Holding = { spacing: number; delay: number; rate: number }

/** The delay a fixed schedule holds `load` at — its GPU time and the rule's margin, every frame —
 *  on `shown` (`hz`): even (rule (b)) at its own spacing, no submit held past a refresh (rule (d));
 *  NaN where it does not hold. */
async function delayAt(stage: Stage, shown: Display, hz: number, schedule: Schedule, load: Load) {
  const margined: Load = { gpu: (i, t) => load.gpu(i, t) + MARGIN_MS, lead: load.lead },
    pacer = scheduled(schedule.spacing, schedule.after, 1000 / hz)
  const { shots, vsyncs } = await play(stage, shown, margined, pacer)
  const j = judge(shots, vsyncs, ORACLE_FROM, ORACLE_TO),
    patterned = Math.abs(j.spacing - schedule.spacing) * (j.images - 1) <= 1.5
  return even(j) && j.maxHeld <= 1 + 1e-9 && patterned ? [...j.delays.keys()][0] : NaN
}

/** Rule (a)'s schedules that hold `load` — a steady GPU time of `cost` ms behind a CPU lead whose
 *  mean is `lead` ms — at `hz`, on the loop's own slot: for each of three slots from the least the
 *  cost and the lead's mean allow, the least spacing that holds, sought up from the cost's own
 *  spacing by quarter refreshes and narrowed by halvings, with the delay it holds at. */
export async function holdingSchedules(
  stage: Stage,
  hz: number,
  [cost, lead]: readonly [number, number],
  load: Load,
) {
  const period = 1000 / hz,
    shown = display(hz, ORACLE_S),
    least = Math.max(1, (cost + MARGIN_MS) / period),
    first = Math.max(0, Math.ceil((lead + cost + MARGIN_MS) / period) - 1),
    found: Holding[] = []
  for (let after = first; after <= first + 2; after++) {
    const delayOf = (spacing: number) => delayAt(stage, shown, hz, { spacing, after }, load)
    let high = least,
      delay = await delayOf(high)
    while (Number.isNaN(delay) && high <= least + REACH) delay = await delayOf((high += STEP_UP))
    if (Number.isNaN(delay)) continue
    let low = Math.max(least, high - STEP_UP)
    for (let n = 0; high > least && n < HALVINGS; n++) {
      const mid = (low + high) / 2,
        at = await delayOf(mid)
      if (Number.isNaN(at)) low = mid
      else [high, delay] = [mid, at]
    }
    found.push({ spacing: high, delay, rate: hz / high })
  }
  return found
}
