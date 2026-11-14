import { clamp, lerp } from '../../../../math/src/scalar/reals.ts'
import { DYNAMIC_RESOLUTION_RULES } from '../../../../sdk-core/src/contracts/dynamicResolutionOptions.ts'
import type { SettingValues } from '../../../../sdk-core/src/contracts/settingRules.ts'

/** The budgets the heuristic fits, by their place in its history: the render scale, the cut's
 *  edge scale (`cutEdgeScaleBudgetMs`, `../../../../sdk-core/src/contracts/cutOptions.ts`), and the
 *  shadow raster's (`shadowDynamicResolutionTimeBudgetMs`,
 *  `../../../../sdk-core/src/contracts/shadowMapOptions.ts`). */
const RENDER_SCALE = 0
const EDGE_SCALE = 1
const VSM_SCALE = 2
const BUDGETS = 3

/** A GPU time that is negative is no timing yet: its frame is skipped for that budget. A time of
 *  0 is one, and asks for the most a fraction may be. */
export const NO_TIMING = -1

/** The record of the linear budgets, the cut's edge scale and the shadow raster's, which no setting of
 *  the heuristic reaches: their GPU time scales with the fraction itself, not its square; 5 % of the
 *  budget is left free; a change under 1 % is none; a rise goes 0.9 of the way; the panic of the edge
 *  scale waits for the change period. */
const LINEAR_HEADROOM = 0.05,
  LINEAR_THRESHOLD = 0.01,
  LINEAR_AMORTIZATION = 0.9

/** The least and the most any budget's fraction may be, whatever its own bounds: the temporal upscaler's
 *  range the reference clamps each fraction to (`ISceneViewFamilyScreenPercentage`, 0.01 and 4). */
const MIN_FRACTION = 0.01,
  MAX_FRACTION = 4

/** What one budget is fitted by, written in place at each refresh (`modelOf`): whether its time
 *  scales with the area (the render scale's does), its budget, headroom, change threshold and rise
 *  share, its fraction now, its bounds and the most it may be. One record a budget, none shared. */
const createModel = () => ({
  quadratic: false,
  budgetMs: 0,
  headroom: 0,
  threshold: 0,
  amortization: 0,
  current: 1,
  min: 0,
  max: 1,
  top: 1,
})
type Model = ReturnType<typeof createModel>

/** The settings the heuristic reads of the render scale's budget, resolved
 *  (`../../../../sdk-core/src/contracts/dynamicResolutionOptions.ts`). */
type DynamicResolutionValues = SettingValues<typeof DYNAMIC_RESOLUTION_RULES>

/** The frames in a row over the budget past which the older ones no longer count: no lower than 2. */
const MIN_OVER_BUDGET = 2

/**
 * The dynamic resolution heuristic: one history and one change period for a list of budgets, each
 * fitted to its own GPU time. The render scale is the first, its settings the host's
 * (`DynamicResolutionValues`); the cut's edge scale the second and the shadow raster's the third
 * (`LINEAR_HEADROOM`, `LINEAR_THRESHOLD`, `LINEAR_AMORTIZATION`).
 *
 * Each GPU time arrives with the fraction its image was drawn at, for the render scale — a time
 * read back a few images late, paired with the fraction in force when it is read, is a time of
 * another scale, and with two images of lag the scale no longer settles (`scaleFit.test.ts`) —,
 * and the fraction in force for the edge scale (`recordFrame`): a ring of `dynamicResolutionHistorySize`
 * frames, each with the CPU time of the engine's last image. After each one (`refreshFraction`,
 * called per GPU frame time read back) the heuristic browses them from the newest, each
 * suggesting `fraction · ratio`, the ratio `target / gpuMs` — its square root for the render
 * scale, whose time scales with the square of its fraction —, the target the budget less its
 * headroom, weighed by `dynamicResolutionFrameWeightExponent` per frame back, and stops after
 * `dynamicResolutionMaxOverBudgetFrames` (at least 2) frames in a row over the budget. When the
 * newest frames were all over budget, the history is forgotten (the over-budget panic); else a
 * change under the budget's threshold is none and a rise goes the amortization's share of the way.
 * Each fraction is clamped to its bounds, the render scale's to its throttling maximum too. The
 * fractions change together, at most every `dynamicResolutionChangePeriod` refreshes, a panic of
 * the render scale excepted — it forgets its history and moves them at once. Both directions,
 * whatever the image shows: nothing waits for the image to stand still.
 *
 * State in fields, the rings in typed arrays: a frame makes no object.
 */
export function createDynamicResolution(
  capacity = DYNAMIC_RESOLUTION_RULES.dynamicResolutionHistorySize.default,
) {
  return {
    /** The frames a budget's ring holds: `dynamicResolutionHistorySize`. */
    capacity,
    /** Each budget's GPU times and the fractions they were drawn at, `capacity` entries a budget,
     *  a budget's from `budget * capacity`; the CPU time of each entry's frame. */
    gpuMs: new Float64Array(BUDGETS * capacity),
    fractions: new Float64Array(BUDGETS * capacity),
    cpuMs: new Float64Array(capacity),
    /** The newest entry, −1 before any. */
    newest: -1,
    /** The entries held, and each budget's own: one that panicked forgets its own alone. */
    size: 0,
    sizes: new Int32Array(BUDGETS),
    framesSinceChange: 0,
    /** GPU times still ignored after a reset: the next one may describe an image of before it. */
    ignore: 1,
    /** The render scale's budget, ms: written by the controller, read in place. */
    budgetMs: Number.NaN,
    /** The fractions a refresh gives each budget, applied together; each budget's record
     *  (`modelOf`); whether it found the render scale all over its budget; the weights of the
     *  browse in hand (sum, total, frames over, frames counted). */
    next: new Float64Array(BUDGETS),
    models: Array.from({ length: BUDGETS }, createModel),
    panicked: false,
    weighed: new Float64Array(4),
  }
}

export type DynamicResolution = ReturnType<typeof createDynamicResolution>

/** What the heuristic reads and moves: the render scale's fraction `s`, within the bounds; the edge
 *  scale's `edge`, within `edgeMin` and 1, fitted while `edgeBudgetMs` is above 0; the shadow raster's
 *  `vsm`, within 0 and 1, fitted while `vsmBudgetMs` is above 0; the settings, and the CPU time of the
 *  engine's last image. */
interface Fraction {
  s: number
  bounds: { min: number; max: number }
  edge: number
  edgeBudgetMs: number
  edgeMin: number
  vsm: number
  vsmBudgetMs: number
  rules: DynamicResolutionValues
  cpuMs: number
}

/** The history is forgotten: every fraction back to 1, the next GPU time ignored, since it may
 *  describe an image drawn before the reset. */
export function resetDynamicResolution(h: DynamicResolution, f: Fraction) {
  h.newest = -1
  h.size = 0
  h.sizes.fill(0)
  h.framesSinceChange = 0
  h.ignore = 1
  f.s = 1
  f.edge = 1
  f.vsm = 1
}

/** The rings hold `capacity` frames: the newest kept, in their order. */
function resizeHistory(h: DynamicResolution, capacity: number) {
  const { capacity: before } = h,
    kept = Math.min(h.size, capacity),
    gpuMs = new Float64Array(BUDGETS * capacity),
    fractions = new Float64Array(BUDGETS * capacity),
    cpuMs = new Float64Array(capacity)
  for (let i = 0; i < kept; i++) {
    const was = (h.newest - i + before) % before,
      now = kept - 1 - i
    cpuMs[now] = h.cpuMs[was]
    for (let b = 0; b < BUDGETS; b++) {
      gpuMs[b * capacity + now] = h.gpuMs[b * before + was]
      fractions[b * capacity + now] = h.fractions[b * before + was]
    }
  }
  Object.assign(h, { capacity, gpuMs, fractions, cpuMs, newest: kept - 1, size: kept })
  for (let b = 0; b < BUDGETS; b++) h.sizes[b] = Math.min(h.sizes[b], kept)
}

/** A frame's GPU busy time, `gpuMs`, drawn at `fraction`, the time of the edge scale's passes,
 *  `edgeMs`, and of the shadow raster's, `vsmMs` — `NO_TIMING` where they were not timed —, at the edge
 *  and shadow fractions now, with the CPU time of the engine's last image, into the history; the
 *  frames after a reset ignored. A budget not asked for (`edgeBudgetMs`, `vsmBudgetMs` not above 0)
 *  records 0 whatever it is handed: every budget's history exists before it is turned on. */
export function recordFrame(
  h: DynamicResolution,
  f: Fraction,
  gpuMs: number,
  fraction: number,
  edgeMs = NO_TIMING,
  vsmMs = NO_TIMING,
) {
  if (h.ignore > 0) {
    h.ignore--
    return
  }
  const capacity = f.rules.dynamicResolutionHistorySize
  if (capacity !== h.capacity) resizeHistory(h, capacity)
  const at = (h.newest = (h.newest + 1) % capacity)
  h.gpuMs[RENDER_SCALE * capacity + at] = gpuMs
  h.fractions[RENDER_SCALE * capacity + at] = fraction
  h.gpuMs[EDGE_SCALE * capacity + at] = f.edgeBudgetMs > 0 ? edgeMs : 0
  h.fractions[EDGE_SCALE * capacity + at] = f.edge
  h.gpuMs[VSM_SCALE * capacity + at] = f.vsmBudgetMs > 0 ? vsmMs : 0
  h.fractions[VSM_SCALE * capacity + at] = f.vsm
  h.cpuMs[at] = f.cpuMs
  h.size = Math.min(h.size + 1, capacity)
  for (let b = 0; b < BUDGETS; b++) h.sizes[b] = Math.min(h.sizes[b] + 1, capacity)
}

/** The most the render scale may be within `bounds`: their maximum, or the throttling's
 *  (`dynamicResolutionThrottlingMaxPercent`) where it names one, held within them. */
const scaleTop = (rules: DynamicResolutionValues, bounds: { min: number; max: number }) => {
  const throttle = rules.dynamicResolutionThrottlingMaxPercent / 100
  return throttle > 0 ? clamp(throttle, bounds.min, bounds.max) : bounds.max
}

/** Budget `b`'s record for this refresh, written in place: the render scale's from the host's
 *  settings and its bounds, the linear budgets' from theirs (`linearModel`). */
function modelOf(h: DynamicResolution, f: Fraction, b: number) {
  const m = h.models[b],
    { rules } = f
  if (b === RENDER_SCALE) {
    m.quadratic = true
    m.budgetMs = h.budgetMs
    m.headroom = rules.dynamicResolutionHeadroomPercent / 100
    m.threshold = rules.dynamicResolutionChangePercentThreshold / 100
    m.amortization = rules.dynamicResolutionIncreaseAmortization
    m.current = f.s
    m.min = f.bounds.min
    m.max = f.bounds.max
    m.top = scaleTop(rules, f.bounds)
  } else if (b === EDGE_SCALE) linearModel(m, f.edgeBudgetMs, f.edge, f.edgeMin)
  else linearModel(m, f.vsmBudgetMs, f.vsm, 0)
  return m
}

/** The record `m` of a linear budget: its time scales with its fraction, `current`, which runs from
 *  `min` to 1. */
function linearModel(m: Model, budgetMs: number, current: number, min: number) {
  m.quadratic = false
  m.budgetMs = budgetMs
  m.headroom = LINEAR_HEADROOM
  m.threshold = LINEAR_THRESHOLD
  m.amortization = LINEAR_AMORTIZATION
  m.current = current
  m.min = min
  m.max = m.top = 1
}

/** The newest `size` entries of budget `b`, browsed from the newest, weighed into `h.weighed`:
 *  the sum of their suggestions, the sum of their weights, the frames over the budget in a row
 *  and the frames counted. A frame the CPU alone made late is not over budget when the settings
 *  say so. */
function weigh(h: DynamicResolution, f: Fraction, b: number, m: Model, size: number) {
  const { rules } = f,
    target = m.budgetMs * (1 - m.headroom),
    cpuLate = h.budgetMs * (1 - rules.dynamicResolutionHeadroomPercent / 100),
    last = Math.max(rules.dynamicResolutionMaxOverBudgetFrames, MIN_OVER_BUDGET)
  let sum = 0,
    total = 0,
    weight = 1,
    over = 0,
    count = 0
  for (let back = 0; back < size; back++) {
    const slot = (h.newest - back + h.capacity) % h.capacity,
      ms = h.gpuMs[b * h.capacity + slot]
    if (ms < 0) continue
    const cpu = h.cpuMs[slot],
      cpuBound = rules.dynamicResolutionUseCpuTimeLogic && (cpu > h.budgetMs || cpu > cpuLate)
    if (!cpuBound && ms > m.budgetMs) over++
    else over = 0
    const ratio = target / ms
    sum += (m.quadratic ? Math.sqrt(ratio) : ratio) * h.fractions[b * h.capacity + slot] * weight
    total += weight
    count++
    weight *= rules.dynamicResolutionFrameWeightExponent
    if (over === last) break
  }
  h.weighed[0] = sum
  h.weighed[1] = total
  h.weighed[2] = over
  h.weighed[3] = count
}

/** Budget `b`'s fraction after the history, written to `h.next[b]`: the one it has where the history
 *  holds none or it is not asked for, within its bounds. A budget that is the render scale and whose
 *  newest times were all over its budget forgets the history (`h.panicked`). Fields only: a frame
 *  boxes no number. */
function fitBudget(h: DynamicResolution, f: Fraction, b: number, canChange: boolean) {
  const m = modelOf(h, f, b),
    { current, min, max } = m,
    size = Math.min(h.size, h.sizes[b])
  h.next[b] = current
  // The render scale is always fitted, another budget while it is asked for.
  if (size === 0 || (b !== RENDER_SCALE && !(m.budgetMs > 0))) return
  weigh(h, f, b, m, size)
  const { weighed } = h,
    sum = weighed[0],
    total = weighed[1],
    over = weighed[2],
    count = weighed[3]
  let next = current
  if (count > 0) {
    next = sum / total
    if (over === count) {
      h.sizes[b] = 0
      if (b === RENDER_SCALE) {
        h.size = 0
        h.panicked = true
      }
    } else {
      const { threshold } = m,
        enough =
          threshold === 0 ||
          (canChange &&
            (next > current * (1 + threshold) ||
              next < current * (1 - threshold) ||
              (next !== current && (next === min || next === max))))
      if (!enough) next = current
      if (next > current) next = lerp(current, next, m.amortization)
    }
  }
  // Within the budget's bounds, then within the range any budget's fraction keeps.
  h.next[b] = clamp(clamp(next, min, m.top), MIN_FRACTION, MAX_FRACTION)
}

/** The least spread of the history's scales, the standard deviation of their logarithms, over which
 *  it reads how its GPU time follows the scale (`learnExponent`): 5 %, past a frame's noise. */
const EXPONENT_SPREAD = 0.05

/** What the history is read into (`weighCosts`), the render scale's aim's own (`scaleAim.ts`
 *  `AimReading`): how its GPU time follows the scale, the power of the scale it goes as
 *  (`exponent`: 2 the area alone, 0 none of it), learnt where the history spans scales and kept
 *  where it does not; what the device runs beside each image, ms, read before (`beside`); and,
 *  written, the middle of what its newest images need at the bounds' floor and how far the high
 *  one passes it (`needMs`, `swayMs`, ms), how many were read (`count`), sorted in `needs`, whose
 *  length is the most read. */
type CostReading = {
  exponent: number
  beside: number
  needMs: number
  swayMs: number
  count: number
  needs: Float64Array
}

/**
 * The power of the scale the GPU time of the render scale's history goes as, into `into.exponent`:
 * the slope of the logarithms of its times on those of its scales, weighed as the browse weighs
 * its frames, within 0 and 2 — the area, as the fit's own square root says, or less, an image's
 * shadows, fields and geometry falling with none of it. Kept as it stood where the history's scales
 * spread under `EXPONENT_SPREAD`: one scale says nothing of another.
 */
function learnExponent(
  h: DynamicResolution,
  f: Fraction,
  size: number,
  into: { exponent: number },
) {
  const from = RENDER_SCALE * h.capacity,
    decay = f.rules.dynamicResolutionFrameWeightExponent
  let w = 0,
    sx = 0,
    sy = 0,
    sxx = 0,
    sxy = 0,
    weight = 1
  for (let back = 0; back < size; back++) {
    const slot = (h.newest - back + h.capacity) % h.capacity,
      ms = h.gpuMs[from + slot],
      at = h.fractions[from + slot]
    if (!(ms > 0) || !(at > 0)) continue
    const x = Math.log(at),
      y = Math.log(ms)
    w += weight
    sx += weight * x
    sy += weight * y
    sxx += weight * x * x
    sxy += weight * x * y
    weight *= decay
  }
  if (!(w > 0)) return
  const spread = sxx / w - (sx / w) * (sx / w)
  if (!(spread >= EXPONENT_SPREAD * EXPONENT_SPREAD)) return
  into.exponent = clamp((sxy / w - (sx / w) * (sy / w)) / spread, 0, 2)
}

/** The share of the newest needs the high one holds (`weighCosts`, `newestCosts`): fifteen images
 *  in sixteen, a lone hitch of the history's sixteen past it. */
const HIGH_SHARE = 15 / 16

/** How far the high one of the `n` first of `sorted`, ascending, passes `middle` (`HIGH_SHARE`):
 *  their sway, 0 with none. */
const swayOver = (sorted: Float64Array, n: number, middle: number) =>
  n > 0 ? sorted[Math.max(n >> 1, Math.floor(HIGH_SHARE * (n - 1)))] - middle : 0

/**
 * What the newest images of the render scale's history need at the bounds' floor, into `into`:
 * each one's interval — its GPU time brought there by its scale's ratio to it to the power the
 * history shows (`learnExponent`), over the share of the budget a frame may take before it is over
 * (`dynamicResolutionOverBudgetHeadroomPercent`), what the device runs beside it (`into.beside`)
 * on top; the script's time of its frame where longer —, the `into.needs.length` newest at most,
 * sorted, `count` of them; their middle (`needMs`, NaN with none) and how far over it the high one
 * goes (`swayMs`): the need fifteen images in sixteen hold (`HIGH_SHARE`). A middle and a high
 * one, not a weighed mean: a lone hitch moves neither, where a mean carried it for the whole ring,
 * and the frames' sway is read, where a mean read none. What the render scale's aim is judged on
 * (`scaleAim.ts`). Fields only: a frame boxes no number.
 */
export function weighCosts(h: DynamicResolution, f: Fraction, into: CostReading) {
  const size = Math.min(h.size, h.sizes[RENDER_SCALE]),
    from = RENDER_SCALE * h.capacity,
    floor = f.bounds.min,
    share = 1 - f.rules.dynamicResolutionOverBudgetHeadroomPercent / 100,
    { needs } = into
  learnExponent(h, f, size, into)
  let n = 0
  for (let back = 0; back < size && n < needs.length; back++) {
    const slot = (h.newest - back + h.capacity) % h.capacity,
      ms = h.gpuMs[from + slot],
      at = h.fractions[from + slot]
    if (ms < 0 || !(at > 0)) continue
    const gpu = (ms * Math.pow(floor / at, into.exponent)) / share + into.beside,
      need = Math.max(gpu, h.cpuMs[slot])
    let i = n++
    for (; i > 0 && needs[i - 1] > need; i--) needs[i] = needs[i - 1]
    needs[i] = need
  }
  const middle = n > 0 ? (needs[(n - 1) >> 1] + needs[n >> 1]) / 2 : Number.NaN
  into.count = n
  into.needMs = middle
  into.swayMs = swayOver(needs, n, middle)
}

/** What the newest times are read into (`newestCosts`): the power learnt as `weighCosts` learns
 *  it, the scale they are brought to (`at`), the newest times its reader takes (`fresh`: those
 *  since its last step), those times ascending, the first `count` of `costs`, whose length is the
 *  most read, and how far the high one passes the middle one (`swayMs`, `weighCosts`'s). */
type NewestCosts = {
  exponent: number
  at: number
  fresh: number
  count: number
  swayMs: number
  costs: Float64Array
}

/**
 * The newest GPU times of the render scale's history, the `into.fresh` newest and
 * `into.costs.length` at most, each brought to the scale `into.at` by its scale's ratio to it to
 * the power the `into.costs.length` newest show (`learnExponent`), into `into.costs` in ascending
 * order, `into.count` of them, and how far the high one of fifteen in sixteen passes their middle
 * (`into.swayMs`): a frame's middle one is past a lone hitch, which a weighed mean carries for the
 * whole ring. The power is read where the times are, never over the whole ring:
 * the scene's cost moves as well as the scale, and a ring that holds a scene's rise at one scale
 * and a step under it reads the rise as the scale's — 2 ms of a light scene at the fraction, 31.5
 * of the boss's frame there, then 20.8 three sixteenths down read a power of 0, every rung the same
 * cost, and the guard stepped to its floor. Its newest nine — the times since the step and the last
 * ones before it — read 2. What the default fraction's guard is judged on (`scaleGuard.ts`).
 * Fields only: a frame boxes no number.
 */
export function newestCosts(h: DynamicResolution, f: Fraction, into: NewestCosts) {
  const size = Math.min(h.size, h.sizes[RENDER_SCALE]),
    from = RENDER_SCALE * h.capacity,
    { costs } = into,
    read = Math.min(size, into.fresh)
  learnExponent(h, f, Math.min(size, costs.length), into)
  let n = 0
  for (let back = 0; back < read && n < costs.length; back++) {
    const slot = (h.newest - back + h.capacity) % h.capacity,
      ms = h.gpuMs[from + slot],
      at = h.fractions[from + slot]
    if (ms < 0 || !(at > 0)) continue
    const cost = ms * Math.pow(into.at / at, into.exponent)
    let i = n++
    for (; i > 0 && costs[i - 1] > cost; i--) costs[i] = costs[i - 1]
    costs[i] = cost
  }
  into.count = n
  into.swayMs = swayOver(costs, n, costs[n >> 1])
}

/** The fractions of the next frame written into `f.s`, `f.edge` and `f.vsm`, on the frame time budget
 *  `h.budgetMs`, `f.edgeBudgetMs` and `f.vsmBudgetMs`; whether one changed. The render scale last: its panic
 *  forgets the history (`h.size`) at the next refresh, and the other budgets browse their own
 *  entries, at least the newest, before and after it. Numbers read from fields and written to
 *  fields: a frame boxes none. */
export function refreshFraction(h: DynamicResolution, f: Fraction) {
  const canChange = h.framesSinceChange >= f.rules.dynamicResolutionChangePeriod
  h.panicked = false
  fitBudget(h, f, EDGE_SCALE, canChange)
  fitBudget(h, f, VSM_SCALE, canChange)
  fitBudget(h, f, RENDER_SCALE, canChange)
  const worth =
    h.next[EDGE_SCALE] !== f.edge || h.next[VSM_SCALE] !== f.vsm || h.next[RENDER_SCALE] !== f.s
  if ((worth && canChange) || h.panicked) {
    h.framesSinceChange = 0
    f.s = h.next[RENDER_SCALE]
    f.edge = h.next[EDGE_SCALE]
    f.vsm = h.next[VSM_SCALE]
    return worth
  }
  h.framesSinceChange++
  return false
}
