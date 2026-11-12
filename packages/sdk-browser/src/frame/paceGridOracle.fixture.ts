// The pacers the pace grid plays beside the engine's (`paceGridRows.fixture.ts`), through the same
// loop, slot, queue and display (`paceGrid.fixture.ts`): the loop with no pace (rule (a): the
// unpaced loop's images, rule (g): its delay) and fixed schedules, of which rule (a)'s fastest
// even one that holds a cost (`fastestHolding`).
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

/** Whether a fixed schedule holds a cost of `cost` ms and the rule's margin, every frame, behind a
 *  lead of `lead` ms on `shown` (`hz`): even (rule (b)) at its own spacing, no submit held past a
 *  refresh (rule (d)). */
async function holdsAt(
  stage: Stage,
  shown: Display,
  hz: number,
  { spacing, after }: Schedule,
  [cost, lead]: readonly [number, number],
) {
  const load: Load = { gpu: () => cost + MARGIN_MS, lead: () => lead }
  const { shots, vsyncs } = await play(stage, shown, load, scheduled(spacing, after, 1000 / hz))
  const j = judge(shots, vsyncs, ORACLE_FROM, ORACLE_TO)
  return even(j) && j.maxHeld <= 1 + 1e-9 && Math.abs(j.spacing - spacing) * (j.images - 1) <= 1.5
}

/** Rule (a)'s fastest even schedule that holds a steady cost of `cost` ms behind a lead of `lead`
 *  ms at `hz`, on the loop's own slot: for each of three delays from the least the cost and the lead
 *  allow, the least spacing that holds, sought up from the cost's own spacing by quarter refreshes
 *  and narrowed by halvings; its images a second. */
export async function fastestHolding(stage: Stage, hz: number, cost: number, lead: number) {
  const period = 1000 / hz,
    shown = display(hz, ORACLE_S),
    least = Math.max(1, (cost + MARGIN_MS) / period),
    first = Math.max(0, Math.ceil((lead + cost + MARGIN_MS) / period) - 1),
    load = [cost, lead] as const
  let best: Schedule = { spacing: Infinity, after: NaN }
  for (let after = first; after <= first + 2; after++) {
    const holds = (spacing: number) => holdsAt(stage, shown, hz, { spacing, after }, load)
    let high = least
    while (high <= least + REACH && !(await holds(high))) high += STEP_UP
    if (high > least + REACH) continue
    let low = Math.max(least, high - STEP_UP)
    for (let n = 0; high > least && n < HALVINGS; n++) {
      const mid = (low + high) / 2
      if (await holds(mid)) high = mid
      else low = mid
    }
    if (high < best.spacing) best = { spacing: high, after }
  }
  return { ...best, rate: hz / best.spacing }
}
