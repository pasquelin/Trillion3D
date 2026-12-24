import { clamp, clampLowWins, lerp } from '../../../../math/src/scalar/reals.ts'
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
 *  one for the load to have changed, or the history's mean time fall under the fixed part for it to
 *  contradict the split (`learnCost`). */
const SURE_CHANGE = 5
/** How many standard deviations of the times about the cost model a frame keeps under its budget
 *  where the fixed part leaves less than the headroom (`suggest`): one frame in forty over it, two
 *  in a row — the over-budget panic — one in sixteen hundred. */
export const NOISE_MARGIN = 2
/** The finest a GPU time is read, ms: a microsecond, the timer's — its noise is never less. */
const TIMER_MS = 1e-3
/** The share of a time under which its least squares intercept is the rounding of the sums. */
const ROUNDING = 1e-9
/** The frames the sums must be worth before they tell the split (`learnCost`): a quarter of their
 *  memory — fewer, and their spread about the line, the slope's error, is itself a guess; times on
 *  the line to the timer's grain need none. */
const SPLIT_FRAMES = LEARNT_FRAMES / 4
/** The start-up learning's hold (`learning`): at most `HOLD_MS` from the first GPU time, its first
 *  level held `LEVEL_FRAMES` GPU times or `LEVEL_MS`, whichever comes first. A move too close to
 *  tell in that time ends undecided, and the fit's next moves widen it: the learning move then ends
 *  within 7 s (`scaleSteadySeen.test.ts` `LEARNING_MS`: 6.45 s at the most for the seen load held
 *  at 60 a second with 3 % noise, two levels close to each other told through the noise). */
const HOLD_MS = 4_000
const LEVEL_FRAMES = SPLIT_FRAMES / 2,
  LEVEL_MS = 1_000
/** The start-up learning's phases (`learnPhase`). */
const FIRST_LEVEL = 0,
  SECOND_LEVEL = 1,
  LEARNT = 2
/** How many times its own standard error the slope of the times over the squared fractions must
 *  be for the two costs it tells apart to be learnt (`learnCost`): under it, the noise of the
 *  times, not the scale, made the slope. */
export const SURE_SLOPE = 4

/**
 * THE RENDER SCALE'S COST MODEL, ms: a frame drawn at fraction `s` takes `fixedMs + pixelMs · s²`
 * of GPU time — a part no scale shortens (the passes of a fixed size, the cut, the shadows) and a
 * part that scales with the pixels drawn. `fixedMs` is learnt where the history holds frames drawn
 * at scales apart (`learnCost`), and kept while it does not; `pixelMs` follows the history's newest
 * times with it, −1 before any — none known. The fit (`fitBudget`) and the automatic scale's aim
 * (`scaleAim.ts`) read it, with `targetShare`, the share of a cadence's interval the fit aims at
 * (less the over-budget and the fit's headroom), and `budgetShare`, the share a frame must pass to
 * be over it (less the over-budget headroom): written by the controller at each GPU time.
 * `fixedMostMs` the most the fixed part may be whatever its error: a step's split is never more than
 * the lower of the two mean times it was learnt from (`scaleAim.ts` `learnStep`); none bounds a line's.
 */
export const createCostModel = () => ({
  fixedMs: 0,
  pixelMs: -1,
  targetShare: 0.9,
  budgetShare: 1,
  noiseMs: 0,
  fixedErrorMs: 0,
  fixedMostMs: Infinity,
  changes: 0,
  split: false,
})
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
 * 16) — a budget's browse, at most two passes over at most `H` frames (`weigh`, then `suggest`
 * where no fixed part is known; `learnCost` reads the browse's sums) — plus a constant for its cost
 * model (a dozen multiply-adds into its sums, `learnFrame`; a least squares line, its intercept's
 * error and two tests of the times against it read off them, `learnCost`; the start-up hold's
 * counters, `learning`) and for the aim (`scaleAim.ts`: a few products of the model's fields a
 * GPU time, a step's two means at its judgement); nothing grows with the world.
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
    /** The render scale's budget and the display's refresh, ms: written by the controller, read in
     *  place. */
    budgetMs: Number.NaN,
    refreshMs: Number.NaN,
    /** The fractions a refresh gives each budget, applied together; each budget's record
     *  (`modelOf`); whether it found the render scale all over its budget; what the browse in
     *  hand found (the fraction suggested, frames over, frames counted) and its sums (`weigh`). */
    next: new Float64Array(BUDGETS),
    models: Array.from({ length: BUDGETS }, createModel),
    panicked: false,
    weighed: new Float64Array(3),
    sums: new Float64Array(BROWSE_SUMS),
    /** The render scale's cost model (`CostModel`), learnt in place, the sums its split is learnt
     *  from (`learnFrame`), and the line they give (`fitLine`). */
    cost: createCostModel(),
    learnt: new Float64Array(LEARNT_SUMS),
    line: new Float64Array(LINE_SIZE),
    /** The variance of a GPU time by its noise alone, ms² (`learnCost`). */
    noise: 0,
    /** When the controller read the last GPU time, ms, NaN for none (no clock: no start-up hold);
     *  the start-up learning (`learning`): its phase, when it began, the scale it began at, the
     *  GPU times read at that scale, and the cost model's changes then. */
    now: Number.NaN,
    learnPhase: FIRST_LEVEL,
    learnFrom: Number.NaN,
    learnScale: 0,
    learnFrames: 0,
    learnChanges: 0,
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
  forgetLoad(h)
  h.cost.noiseMs = h.noise = 0
  h.cost.pixelMs = -1
  h.learnt.fill(0)
  h.learnPhase = FIRST_LEVEL
  h.learnFrom = Number.NaN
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
  if (gpuMs >= 0 && fraction > 0) learnFrame(h, at, gpuMs, fraction)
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
export const scaleTop = (
  rules: Pick<DynamicResolutionValues, 'dynamicResolutionThrottlingMaxPercent'>,
  bounds: { min: number; max: number },
) => {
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

/** The sums the render scale's cost model is learnt from, by their place: the weights, then each
 *  weighed — the squared fraction `x`, the time `y`, `x²`, `x · y` and
 *  `y²` —, the squared weights, alone and each weighed `x` and `x²` (the line's errors), and the
 *  squares of the differences of two times in a row at one scale with their count (`learnt`). */
const W = 0,
  X = 1,
  Y = 2,
  XX = 3,
  XY = 4,
  YY = 5,
  WW = 6,
  WWX = 7,
  WWXX = 8,
  /** The sums a change of the load forgets: those before; the noise's after are kept. */
  LOAD_SUMS = 9,
  DD = 9,
  DN = 10,
  LEARNT_SUMS = 11
/** The sums of the browse in hand (`sums`, `weigh`), by their place: the weights, then each weighed
 *  `y / x` and `1 / x`, the squares of the weights over `x`, each weighed `y`, and the squared
 *  weights. */
const SW = 0,
  SYX = 1,
  SIX = 2,
  SIIX = 3,
  SY = 4,
  SWW = 5,
  BROWSE_SUMS = 6
/** The learnt sums' line (`fitLine`), by its place: the weighed means of `x` and `y`, the spread of
 *  `x`, the slope and the intercept, the times' spread about the line, and the frames the weights
 *  are worth. */
const LINE_X = 0,
  LINE_Y = 1,
  LINE_SPREAD = 2,
  LINE_SLOPE = 3,
  LINE_INTERCEPT = 4,
  LINE_RESIDUAL = 5,
  LINE_FRAMES = 6,
  LINE_SIZE = 7

/** The render scale's GPU time `y` and `fraction`, just recorded at entry `at`, into the cost
 *  model's sums (`learnt`), the older ones weighing `LEARNT_DECAY` less: a dozen multiply-adds a GPU
 *  time read. */
function learnFrame(h: DynamicResolution, at: number, y: number, fraction: number) {
  const { learnt } = h,
    x = fraction * fraction,
    last = RENDER_SCALE * h.capacity + (at === 0 ? h.capacity - 1 : at - 1)
  for (let i = 0; i < LEARNT_SUMS; i++) learnt[i] *= LEARNT_DECAY
  // The squared weights decay as the square of the weights.
  for (let i = WW; i <= WWXX; i++) learnt[i] *= LEARNT_DECAY
  // Two times in a row at one scale differ by their noise alone, whatever the load's level.
  if (h.size > 0 && h.fractions[last] === fraction) {
    const ms = h.gpuMs[last]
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
  learnt[WWX] += x
  learnt[WWXX] += x * x
}

/** The newest `size` entries of budget `b`, browsed from the newest, weighed into `h.weighed`: the
 *  fraction they suggest, the frames over the budget in a row and the frames counted. A frame the
 *  CPU alone made late is not over budget when the settings say so. The render scale's frames teach
 *  its cost model first (`learnCost`); then each frame suggests the fraction whose time meets the
 *  target on it, weighed — a linear budget's `fraction · target / gpuMs`, the render scale's
 *  `fraction · √((target − fixed) / (gpuMs − fixed))`, the most there is from a frame no longer
 *  than the fixed part, and none lower than its own where the fixed part alone is at or over the
 *  target: no scale meets it, fewer pixels buy no time (the aim slows the cadence, `scaleAim.ts`).
 *  With no fixed part, the proportional `fraction · √(target / gpuMs)`. At most two passes over
 *  the same frames, no more than the history holds. */
function weigh(h: DynamicResolution, f: Fraction, b: number, m: Model, size: number) {
  const { rules } = f,
    { sums } = h,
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
      const fraction = h.fractions[base + slot],
        x = fraction * fraction,
        wx = weight / x
      sums[SYX] += (weight * ms) / x
      sums[SIX] += wx
      sums[SIIX] += wx * wx
      sums[SY] += weight * ms
      sums[SWW] += weight * weight
    }
    sums[SW] += weight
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

/** The time the pixels of a budget of `budgetMs` ms are fitted to beside a fixed part of `fixed`: the
 *  budget less its `headroom`, a share of it. A fixed part that nears it, or passes it, eats that
 *  headroom: the frames are shown at the budget's cadence at any scale, which then keeps for its
 *  pixels the time the headroom frees beyond the times' `noise` about the model, ms²
 *  (`NOISE_MARGIN` standard deviations), up to the budget less that noise, rather than sinking lower
 *  for nothing. */
export function headedTarget(fixed: number, budgetMs: number, headroom: number, noise: number) {
  const kept = budgetMs - NOISE_MARGIN * Math.sqrt(noise),
    headed = budgetMs * (1 - headroom)
  return clampLowWins(fixed + kept - headed, headed, kept)
}

/** The fraction the newest `reach` entries of budget `b` suggest on its record `m` (`weigh`), into
 *  `h.weighed[0]`: the most there is where the fixed part alone is at or over the target
 *  (`headedTarget`). With
 *  no fixed part each frame suggests its own fraction (`weigh`); with one, the model's (`modelled`). */
function suggest(h: DynamicResolution, f: Fraction, m: Model, b: number, reach: number) {
  const fixed = m.quadratic ? h.cost.fixedMs : 0,
    decay = f.rules.dynamicResolutionFrameWeightExponent,
    base = b * h.capacity,
    target = headedTarget(fixed, m.budgetMs, m.headroom, h.noise)
  // The fixed part alone at or over what the budget keeps: no scale meets it, and fewer pixels buy no
  // time — the most there is (a named budget no aim relaxes; else the aim slows first, `scaleAim.ts`).
  if (target <= fixed) {
    h.weighed[0] = Infinity
    return
  }
  if (fixed > 0) return modelled(h, target)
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

/** The render scale's fraction on its cost model (`h.cost`, `learnCost`),
 *  `√((target − fixed) / pixel)`, into `h.weighed[0]`; the most there is where no time is left per
 *  pixel. */
function modelled(h: DynamicResolution, target: number) {
  const { fixedMs, pixelMs } = h.cost
  h.weighed[0] = pixelMs > 0 ? Math.sqrt((target - fixedMs) / pixelMs) : Infinity
}

/**
 * The render scale's cost model (`h.cost`) learnt from its sums (`learnt`, `learnFrame`) and the
 * browse's (`sums`, `weigh`): the least squares line of the times `y` over the squared fractions
 * `x`, weighed as the sums decay.
 * - The split told: the frames drawn at scales apart (their `x` spread `SPREAD` of their mean at
 *   least), and the times on the line to the timer's grain, or its slope positive and `SURE_SLOPE`
 *   times its standard error at least over `SPLIT_FRAMES` frames. Its intercept, 0 where negative,
 *   replaces the fixed part held where it is measured as well or better, or held with no known
 *   error; never where it is vaguer.
 * - Else the fixed part held is kept, 0 — the proportional model — before any: the frames drawn at
 *   one scale cannot tell the two parts apart, and a slope the noise could make is no evidence.
 * Then the part per pixel at full scale on the fixed part held, 0 at least: with one, the learnt
 * sums' pooled on it where the browse agrees with them, with none the browse's own; where its
 * times fall under the fixed part, or its part per pixel
 * parts from the sums' by more than `SURE_CHANGE` times its standard error, the load changed — the
 * split forgotten (`forgetLoad`), the browse's own times the part per pixel, followed at once.
 *
 * The line's error is its weighted least squares' own, `σ² (XᵀWX)⁻¹ XᵀW²X (XᵀWX)⁻¹`: at `x₀`
 * (0 for the fixed part), with `x̄` the weighed mean, `v` the weighed spread and
 * `k = (x₀ − x̄) / v`, a variance of
 * `σ² (Σw² + 2k Σw²(x − x̄) + k² Σw²(x − x̄)²) / (Σw)²` — for weights all alike, the textbook
 * `σ² (1 + (x₀ − x̄)² / v) / n`. The weights decay, so a move's frames, the newest, weigh the most:
 * read as alike, they would be counted as many as the sums' frames, and a split from a handful of
 * them would pass for one measured as well as the one held (#1611).
 * Fields written, none returned: a call boxes no number.
 */
function learnCost(h: DynamicResolution) {
  fitLine(h)
  tellSplit(h)
  learnPixel(h)
}

/** Whether the learnt sums span scales: their `x` spread `SPREAD` of their mean at least. */
function spansScales(line: Float64Array) {
  return line[LINE_SPREAD] > SPREAD * SPREAD * line[LINE_X] * line[LINE_X]
}

/** The learnt sums' least squares line into `h.line`, and the noise of a time alone into `h.noise`
 *  and `h.cost.noiseMs` (`learnCost`). */
function fitLine(h: DynamicResolution) {
  const { learnt, line } = h,
    total = learnt[W],
    x = learnt[X] / total,
    y = learnt[Y] / total,
    spread = learnt[XX] / total - x * x,
    along = learnt[XY] / total - x * y,
    slope = spread > ROUNDING * x * x ? along / spread : 0,
    // The times' spread about the line — which a load that changed between the scales widens, so
    // that no change of the load passes for one of the scale —, and the frames the weights are worth,
    // `(Σw)² / Σw²`: about 511 for weights that decay by `LEARNT_DECAY`, twice `LEARNT_FRAMES`.
    residual = Math.max(0, learnt[YY] / total - y * y - slope * along)
  line[LINE_X] = x
  line[LINE_Y] = y
  line[LINE_SPREAD] = spread
  line[LINE_SLOPE] = slope
  line[LINE_INTERCEPT] = y - slope * x
  line[LINE_RESIDUAL] = residual
  line[LINE_FRAMES] = (total * total) / learnt[WW]
  // The noise of a time alone: half the mean square of two in a row at one scale (the spread about
  // the line before any), which a change of the load's level does not widen.
  h.noise = Math.max(learnt[DN] > 0 ? learnt[DD] / (2 * learnt[DN]) : residual, TIMER_MS * TIMER_MS)
  h.cost.noiseMs = Math.sqrt(h.noise)
}

/** The split the line (`h.line`) tells, into `h.cost`, whenever the sums span scales and its slope
 *  stands clear of the noise: the fixed part and the part per pixel learnt together, the held one
 *  kept against a vaguer line.
 *  Its first, for a load, is a change of the model (`CostModel.changes`); a split told again is
 *  not. Told by a slope clear of the noise, or by times on the line to the timer's grain whatever
 *  its slope — none, a cost all fixed, among them (`learnCost`). */
function tellSplit(h: DynamicResolution) {
  const { learnt, line, cost } = h,
    x = line[LINE_X],
    y = line[LINE_Y],
    spread = line[LINE_SPREAD],
    slope = line[LINE_SLOPE],
    residual = line[LINE_RESIDUAL],
    frames = line[LINE_FRAMES],
    told =
      spansScales(line) &&
      (residual <= TIMER_MS * TIMER_MS
        ? slope > -ROUNDING * y
        : frames >= SPLIT_FRAMES &&
          slope > 0 &&
          slope * slope * spread * frames > SURE_SLOPE * SURE_SLOPE * residual)
  if (!told) return
  // The intercept and its standard error, the line's spread about it read where the scales are. A
  // split told again replaces the one held where it is measured as well or better; a vaguer one
  // never does. Tested at every GPU time as a small move's frames come in, a vaguer line's
  // contradiction at `SURE_SLOPE` of their errors is crossed by the noise alone in the end — the
  // largest of a walk of tests, not one test: on the 85 % load, a line 20 times vaguer than the
  // held split replaced it 2.5 s after a move of 2 %, the cadence eaten (#1664). Nor does a
  // contradiction held a while tell the split: the sums then mix two loads, and the line adopted, or
  // the load forgotten, ended 2 rungs off a fresh start on 5 of 12 seeds of a split changed at the
  // same total (`scaleSteadySplit.test.ts`). A load that changed leaves the split by its own tests
  // (`learnPixel`): its times under the fixed part, or the browse's part per pixel off the learnt
  // one. A held split of no known error — a step's, the noise not measured (`scaleAim.ts`
  // `learnStep`) — is no measure: any told line replaces it.
  const total = learnt[W],
    intercept = line[LINE_INTERCEPT],
    fixed = intercept > ROUNDING * y ? intercept : 0,
    // The squared weights' sums about the mean `x`, `Σw²(x − x̄)` and `Σw²(x − x̄)²`: the line's
    // error weighs each frame's noise by its own weight, the newest — a move's — the most.
    tilt = learnt[WWX] - x * learnt[WW],
    bend = learnt[WWXX] - 2 * x * learnt[WWX] + x * x * learnt[WW],
    error = Math.sqrt(
      (Math.max(residual, TIMER_MS * TIMER_MS) * lineWeights(learnt, -x / spread, tilt, bend)) /
        (total * total),
    ),
    held = cost.fixedErrorMs
  if (!cost.split || !(held > 0) || error <= held) {
    cost.fixedMs = fixed
    cost.fixedErrorMs = error
    cost.fixedMostMs = Infinity
  }
  if (!cost.split) cost.changes++
  cost.split = true
}

/** The part per pixel at full scale on the fixed part held, into `h.cost.pixelMs`, 0 at least — or
 *  the load found changed and forgotten (`learnCost`): the browse's times, their weighed mean, its
 *  variance by the noise, and their part per pixel on the fixed part held, tested against the
 *  fixed part and the learnt line. */
function learnPixel(h: DynamicResolution) {
  const { learnt, line, sums, cost } = h,
    total = learnt[W],
    browsed = sums[SW],
    mean = sums[SY] / browsed,
    meanNoise = (h.noise * sums[SWW]) / (browsed * browsed),
    newest = (sums[SYX] - cost.fixedMs * sums[SIX]) / browsed,
    // Times under the fixed part held contradict it.
    contradicted =
      cost.fixedMs > 0 &&
      (cost.fixedMs - mean) ** 2 > SURE_CHANGE * SURE_CHANGE * meanNoise &&
      mean < cost.fixedMs,
    // The learnt sums' part per pixel where the browse's frames are. With a fixed part held, on it,
    // pooled: `(Σw y − fixed Σw) / Σw x`, every frame's time weighing as the sums decay, at
    // whatever scale it was drawn. Read off the line at the browse's scales instead — its slope plus
    // `(intercept − fixed) / x` there —, it would differ by `(intercept − fixed)(1/x − 1/x̄)`: the
    // line's intercept where the scales are a move or two apart, swung by the noise of the few
    // frames drawn since — 0.1 ms and more, on a fixed part known to 0.04 —, a part per pixel off
    // by 8 % and a scale by 4 %, moved again by the next move's frames (#1664); a line measured as
    // well or better replaces the split before this (`tellSplit`). With none, where the sums span
    // scales, the line's at their scales: the proportional model, pooled across them, is no time of
    // any.
    held = !(total > 0)
      ? newest
      : !(cost.fixedMs > 0) && spansScales(line)
        ? line[LINE_SLOPE] + ((line[LINE_INTERCEPT] - cost.fixedMs) * sums[SIX]) / browsed
        : (learnt[Y] - cost.fixedMs * total) / learnt[X],
    gap = newest - held,
    // Tested once the learnt sums are worth the browse: a few frames after a forgetting are no
    // measure of a change.
    changed =
      total >= browsed &&
      gap * gap > (SURE_CHANGE * SURE_CHANGE * h.noise * sums[SIIX]) / (browsed * browsed)
  // The split contradicted, or the load changed: the split of the one before goes with its sums,
  // the browse's times are the part per pixel on no fixed part, and a split is learnt again from
  // the times to come.
  if (contradicted || changed) {
    forgetLoad(h)
    cost.pixelMs = Math.max(0, sums[SYX] / browsed)
    return
  }
  cost.pixelMs = Math.max(0, cost.fixedMs > 0 ? held : newest)
}

/** The squared weights the line's variance at `k = (x₀ − x̄) / v` carries (`tellSplit`),
 *  `Σw² + 2k Σw²(x − x̄) + k² Σw²(x − x̄)²`, 0 at least; `tilt` and `bend` the last two sums.
 *  Numbers in, a number out: nothing boxed. */
function lineWeights(learnt: Float64Array, k: number, tilt: number, bend: number) {
  return Math.max(0, learnt[WW] + 2 * k * tilt + k * k * bend)
}

/** The cost model's split and sums of a load that changed forgotten, the noise's kept: another
 *  split is learnt from the times to come, the proportional model meanwhile, and a step that failed
 *  may be tried again (`CostModel.changes`). */
export function forgetLoad(h: DynamicResolution) {
  for (let i = 0; i < LOAD_SUMS; i++) h.learnt[i] = 0
  h.cost.fixedMs = h.cost.fixedErrorMs = 0
  h.cost.fixedMostMs = Infinity
  h.cost.split = false
  h.cost.changes++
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
  // The start-up learning holds the scale — no move, no panic —, within the page's top
  // (`dynamicResolutionThrottlingMaxPercent`).
  if (b === RENDER_SCALE && learning(h, f)) {
    // The level moved to, its frames all a refresh or more past their budget — a stutter seen —,
    // holds no longer: the learning ends and the panic proceeds. The first level's hold stays.
    if (h.learnPhase === SECOND_LEVEL && stutters(h)) h.learnPhase = LEARNT
    else {
      h.next[b] = clamp(current, min, m.top)
      // The level held is the one drawn: the scale the page's top leaves it.
      if (h.learnPhase === FIRST_LEVEL) h.learnScale = h.next[b]
      return
    }
  }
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

/** Whether the render scale's browsed frames are all over their budget (`weigh`), and their mean a
 *  refresh or more past it (`refreshMs`; none before the controller writes it). */
function stutters(h: DynamicResolution) {
  return h.weighed[1] === h.weighed[2] && h.sums[SY] >= (h.budgetMs + h.refreshMs) * h.sums[SW]
}

/**
 * Whether the start-up learning holds the render scale where it is (`fitBudget`). The first move of
 * the scale, sized on no fixed part, is how the fixed part is told from a part per pixel
 * (`learnCost`); with a small part per pixel the noise of a few frames hides it. So the move is
 * kept long enough to measure, and no move is added: the scale it starts from is held for
 * `LEVEL_FRAMES` GPU times (or `LEVEL_MS`), then the fit moves it once, and the scale it moved to is
 * held till the split is told. The learning ends there, or once `HOLD_MS` passed since its first
 * GPU time, or once the load changes (`CostModel.changes`), or once the level moved to stutters
 * (`stutters`, `fitBudget`): the fit then goes as without it. Only
 * from a reset of the history (`resetDynamicResolution`), and only on a controller's clock (`now`).
 */
function learning(h: DynamicResolution, f: Fraction) {
  const c = h.cost
  if (h.learnPhase === LEARNT || !Number.isFinite(h.now)) return false
  if (Number.isNaN(h.learnFrom)) {
    h.learnFrom = h.now
    h.learnScale = f.s
    h.learnFrames = 0
    h.learnChanges = c.changes
  }
  if (c.split || c.changes !== h.learnChanges || h.now - h.learnFrom >= HOLD_MS) {
    h.learnPhase = LEARNT
    return false
  }
  if (h.learnPhase === FIRST_LEVEL) {
    if (++h.learnFrames < LEVEL_FRAMES && h.now - h.learnFrom < LEVEL_MS) return true
    h.learnPhase = SECOND_LEVEL
    return false
  }
  return f.s !== h.learnScale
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
