import {
  countSetting as count,
  integerSetting as integer,
  flagSetting as flag,
  nonNegativeSetting as nonNegative,
  numberSetting as number,
  rulesOf,
  type SettingOptions,
  type SettingRange,
} from './settingRules.ts'

/** The settings of the cadence an engine's scale aims at: on its slowest frames, tried again. */
const CADENCE_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Whether the engine's own render scale, where the page names no renderScale and no budget,
     *  aims at the display's fastest whole cadence its slowest frames hold, at once — switched on
     *  at load or while the page runs — and then one cadence at a time — 60 images a second on a
     *  120 Hz display, 120 where cheap enough —, judged on the 95th percentile of its last GPU
     *  times rather than their mean: the scale is lowered only where that percentile passes the
     *  cadence's interval less the frame's margin, raised slowly, never under its floor; the
     *  cadence slows again only where the floor no longer holds it. @defaultValue false */
    dynamicResolutionFasterCadence: flag('dynamicResolutionFasterCadence', false),
    /** How long, in seconds, a render scale the engine fits holds a cadence before it tries the
     *  next faster one again, though a try failed or the load's learnt fixed part said no: a load
     *  drawn at one scale never shows that its fixed part shrank. Takes a finite number of at least
     *  0. @defaultValue 0 */
    dynamicResolutionCadenceRetrySeconds: nonNegative('dynamicResolutionCadenceRetrySeconds', 0),
  }))()

/**
 * The run-time settings of the dynamic resolution, the heuristic that fits the render scale — and,
 * beside it, the cut's edge scale (`cutEdgeScaleBudgetMs`, `./cutOptions.ts`) — to a GPU time
 * budget (`packages/sdk-browser/src/frame/scale/dynamicResolution.ts`). The render scale's own
 * bounds are the page's `renderScale` (`'auto'`: from the controller's floor, `autoFloor`, to the
 * display's default fraction; absent, that default, held while it shows 30 images a second and
 * fitted to that cadence's interval under it, `packages/sdk-browser/src/frame/scale/scaleAim.ts`
 * `guardAim`). Run-time
 * settings, as `./settingRules.ts` says, read again at each GPU time the frame hands the heuristic.
 */

/** A percent, from 0 to 100. */
const PERCENT: SettingRange = [0, 100]
/** A blend factor, from 0 to 1. */
const BLEND: SettingRange = [0, 1]
/** The GPU times the history keeps: from 1 to 4096 — more than any budget browses, 160 kB of rings at
 *  the most. */
const HISTORY_SIZES: SettingRange = [1, 4096]

/** The dynamic resolution's settings by field, each with its default but the budget, in
 *  the order the heuristic reads them:
 *  - `dynamicResolutionFrameTimeBudgetMs`, 0, the frame's GPU time budget the render scale is
 *    fitted to, in milliseconds; 0 is the page's frame cap interval, the display's refresh unless
 *    the page caps the frame rate (`packages/sdk-browser/src/frame/cadence.ts`), or the render
 *    scale's aim where slower — the best whole divisor of the refresh the scale's floor holds, 30
 *    images a second at least (`packages/sdk-browser/src/frame/scale/scaleAim.ts`) —;
 *  - `dynamicResolutionThrottlingMaxPercent`, 0 — none —, the most the render scale may be, in
 *    percent of the display, when above 0, within the page's bounds, whatever the budget allows;
 *  - `dynamicResolutionHeadroomPercent`, 10, the share of the budget left free;
 *  - `dynamicResolutionOverBudgetHeadroomPercent`, 0, the share of the budget a frame must take
 *    to be over it;
 *  - `dynamicResolutionHistorySize`, 16, the GPU times kept, a whole number from 1 to 4096: five
 *    doubles an entry, allocated at the next sample;
 *  - `dynamicResolutionFrameWeightExponent`, 0.9, each frame back weighs this much of the one
 *    after it;
 *  - `dynamicResolutionChangePeriod`, 8, the fewest GPU times between two changes;
 *  - `dynamicResolutionIncreaseAmortization`, 0.9, how far a rise goes at once;
 *  - `dynamicResolutionChangePercentThreshold`, 2, the change under which the render scale does
 *    not move, in percent;
 *  - `dynamicResolutionMaxOverBudgetFrames`, 2, the frames in a row over the budget past which
 *    the older ones no longer count, read no lower than 2;
 *  - `dynamicResolutionUseCpuTimeLogic`, off — a frame the CPU took longer than the budget lets,
 *    or than the budget less its headroom, is not over budget by its GPU time: lowering the
 *    resolution would not shorten it. The CPU time is the engine's own for the image, the one thread's;
 *  - `dynamicResolutionFasterCadence`, off — the engine's own render scale (a page that names no
 *    `renderScale` and no budget) aims at the display's fastest whole cadence its slowest frames
 *    hold, at once and then one cadence at a time — 60 images a second on a 120 Hz display, 120 where cheap
 *    enough —, judged on the 95th percentile of its last GPU times with the frame's margin, rather
 *    than at 30 images a second on their mean (`packages/sdk-browser/src/frame/scale/scaleTail.ts`);
 *  - `dynamicResolutionCadenceRetrySeconds`, 0 — never: how long a cadence is held before the next
 *    faster one is tried again on a load whose cost was learnt
 *    (`packages/sdk-browser/src/frame/scale/scaleRetry.ts`). */
export const DYNAMIC_RESOLUTION_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** The frame's GPU time budget the render scale is fitted to, in milliseconds (default 0).
     *  Takes a finite number of at least 0. @defaultValue 0 */
    dynamicResolutionFrameTimeBudgetMs: nonNegative('dynamicResolutionFrameTimeBudgetMs', 0),
    /** The most the render scale may be, in percent of the display, from 0 to 100 (default 0,
     *  none), within the page's renderScale bounds, whatever the budget allows: to hold the power a
     *  page draws while idle without resizing its targets. Takes a number from 0 to 100.
     *  @defaultValue 0 */
    dynamicResolutionThrottlingMaxPercent: number(
      'dynamicResolutionThrottlingMaxPercent',
      0,
      PERCENT,
    ),
    /** The share of the budget the fit leaves free, in percent from 0 to 99 (default 10): the
     *  margin for a frame's noise. Takes a number from 0 to 99. @defaultValue 10 */
    dynamicResolutionHeadroomPercent: number('dynamicResolutionHeadroomPercent', 10, [0, 99]),
    /** The share of the budget a frame must take to count as over it, in percent from 0 to 99
     *  (default 0): the budget is reduced by it. Takes a number from 0 to 99. @defaultValue 0 */
    dynamicResolutionOverBudgetHeadroomPercent: number(
      'dynamicResolutionOverBudgetHeadroomPercent',
      0,
      [0, 99],
    ),
    /** The GPU times the fit keeps, a whole number from 1 to 4096 (default 16). Takes a whole
     *  number from 1 to 4096. @defaultValue 16 */
    dynamicResolutionHistorySize: integer('dynamicResolutionHistorySize', 16, HISTORY_SIZES),
    /** The weight of each frame back against the one after it, a finite number of at least 0
     *  (default 0.9): the newest frames count most. Takes a finite number of at least 0.
     *  @defaultValue 0.9 */
    dynamicResolutionFrameWeightExponent: nonNegative('dynamicResolutionFrameWeightExponent', 0.9),
    /** The fewest GPU times between two changes of the resolution, a whole number of at least 0
     *  (default 8): it keeps the temporal upsampling's jitter from interfering. Takes a whole
     *  number of at least 0. @defaultValue 8 */
    dynamicResolutionChangePeriod: count('dynamicResolutionChangePeriod', 8, 0),
    /** How far a rise of the resolution goes at once, from 0 to 1 (default 0.9): a rise is
     *  cautious, a drop is not. Takes a number from 0 to 1. @defaultValue 0.9 */
    dynamicResolutionIncreaseAmortization: number(
      'dynamicResolutionIncreaseAmortization',
      0.9,
      BLEND,
    ),
    /** The change, in percent from 0 to 100 (default 2), under which the render scale does not move
     *  unless it reaches a bound. Takes a number from 0 to 100. @defaultValue 2 */
    dynamicResolutionChangePercentThreshold: number(
      'dynamicResolutionChangePercentThreshold',
      2,
      PERCENT,
    ),
    /** The frames in a row over the budget past which the older ones no longer count, a whole
     *  number of at least 0 read no lower than 2 (default 2). Takes a whole number of at least 0.
     *  @defaultValue 2 */
    dynamicResolutionMaxOverBudgetFrames: count('dynamicResolutionMaxOverBudgetFrames', 2, 0),
    /** Whether a frame whose CPU time — the engine's own time for the image, the one thread's —
     *  passes the budget, or the budget less its headroom, is left out of the frames over budget by
     *  their GPU time, since a lower resolution would not shorten it; false by default.
     *  @defaultValue false */
    dynamicResolutionUseCpuTimeLogic: flag('dynamicResolutionUseCpuTimeLogic', false),
    ...CADENCE_RULES,
  }))()
/** The field of one setting of the dynamic resolution. */
export type DynamicResolutionField = keyof typeof DYNAMIC_RESOLUTION_RULES
/** The dynamic resolution's settings as a host writes them, by their fields: each its value, or
 *  nothing for its default. */
export type DynamicResolutionOptions = SettingOptions<typeof DYNAMIC_RESOLUTION_RULES>
