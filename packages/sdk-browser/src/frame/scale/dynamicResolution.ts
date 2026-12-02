import { clamp, lerp } from '../../../../math/src/scalar/reals.ts'
import { DYNAMIC_RESOLUTION_RULES } from '../../../../sdk-core/src/contracts/dynamicResolutionOptions.ts'
import type { SettingValues } from '../../../../sdk-core/src/contracts/settingRules.ts'

/** The budgets the heuristic fits, by their place in its history: the render scale, the cut's
 *  edge scale (`cutEdgeScaleBudgetMs`, `../../../../sdk-core/src/contracts/cutOptions.ts`), and the
 *  shadow raster's (`shadowDynamicResolutionTimeBudgetMs`,
 *  `../../../../sdk-core/src/contracts/shadowMapOptions.ts`). */
const RENDER_SCALE = 0
const EDGE_SCALE = 1
const PAGED_SHADOW_SCALE = 2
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

/** The least and the most any budget's fraction may be, whatever its own bounds. */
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

/** The least spread of the squared fractions a history must hold, against their mean, for the
 *  render scale's two costs to be told apart (`learnCost`): about a rung of the change threshold's
 *  default between two scales. Under it the frames were drawn at one scale. */
const SPREAD = 0.01
/** The GPU times the cost model's split is learnt over (`learnt`): each one read weighs this much
 *  less at the next, `1 − 1 / LEARNT_FRAMES` — a few seconds of frames, long enough for the noise of
 *  the times to average out of a small part per pixel, short enough to follow another scene. */
const LEARNT_FRAMES = 256
const LEARNT_DECAY = 1 - 1 / LEARNT_FRAMES
/** How many times its own standard error the history's part per pixel must part from the learnt
 *  one for the load to have changed (`modelled`). */
const SURE_CHANGE = 4
/** How many standard deviations of the times about the cost model a frame keeps under its budget
 *  where the fixed part leaves less than the headroom (`suggest`): one frame in forty over it, two
 *  in a row — the over-budget panic — one in sixteen hundred. */
const NOISE_MARGIN = 2
/** The share of a time under which its least squares intercept is the rounding of the sums. */
const ROUNDING = 1e-9
/** How many times its own standard error the slope of the times over the squared fractions must
 *  be for the two costs it tells apart to be learnt (`learnCost`): under it, the noise of the
 *  times, not the scale, made the slope. */
const SURE_SLOPE = 4

/**
 * THE RENDER SCALE'S COST MODEL, ms: a frame drawn at fraction `s` takes `fixedMs + pixelMs · s²`
 * of GPU time — a part no scale shortens (the passes of a fixed size, the cut, the shadows) and a
 * part that scales with the pixels drawn. `fixedMs` is learnt where the history holds frames drawn
 * at scales apart (`learnCost`), and kept while it does not; `pixelMs` follows the history's newest
 * times with it, −1 before any — none known. The fit (`fitBudget`) and the automatic scale's aim
 * (`scaleAim.ts`) read it, with `targetShare`, the share of a cadence's interval the fit aims at
 * (less the over-budget and the fit's headroom), and `budgetShare`, the share a frame must pass to
 * be over it (less the over-budget headroom): written by the controller at each GPU time.
 */
export const createCostModel = () => ({ fixedMs: 0, pixelMs: -1, targetShare: 0.9, budgetShare: 1 })
export type CostModel = ReturnType<typeof createCostModel>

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
 * suggesting the fraction whose time meets the target, the budget less its headroom —
 * `fraction · target / gpuMs` for a linear budget, the render scale's on its cost model
 * (`CostModel`: a part no scale shortens and one per pixel, `weigh`) —, weighed by
 * `dynamicResolutionFrameWeightExponent` per frame back, and stops after
 * `dynamicResolutionMaxOverBudgetFrames` (at least 2) frames in a row over the budget. When the
 * newest frames were all over budget, the history is forgotten (the over-budget panic); else a
 * change under the budget's threshold is none and a rise goes the amortization's share of the way.
 * Each fraction is clamped to its bounds, the render scale's to its throttling maximum too. The
 * fractions change together, at most every `dynamicResolutionChangePeriod` refreshes, a panic of
 * the render scale excepted — it forgets its history and moves them at once. Both directions,
 * whatever the image shows: nothing waits for the image to stand still.
 *
 * Its cost, a GPU time read back: `O(H)`, `H` the history's size (`dynamicResolutionHistorySize`,
 * 16) — a budget's browse, two passes over at most `H` frames for the render scale (`weigh`, then
 * `suggest` or `modelled`) — plus a constant for its cost model (nine multiply-adds into its sums,
 * `learnFrame`, and a least squares line read off them, `learnCost`); nothing grows with the world.
 * State in fields, the rings and sums in typed arrays: a frame makes no object.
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
     *  (`modelOf`); whether it found the render scale all over its budget; what the browse in
     *  hand found (the fraction suggested, frames over, frames counted) and its sums (`weigh`). */
    next: new Float64Array(BUDGETS),
    models: Array.from({ length: BUDGETS }, createModel),
    panicked: false,
    weighed: new Float64Array(3),
    sums: new Float64Array(3),
    /** The render scale's cost model (`CostModel`), learnt in place, and the sums its split is learnt
     *  from (`learnFrame`). */
    cost: createCostModel(),
    learnt: new Float64Array(LEARNT_SUMS),
    /** The variance of a GPU time by its noise alone, ms² (`learnCost`). */
    noise: 0,
  }
}

export type DynamicResolution = ReturnType<typeof createDynamicResolution>

/** What the heuristic reads and moves: the render scale's fraction `s`, within the bounds and no
 *  lower than `floor` (an automatic scale's step, `scaleAim.ts`; 0 for none); the edge
 *  scale's `edge`, within `edgeMin` and 1, fitted while `edgeBudgetMs` is above 0; the shadow raster's
 *  `pagedShadow`, within 0 and 1, fitted while `pagedShadowBudgetMs` is above 0; the settings, and the CPU time of the
 *  engine's last image. */
interface Fraction {
  s: number
  bounds: { min: number; max: number }
  floor: number
  edge: number
  edgeBudgetMs: number
  edgeMin: number
  pagedShadow: number
  pagedShadowBudgetMs: number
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
  h.cost.fixedMs = 0
  h.cost.pixelMs = -1
  h.learnt.fill(0)
  f.s = 1
  f.edge = 1
  f.pagedShadow = 1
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
 *  `edgeMs`, and of the shadow raster's, `pagedShadowMs` — `NO_TIMING` where they were not timed —, at the edge
 *  and shadow fractions now, with the CPU time of the engine's last image, into the history; the
 *  frames after a reset ignored. A budget not asked for (`edgeBudgetMs`, `pagedShadowBudgetMs` not above 0)
 *  records 0 whatever it is handed: every budget's history exists before it is turned on. */
export function recordFrame(
  h: DynamicResolution,
  f: Fraction,
  gpuMs: number,
  fraction: number,
  edgeMs = NO_TIMING,
  pagedShadowMs = NO_TIMING,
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
  if (gpuMs >= 0 && fraction > 0) learnFrame(h, at)
  h.gpuMs[EDGE_SCALE * capacity + at] = f.edgeBudgetMs > 0 ? edgeMs : 0
  h.fractions[EDGE_SCALE * capacity + at] = f.edge
  h.gpuMs[PAGED_SHADOW_SCALE * capacity + at] = f.pagedShadowBudgetMs > 0 ? pagedShadowMs : 0
  h.fractions[PAGED_SHADOW_SCALE * capacity + at] = f.pagedShadow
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
    m.min = Math.max(f.bounds.min, f.floor)
    m.max = f.bounds.max
    m.top = scaleTop(rules, f.bounds)
  } else if (b === EDGE_SCALE) linearModel(m, f.edgeBudgetMs, f.edge, f.edgeMin)
  else linearModel(m, f.pagedShadowBudgetMs, f.pagedShadow, 0)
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

/** The sums the render scale's cost model is learnt from, by their place: the weights and the
 *  squared weights, then each weighed — the squared fraction `x`, the time `y`, `x²`, `x · y` and
 *  `y²` —, and the squares of the differences of two times in a row at one scale with their count
 *  (`learnt`); and of the browse in hand, `y / x` and `1 / x` (`sums`). */
const W = 0,
  WW = 1,
  X = 2,
  Y = 3,
  XX = 4,
  XY = 5,
  YY = 6,
  DD = 7,
  DN = 8,
  LEARNT_SUMS = 9,
  YX = 1,
  IX = 2

/** The render scale's GPU time and fraction at entry `at` into the cost model's sums (`learnt`),
 *  the older ones weighing `LEARNT_DECAY` less: nine multiply-adds a GPU time read. */
function learnFrame(h: DynamicResolution, at: number) {
  const { learnt } = h,
    y = h.gpuMs[RENDER_SCALE * h.capacity + at],
    fraction = h.fractions[RENDER_SCALE * h.capacity + at],
    x = fraction * fraction,
    last = (at - 1 + h.capacity) % h.capacity
  for (let i = 0; i < LEARNT_SUMS; i++) learnt[i] *= LEARNT_DECAY
  // Two times in a row at one scale differ by their noise alone, whatever the load's level.
  if (h.size > 0 && h.fractions[RENDER_SCALE * h.capacity + last] === fraction) {
    const ms = h.gpuMs[RENDER_SCALE * h.capacity + last]
    if (ms >= 0) {
      learnt[DD] += (y - ms) * (y - ms)
      learnt[DN] += 1
    }
  }
  learnt[W] += 1
  learnt[WW] += 1
  learnt[X] += x
  learnt[Y] += y
  learnt[XX] += x * x
  learnt[XY] += x * y
  learnt[YY] += y * y
}

/** The newest `size` entries of budget `b`, browsed from the newest, weighed into `h.weighed`: the
 *  fraction they suggest, the frames over the budget in a row and the frames counted. A frame the
 *  CPU alone made late is not over budget when the settings say so. The render scale's frames teach
 *  its cost model first (`learnCost`); then each frame suggests the fraction whose time meets the
 *  target on it, weighed — a linear budget's `fraction · target / gpuMs`, the render scale's
 *  `fraction · √((target − fixed) / (gpuMs − fixed))`, the most there is from a frame no longer
 *  than the fixed part, and none lower than its own where the fixed part alone is at or over the
 *  target: no scale meets it, fewer pixels buy no time (the aim slows the cadence, `scaleAim.ts`).
 *  With no fixed part, the proportional `fraction · √(target / gpuMs)`. Two passes over the same
 *  frames, no more than the history holds. */
function weigh(h: DynamicResolution, f: Fraction, b: number, m: Model, size: number) {
  const { rules } = f,
    { sums } = h,
    target = m.budgetMs * (1 - m.headroom),
    cpuLate = h.budgetMs * (1 - rules.dynamicResolutionHeadroomPercent / 100),
    last = Math.max(rules.dynamicResolutionMaxOverBudgetFrames, MIN_OVER_BUDGET),
    decay = rules.dynamicResolutionFrameWeightExponent,
    base = b * h.capacity
  let weight = 1,
    over = 0,
    count = 0,
    reach = 0
  sums.fill(0)
  while (reach < size) {
    const slot = (h.newest - reach++ + h.capacity) % h.capacity,
      ms = h.gpuMs[base + slot]
    if (ms < 0) continue
    const cpu = h.cpuMs[slot],
      cpuBound = rules.dynamicResolutionUseCpuTimeLogic && (cpu > h.budgetMs || cpu > cpuLate)
    if (!cpuBound && ms > m.budgetMs) over++
    else over = 0
    if (m.quadratic) {
      const x = h.fractions[base + slot] ** 2
      sums[YX] += (weight * ms) / x
      sums[IX] += weight / x
    }
    sums[W] += weight
    count++
    weight *= decay
    if (over === last) break
  }
  h.weighed[0] = m.current
  h.weighed[1] = over
  h.weighed[2] = count
  if (!count) return
  if (m.quadratic) learnCost(h)
  suggest(h, f, m, b, reach)
}

/** The fraction the newest `reach` entries of budget `b` suggest on its record `m` (`weigh`), into
 *  `h.weighed[0]`: left as it is where the fixed part alone is at or over the target. The target is
 *  the budget less its headroom; a fixed part that nears it, or passes it, eats that headroom: the
 *  frames are shown at the budget's cadence at any scale, which then keeps for its pixels the time
 *  the headroom frees beyond the times' noise about the model (`NOISE_MARGIN` standard deviations),
 *  up to the budget less that noise, rather than sinking lower for nothing. With
 *  no fixed part each frame suggests its own fraction (`weigh`); with one, the model's (`modelled`). */
function suggest(h: DynamicResolution, f: Fraction, m: Model, b: number, reach: number) {
  const fixed = m.quadratic ? h.cost.fixedMs : 0,
    decay = f.rules.dynamicResolutionFrameWeightExponent,
    base = b * h.capacity,
    // The time the budget keeps free of the times' noise about the model, and the headroom's target.
    kept = m.budgetMs - NOISE_MARGIN * Math.sqrt(h.noise),
    headed = m.budgetMs * (1 - m.headroom),
    // Where the fixed part nears it, the headroom's target leaves the pixels no more time than the
    // headroom itself frees beyond the noise, up to the time kept.
    target = Math.max(headed, Math.min(fixed + kept - headed, kept))
  if (target <= fixed) return
  if (fixed > 0) return modelled(h, f, reach, target)
  let sum = 0,
    total = 0,
    weight = 1
  for (let back = 0; back < reach; back++) {
    const slot = (h.newest - back + h.capacity) % h.capacity,
      ms = h.gpuMs[base + slot]
    if (ms < 0) continue
    // A time of 0 leaves no time per pixel: it asks for the most there is.
    if (!(ms > 0)) {
      h.weighed[0] = Infinity
      return
    }
    const ratio = target / ms
    sum += (m.quadratic ? Math.sqrt(ratio) : ratio) * h.fractions[base + slot] * weight
    total += weight
    weight *= decay
  }
  h.weighed[0] = sum / total
}

/**
 * The render scale's fraction on its cost model, `√((target − fixed) / pixel)`, into
 * `h.weighed[0]`, `pixel` its part per pixel at full scale (`h.cost.pixelMs`): the newest `reach`
 * times' weighed mean of `(gpuMs − fixed) / fraction²` where it parts from the learnt sums' own
 * (`learnt`) by more than `SURE_CHANGE` times its standard error — the load changed, followed at
 * once —, else the learnt sums': with a fixed part, a scale moves its time little, and the history's
 * few times would carry their noise into the scale many times over. The most there is where no
 * time is left per pixel.
 */
function modelled(h: DynamicResolution, f: Fraction, reach: number, target: number) {
  const { cost, learnt } = h,
    fixed = cost.fixedMs,
    decay = f.rules.dynamicResolutionFrameWeightExponent
  let sum = 0,
    total = 0,
    spread = 0,
    weight = 1
  for (let back = 0; back < reach; back++) {
    const slot = (h.newest - back + h.capacity) % h.capacity,
      ms = h.gpuMs[RENDER_SCALE * h.capacity + slot]
    if (ms < 0) continue
    const x = h.fractions[RENDER_SCALE * h.capacity + slot] ** 2
    sum += (weight * (ms - fixed)) / x
    spread += (weight / x) ** 2
    total += weight
    weight *= decay
  }
  const newest = sum / total,
    held = (learnt[Y] - fixed * learnt[W]) / learnt[X],
    // The variance of the newest mean by the noise of the times about the model.
    noise = (h.noise * spread) / (total * total),
    pixel = (newest - held) ** 2 > SURE_CHANGE * SURE_CHANGE * noise ? newest : held
  cost.pixelMs = Math.max(0, pixel)
  h.weighed[0] = pixel > 0 ? Math.sqrt((target - fixed) / pixel) : Infinity
}

/**
 * The render scale's cost model (`h.cost`) learnt from the sums of its browse (`weigh`): the least
 * squares line of the times `y` over the squared fractions `x`, weighed as the fit weighs them.
 * - The frames drawn at scales apart (their `x` spread `SPREAD` of their mean at least), the slope
 *   positive and `SURE_SLOPE` times its standard error at least: its intercept is the fixed part, 0
 *   where it comes out negative.
 * - Else nothing is learnt — the frames drawn at one scale cannot tell the two parts apart; a slope
 *   the noise of the times could make, or one a load that changed between the scales made, is no
 *   evidence —: the fixed part learnt last is kept, 0 — the proportional model — before any.
 * Then the part per pixel at full scale, the weighed mean of each frame's `(y − fixed) / x`, 0 at
 * least: the newest times, the fixed part held, so a load that changes at one scale is followed at
 * once. Fields written, none returned: a call boxes no number.
 */
function learnCost(h: DynamicResolution) {
  const { learnt, sums, cost } = h,
    total = learnt[W],
    x = learnt[X] / total,
    y = learnt[Y] / total,
    spread = learnt[XX] / total - x * x,
    along = learnt[XY] / total - x * y,
    slope = spread > 0 ? along / spread : 0
  // The times' spread about the line — which a load that changed between the scales widens, so
  // that no change of the load passes for one of the scale —, and the frames the weights are worth.
  const residual = Math.max(0, learnt[YY] / total - y * y - slope * along),
    frames = (total * total) / learnt[WW]
  // The noise of a time alone: half the mean square of two in a row at one scale (the spread about
  // the line before any), which a change of the load's level does not widen.
  h.noise = learnt[DN] > 0 ? learnt[DD] / (2 * learnt[DN]) : residual
  if (
    spread > SPREAD * SPREAD * x * x &&
    slope > 0 &&
    slope * slope * spread * frames > SURE_SLOPE * SURE_SLOPE * residual
  )
    // An intercept under the rounding of the times is none.
    cost.fixedMs = y - slope * x > ROUNDING * y ? y - slope * x : 0
  cost.pixelMs = Math.max(0, (sums[YX] - cost.fixedMs * sums[IX]) / sums[W])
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
    over = weighed[1],
    count = weighed[2]
  let next = current
  if (count > 0) {
    next = weighed[0]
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

/** The fractions of the next frame written into `f.s`, `f.edge` and `f.pagedShadow`, on the frame time budget
 *  `h.budgetMs`, `f.edgeBudgetMs` and `f.pagedShadowBudgetMs`; whether one changed. The render scale last: its panic
 *  forgets the history (`h.size`) at the next refresh, and the other budgets browse their own
 *  entries, at least the newest, before and after it. Numbers read from fields and written to
 *  fields: a frame boxes none. */
export function refreshFraction(h: DynamicResolution, f: Fraction) {
  const canChange = h.framesSinceChange >= f.rules.dynamicResolutionChangePeriod
  h.panicked = false
  fitBudget(h, f, EDGE_SCALE, canChange)
  fitBudget(h, f, PAGED_SHADOW_SCALE, canChange)
  fitBudget(h, f, RENDER_SCALE, canChange)
  const worth =
    h.next[EDGE_SCALE] !== f.edge ||
    h.next[PAGED_SHADOW_SCALE] !== f.pagedShadow ||
    h.next[RENDER_SCALE] !== f.s
  if ((worth && canChange) || h.panicked) {
    h.framesSinceChange = 0
    f.s = h.next[RENDER_SCALE]
    f.edge = h.next[EDGE_SCALE]
    f.pagedShadow = h.next[PAGED_SHADOW_SCALE]
    return worth
  }
  h.framesSinceChange++
  return false
}
