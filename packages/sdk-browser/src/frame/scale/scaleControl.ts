import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import { createFrameCap, frameTimeBudget, skipsDisplayFrame } from '../cadence.ts'
import {
  createFlight,
  paceBetween,
  paceTick,
  paceUntimed,
  paced,
  presentsAfter,
  slotPace,
  timesEvery,
  wantsCosts,
} from '../framePace.ts'
import { createRefreshClock, PAUSE_MS } from '../refreshClock.ts'
import { CADENCE, createCadenceTally } from '../loop/cadenceTally.ts'
import { renderScaleBounds, type RenderScale } from './renderScaleOption.ts'
import { createTargetCap, currentDisplay, FALLBACK_REFRESH_MS, PERIOD } from './scaleTargets.ts'
import { createScaleMemory } from './scaleMemory.ts'
import { createScaleFollow } from './scaleFollow.ts'
import { observeFrame, tickScale, type ScaleParts } from './scaleTick.ts'
import { createScaleWindow, edgeOf, holdFrame, vsmOf } from './scaleWindow.ts'
import { NO_TIMING } from './dynamicResolution.ts'
import { holdGuard } from './scaleGuard.ts'

/** `observe` over the controller's `parts`: the GPU time of an image, the times of its visibility
 *  passes and its shadow raster's where there are some to fit, and whether it was drawn as one of
 *  the pace's paced frames (`paced` as it was drawn). */
const observerOf =
  (parts: ScaleParts) =>
  (
    gpuMs: number | null,
    scale: number,
    steered = true,
    edgeMs = NO_TIMING,
    vsmMs = NO_TIMING,
    drawnPaced?: boolean,
  ) =>
    observeFrame(parts, gpuMs, scale, steered, edgeMs, vsmMs, drawnPaced)

/** Whether the loop leaves out the display frame that began at `now` (`skipsDisplayFrame`), the
 *  pace told whether its images go on the canvas at their slot and whether the main view's image
 *  is the only one drawn (`slotPace`). */
function skipsAt({ cap, refresh }: ScaleParts, now: number, slotted: boolean, alone: boolean) {
  slotPace(cap.pace, slotted, alone)
  return skipsDisplayFrame(cap, refresh, now)
}

/** The render targets' memory cap as the controller hands it (`scaleMemory.ts`). */
const memoryOf = (memory: ReturnType<typeof createScaleMemory>) => ({
  allocated: memory.allocated,
  capMemory: memory.cap,
  uncapMemory: memory.uncap,
  memoryRefused: memory.refused,
  liftMemoryCap: memory.lift,
})

/** The scale the page asked last (`set`), none for the default, read through the control. */
const askedOf = (follow: { readonly asked: RenderScale | undefined }) => ({
  get asked() {
    return follow.asked
  },
})

/** The display's refresh as the control reads it (`../refreshClock.ts`), and the display frames
 *  it holds while it measures it (`holdFrame`). */
const refreshOf = ({ w, refresh }: ScaleParts) => ({
  get refreshMs() {
    return refresh.settled ? refresh.display : null
  },
  get measuring() {
    return w.bounds.auto && w.held < PERIOD
  },
  get held() {
    return w.holding
  },
  hold: () => holdFrame(w),
  get frameIntervalMs() {
    return refresh.gap > 0 ? refresh.gap : null
  },
})

/** The frame pace as the control reads it and tells it each display frame (`../framePace.ts`),
 *  and the loop's cadence counted on it (`tally`). */
const paceOf = ({ w, refresh, cap }: ScaleParts, tally: Float64Array) => ({
  /** A display frame the browser began at `now`, drawn or not (`../framePace.ts` `paceTick`), the
   *  cadence the browser gives the page (`../refreshClock.ts` `given`); a new one counted, with the
   *  refreshes before it the browser gave no tick for — a gap of `n` refreshes counts `n − 1`, a
   *  pause (`PAUSE_MS`) none. */
  ticked(now: number) {
    const { pace } = cap,
      fresh = !(now <= pace.ticked)
    paceTick(pace, now)
    refresh.given(now, w.cpuMs)
    if (!fresh) return
    tally[CADENCE.ticks]++
    const gap = pace.tickGap,
      period = refresh.display
    if (refresh.settled && gap >= 1.5 * period && gap < PAUSE_MS)
      tally[CADENCE.missedTicks] += Math.round(gap / period) - 1
  },
  /** The device's own time between two chained images, ms, as the GPU timer read it (`untimedMs`):
   *  what the pace weighs a whole spacing's give on (`../framePace.ts` `paceUntimed`). */
  untimed: (ms: number) => paceUntimed(cap.pace, ms),
  /** The work the session submitted outside its images over a frame, ms, as its timer read it at
   *  the engine's own cadence (`../../diagnostic/time/gpu/outside.ts`): what the device runs each
   *  frame beside the image, the pace's and the render scale's both (`../framePace.ts`
   *  `paceBetween`). */
  between: (ms: number) => paceBetween(cap.pace, ms),
  /** The pace itself, which a frame's row files as it stands (`../loop/cadenceTally.ts`). */
  get pace() {
    return cap.pace
  },
  /** Whether a display frame `skips` leaves out is left out by the pace's interval or the render
   *  scale's aim, not the page's frame cap: either spans more refreshes than the cap
   *  (`../cadence.ts` `spans`). */
  get spacedByPace() {
    return Math.max(cap.pace.interval, cap.aim) > cap.floor
  },
  /** The frame time the loop aims each image at, ms: the page's frame cap interval or the render
   *  scale's aim, the slower (`../cadence.ts` `frameTimeBudget`) — the default fraction's guard's
   *  once it read its times (`scaleTick.ts` `guardAim`) —, the display's refresh where none spans
   *  more; null before the refresh is measured. */
  get budgetMs() {
    return refresh.settled ? frameTimeBudget(cap, refresh.display) : null
  },
  /** Whether the default fraction's guard holds the scale off the fraction, under it or above it
   *  (`scaleGuard.ts`): every image is timed, a rise stepped down on within a few images, a fall
   *  back up (`../prepare/timing.ts`). */
  get guarding() {
    return w.guard.rung !== 0
  },
  get pacing() {
    return wantsCosts(cap.pace)
  },
  get paced() {
    return paced(cap.pace)
  },
  get timesEvery() {
    return timesEvery(cap.pace)
  },
  get presentsAfter() {
    return presentsAfter(cap.pace)
  },
  get holdsSubmits() {
    return cap.pace.late
  },
})

/**
 * THE FRAME LOOP'S RENDER SCALE: the dynamic resolution (`dynamicResolution.ts`), one controller
 * per session.
 *
 * - The display's refresh, the vsync rate, measured on the rAF timestamps (`../refreshClock.ts`,
 *   `display`): the interactive loop's first `PERIOD` display frames are held, drawing nothing,
 *   so a page heavy from its first frame is measured on intervals no work stretched
 *   (`measuring`, `hold`).
 * - The frame cap on vsync (`../cadence.ts`, `skips(now, slotted)`: whether the loop leaves out the
 *   display frame that began at `now` — it draws nothing and counts no frame —, its images put on
 *   the canvas at their slot where `slotted`), whose frame interval is the frame time budget, and
 *   the frame pace by the frames' cost beside it (`../framePace.ts`).
 * - Each drawn image's GPU busy time, as the timer gives it, with the scale it was drawn at: one
 *   frame of the history, then the aim judged — the display's refresh while a scale within the
 *   bounds holds it, else the best whole divisor of it the floor holds, 30 images a second at least
 *   (`scaleAim.ts`), which spaces the frames and is the budget where slower than the cap's —, and
 *   the fraction refreshed (`observe`).
 *   Without GPU times the dynamic resolution records nothing and the image is drawn at the bounds'
 *   maximum (`scaleTick.ts`).
 * - The default fraction's guard, where the page leaves the scale unset (`scaleGuard.ts`): the
 *   rate first — the fewest whole refreshes the image at half the display holds, 30 images a
 *   second at the slowest —, then the largest image in sixty-fourths of the fraction that holds
 *   it, under the fraction or above it up to the display's own size — where the controller
 *   `governs`, never where the world's clock is its own (a fixed time step, a reference:
 *   `../backend/runtime.ts`).
 * - The cut's edge scale, one more budget of the same heuristic: a fraction of its screen error
 *   (`edge`), fitted to the GPU time of the passes that build the visibility buffer
 *   (`observe`) while the host gives it a budget. It is forgotten, and back at 1, where the render
 *   scale's history is.
 *
 * - The shadow raster's compute budget, a third of the same heuristic: a fraction (`vsm`), fitted to the
 *   GPU time of the shadow raster's passes (`observe`) while the shadows give it a budget
 *   (`shadowDynamicResolutionTimeBudgetMs`); the shadows throttle their maps by what it gives up. It is
 *   forgotten, and back at 1, where the render scale's history is.
 *
 * Its members: `drawn`, the scale of the last image drawn (1 before any); `steered`, whether that
 * image was drawn at the controller's scale, which its cost then measures; `refreshMs`, the
 * refresh interval the clock measured (null until it found one); `measuring`, whether the
 * interactive loop holds the display frame that began, drawing nothing (`hold`); `held`, whether
 * the display frame that began was held, the loop then asks the next at once; `frameIntervalMs`, the interval
 * from the previous display frame `tick` read to the last (null before two); `set`, another scale:
 * the history forgotten, `asked` the one asked last; `fit(width, height)`, the view's drawing-buffer size, which the bounds
 * follow (`renderScaleBounds`); `maxFrameRate`, the page's frame cap (`../cadence.ts`); `wanted`, the scale an
 * image is drawn at, the fraction under the targets' upper bound, the guard's rung, or the fixed one; `allocated`,
 * `capMemory`, `uncapMemory`, `memoryCapped`, `memoryRefused` and `liftMemoryCap`, the render
 * targets' scale, their memory cap and the clock its refusals are asked again by
 * (`scaleMemory.ts`); `drew(scale, steered, made)`, an image was drawn, its render targets made at
 * `made` (any scale where none says), which the guard steps within (`holdGuard`);
 * `tick(now, timed, withheld)`, a frame of the display began at `now`, ms, its rAF timestamp,
 * `timed`: the device has a GPU timer,
 * `withheld`: its image is not shown while the view loads, and paces nothing
 * (`tickScale`); `observe(gpuMs, scale, steered, edgeMs, vsmMs, drawnPaced)`, the GPU busy time
 * of an image drawn at `scale`, a few frames late, null where the timer read none, the time of
 * its visibility passes and the time of its shadow raster's (`NO_TIMING` where there is none to
 * fit), and whether it was drawn as one of the pace's paced frames, `paced` as it was drawn;
 * `edge`, the cut's edge scale (`edgeOf`); `vsm`, the shadow raster's (`vsmOf`);
 * `rules`, the heuristic's settings, written in place by the frame; `noteCpu(ms)`, the CPU lead
 * of the engine's image just drawn, from the loop's tick (`../schedule/render.ts`); `pacing`,
 * whether the frame pace wants the GPU times of the images (`../framePace.ts`), which a fixed scale
 * then samples; `paced`, whether the image drawn now is one of its paced frames, its cost the
 * pace's (`../framePace.ts` `paced`); `timesEvery`, whether it wants every image's rather than one
 * in twelve (`../framePace.ts` `timesEvery`); `presentsAfter`, the refreshes
 * after its start the loop's image waits to be put on the canvas, the last before the next frame
 * can begin where the pace spaces the frames, or the one after where a frame begun before it holds
 * its submit (`../framePace.ts`, `../loop/slot.ts` `presentAtSlot`); `holdsSubmits`, whether its
 * images go a refresh later (`late`), each frame drawn before the last image's slot holding its
 * submit till it (`../loop/slot.ts` `sendImage`); `flight`, when each main image
 * the device still runs is due on the display, which the loop's admission reads
 * (`../framePace.ts` `createFlight`); `tally`, the loop's cadence counted at each display frame,
 * `pace` and `spacedByPace`, the pace as it stands and whether its interval or the aim leaves out
 * the ticks `skips` does (`../loop/cadenceTally.ts`); `budgetMs`, the frame time the loop aims
 * each image at — the cap's interval or the render scale's aim (`scaleAim.ts`), the guard's once it
 * read its times —, which a frame's row files for the panel's budget; `guarding`, whether the guard
 * holds the scale off the default.
 */
export function createScaleControl(
  option: RenderScale | undefined,
  maxFrameRate?: number,
  governs = true,
) {
  const display = currentDisplay(),
    refresh = createRefreshClock(FALLBACK_REFRESH_MS),
    w = createScaleWindow(renderScaleBounds(option, 0), governs),
    targets = createTargetCap(w.bounds.max),
    memory = createScaleMemory(w, targets),
    cap = createFrameCap(maxFrameRate),
    follow = createScaleFollow(w, targets, cap, refresh, option),
    parts = { w, refresh, display, memory, cap },
    tally = createCadenceTally()
  const control = joined(askedOf(follow), refreshOf(parts), paceOf(parts, tally), {
    get bounds() {
      return w.bounds
    },
    drawn: 1,
    steered: false,
    set: follow.set,
    fit: follow.fit,
    get maxFrameRate() {
      return cap.maxFrameRate
    },
    set maxFrameRate(rate: number) {
      follow.capFrames(rate)
    },
    wanted() {
      if (w.bounds.auto) return Math.min(w.s, w.max)
      return w.guard.on ? w.guard.scale : w.bounds.max
    },
    edge: edgeOf(w),
    vsm: vsmOf(w),
    rules: w.rules,
    noteCpu: (ms: number) => void (w.cpuMs = ms),
    ...memoryOf(memory),
    get memoryCapped() {
      return targets.capped
    },
    drew(scale: number, steered: boolean, made = Number.POSITIVE_INFINITY) {
      control.drawn = scale
      control.steered = steered
      holdGuard(w.guard, made)
      w.images++
    },
    tick: (now: number, timed = false, withheld = false) => tickScale(parts, now, timed, withheld),
    skips: (now: number, slotted = true, alone = true) => skipsAt(parts, now, slotted, alone),
    flight: createFlight(),
    tally,
    observe: observerOf(parts),
  })
  return control
}

export type ScaleControl = ReturnType<typeof createScaleControl>
