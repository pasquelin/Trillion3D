import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import { createFrameCap, skipsDisplayFrame } from '../cadence.ts'
import {
  paceTick,
  paced,
  pinned,
  presentsAfter,
  slotPace,
  timesEvery,
  wantsCosts,
} from '../framePace.ts'
import type { Reading } from '../framePaceWindow.ts'
import { createRefreshClock } from '../refreshClock.ts'
import { renderScaleBounds, type RenderScale } from './renderScaleOption.ts'
import { createTargetCap, currentDisplay, FALLBACK_REFRESH_MS, PERIOD } from './scaleTargets.ts'
import { createScaleMemory } from './scaleMemory.ts'
import { createScaleFollow } from './scaleFollow.ts'
import { observeFrame, tickScale, type ScaleParts } from './scaleTick.ts'
import { createScaleWindow, edgeOf, holdFrame, pagedShadowOf } from './scaleWindow.ts'
import { NO_TIMING } from './dynamicResolution.ts'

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
    pagedShadowMs = NO_TIMING,
    drawnPaced?: boolean,
  ) =>
    observeFrame(parts, gpuMs, scale, steered, edgeMs, pagedShadowMs, drawnPaced)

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

/** The frame pace as the control reads it and tells it each display frame (`../framePace.ts`). */
const paceOf = ({ w, refresh, cap }: ScaleParts) => ({
  /** A display frame the browser began at `now`, drawn or not (`../framePace.ts` `paceTick`), the
   *  cadence the browser gives the page (`../refreshClock.ts` `given`). */
  ticked(now: number) {
    paceTick(cap.pace, now)
    refresh.given(now, w.cpuMs)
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
  /** Whether the loop's images go on the canvas at their slot and whether the main view's is the
   *  only image it draws, told at each tick before anything reads the pace (`../framePace.ts`
   *  `slotPace`). */
  placed(slotted: boolean, alone: boolean) {
    slotPace(cap.pace, slotted, alone)
  },
  /** Whether the pace gives its images the most time it may (`../framePace.ts` `pinned`). */
  get pinned() {
    return pinned(cap.pace, refresh.display)
  },
  /** The costs the pace last read, ms (`../framePaceWindow.ts` `Reading`): its fields read in
   *  place. */
  get reading(): Readonly<Reading> {
    return cap.pace.reading
  },
  get rising() {
    return cap.pace.trend.slope > 0
  },
  /** The whole refreshes the loop begins its frames apart: the pace's cadence, the page cap's at
   *  least (`FrameMetrics.cadenceTicks`). */
  get cadence() {
    return Math.max(cap.floor, cap.pace.spacing)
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
 *   frame of the history, then the fraction refreshed (`observe`).
 *   Without GPU times the dynamic resolution records nothing and the image is drawn at the bounds'
 *   maximum (`scaleTick.ts`).
 * - The engine's own fraction, where the page asks no scale and the controller `governs` (not where
 *   the world's clock is its own: a fixed time step, a reference): held while its images fit 30 a
 *   second's interval, lowered toward the floor of `'auto'` only to hold them, given back as the
 *   cost falls (`RenderScaleBounds.guarded`, `scaleAim.ts` `guardAim`).
 * - The cut's edge scale, one more budget of the same heuristic: a fraction of its screen error
 *   (`edge`), fitted to the GPU time of the passes that build the visibility buffer
 *   (`observe`) while the host gives it a budget. It is forgotten, and back at 1, where the render
 *   scale's history is.
 *
 * - The shadow raster's compute budget, a third of the same heuristic: a fraction (`pagedShadow`), fitted to the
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
 * image is drawn at, the fraction under the targets' upper bound, or the fixed one; `allocated`,
 * `capMemory`, `uncapMemory`, `memoryCapped`, `memoryRefused` and `liftMemoryCap`, the render
 * targets' scale, their memory cap and the clock its refusals are asked again by
 * (`scaleMemory.ts`); `drew(scale, steered)`, an image was drawn; `tick(now, timed, withheld)`, a
 * frame of the display began at `now`, ms, its rAF timestamp, `timed`: the device has a GPU timer,
 * `withheld`: its image is not shown while the view loads, and paces nothing
 * (`tickScale`); `observe(gpuMs, scale, steered, edgeMs, pagedShadowMs, drawnPaced)`, the GPU busy time
 * of an image drawn at `scale`, a few frames late, null where the timer read none, the time of
 * its visibility passes and the time of its shadow raster's (`NO_TIMING` where there is none to
 * fit), and whether it was drawn as one of the pace's paced frames, `paced` as it was drawn;
 * `edge`, the cut's edge scale (`edgeOf`); `pagedShadow`, the shadow raster's (`pagedShadowOf`);
 * `rules`, the heuristic's settings, written in place by the frame; `noteCpu(ms)`, the CPU time
 * of the engine's image just drawn; `pacing`, whether the frame pace wants the GPU times of the
 * images (`../framePace.ts`), which a fixed scale then samples; `paced`, whether the image drawn
 * now is one of its paced frames, its cost the pace's (`../framePace.ts` `paced`); `timesEvery`,
 * whether it wants every image's rather than one in twelve (`../framePace.ts` `timesEvery`);
 * `presentsAfter`, the refreshes
 * after its start the loop's image waits to be put on the canvas, the last before the next frame
 * can begin where the pace spaces the frames, or the one after where a frame begun before it holds
 * its submit (`../framePace.ts`, `../loop/slot.ts` `presentAtSlot`); `holdsSubmits`, whether its
 * images go a refresh later (`late`), each frame drawn before the last image's slot holding its
 * submit till it (`../loop/slot.ts` `sendImage`); `pinned`, whether it gives them the most time it
 * may, no slower schedule to come (`../framePace.ts` `pinned`), and the costs it read
 * (`reading`); `rising`, whether the pace reads its frames' costs rising (`../framePace.ts`
 * `Trend.slope`), the frames begun before it first does shown as the costs before the rise read;
 * `flight`, when each main image the device still runs is due on the display, which the loop's
 * admission reads (`../framePaceFlight.ts` `createFlight`).
 */
export function createScaleControl(
  option: RenderScale | undefined,
  maxFrameRate?: number,
  governs = true,
) {
  const display = currentDisplay(),
    refresh = createRefreshClock(FALLBACK_REFRESH_MS),
    w = createScaleWindow(renderScaleBounds(option, 0, governs)),
    targets = createTargetCap(w.bounds.max),
    memory = createScaleMemory(w, targets),
    cap = createFrameCap(maxFrameRate),
    follow = createScaleFollow(w, targets, cap, refresh, option, governs),
    parts = { w, refresh, display, memory, cap }
  const control = joined(askedOf(follow), refreshOf(parts), paceOf(parts), {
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
    wanted: () => (w.bounds.auto ? Math.min(w.s, w.max) : w.bounds.max),
    edge: edgeOf(w),
    pagedShadow: pagedShadowOf(w),
    rules: w.rules,
    noteCpu: (ms: number) => void (w.cpuMs = ms),
    ...memoryOf(memory),
    get memoryCapped() {
      return targets.capped
    },
    drew(scale: number, steered: boolean) {
      control.drawn = scale
      control.steered = steered
      w.images++
    },
    tick: (now: number, timed = false, withheld = false) => tickScale(parts, now, timed, withheld),
    skips: (now: number, slotted = true, alone = true) => skipsAt(parts, now, slotted, alone),
    flight: cap.flight,
    observe: observerOf(parts),
  })
  return control
}

export type ScaleControl = ReturnType<typeof createScaleControl>
