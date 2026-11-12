// The pacers the pace grid plays beside the engine's (`paceGridRows.fixture.ts`), through the same
// loop, slot, queue and display (`paceGrid.fixture.ts`): the loop with no pace (rule (a): the
// unpaced loop's images, rule (g): its delay) and fixed schedules, of which rule (a)'s even ones
// that hold a cost, the least spacing at each delay (`holdingSchedules`). Each is the engine's own
// scale control with its pace's three answers to the loop replaced (`answer`): every other member
// the loop calls stays the engine's, and a change of those three is a type error here.
import { play, type Load, type Stage } from './paceGrid.fixture.ts'
import { display, type Display } from './paceGridQueue.fixture.ts'
import { even, judge, MARGIN_MS } from './paceGridRule.fixture.ts'
import { createScaleControl, type ScaleControl } from './scale/scaleControl.ts'

/** The pace's answers to the loop: whether a tick is left out (`skips`, counted where it is not),
 *  the refreshes an image waits for its slot, the refresh measured. */
type Answers = Pick<ScaleControl, 'skips' | 'presentsAfter' | 'refreshMs'>

/** `control`, the engine's scale control, answering the loop with `answers` in place of its pace. */
export function answer(control: ScaleControl, answers: Answers) {
  Object.defineProperties(control, {
    skips: { configurable: true, value: answers.skips },
    presentsAfter: { configurable: true, value: answers.presentsAfter },
    refreshMs: { configurable: true, value: answers.refreshMs },
  })
  return control
}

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
export const unpaced = () =>
  answer(createScaleControl(undefined), { skips: () => false, presentsAfter: 0, refreshMs: null })

/** A fixed schedule on a display of `period` ms, answered by `control`: frame `j` begun at the
 *  first tick from refresh `round(j · spacing)` after the first frame's — a tick not left out draws
 *  it —, each image composed for its slot `after` refreshes on (none: with its own submit). */
export function scheduled(
  spacing: number,
  after: number,
  period: number,
  control = createScaleControl(undefined),
) {
  const at = { first: NaN, frames: 0 }
  const skips = (now: number) => {
    if (Number.isNaN(at.first)) at.first = now
    const left = Math.round((now - at.first) / period) < Math.round(at.frames * spacing)
    if (!left) at.frames++
    return left
  }
  return answer(control, { skips, presentsAfter: after, refreshMs: period })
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
