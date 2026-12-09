// A device drawing on a display, for the render-scale controller's tests (`scaleFit.test.ts`).
import assert from 'node:assert/strict'
import { mulberry32 } from '../../../../math/src/sequence/random.ts'
import { createScaleControl, type ScaleControl } from './scaleControl.ts'
import {
  createDynamicResolution,
  NO_TIMING,
  recordFrame,
  refreshFraction,
} from './dynamicResolution.ts'
import { DYNAMIC_RESOLUTION_RULES } from '../../../../sdk-core/src/contracts/dynamicResolutionOptions.ts'
import {
  resolveSettings,
  type SettingOptions,
} from '../../../../sdk-core/src/contracts/settingRules.ts'

export const HZ120 = 1000 / 120
export const HZ60 = 1000 / 60
/** The start-up hold's first level, in GPU times (`dynamicResolution.ts` `LEVEL_FRAMES`): what a test plays past. */
export const HOLD_FRAMES = 32

/** A controller of `bounds` fitted to the display's refresh: its frame time budget 0, the page's
 *  frame cap interval, the default, said here whatever the default becomes. */
export function refreshControl(bounds: Parameters<typeof createScaleControl>[0] = 'auto') {
  const control = createScaleControl(bounds)
  control.rules.dynamicResolutionFrameTimeBudgetMs = 0
  return control
}

/** What a frame costs at scale `s`, frame `f`: `gpu` ms on the GPU, `other` ms outside its timer
 *  (compositing, the CPU); `timed`: GPU times arrive, `lag` frames late. */
export interface Device {
  gpu: (s: number, f: number) => number
  other?: (f: number) => number
  timed?: boolean
  lag?: number
  /** What the timer reports for a GPU time (`null`: a sample without a time); itself by default. */
  measured?: (ms: number) => number | null
}

/** A steady load's GPU time at scale `s`: `fixed` ms that no scale shortens and `perPixel` ms at
 *  full scale that scale with the pixels drawn, each frame's time off by up to `noise` of itself,
 *  drawn evenly from the seeded generator of `seed` — the same series on every run. */
export function steadyLoad(fixed: number, perPixel: number, noise = 0, seed = 1) {
  const random = mulberry32(seed)
  return (s: number) => (fixed + perPixel * s * s) * (1 + noise * (2 * random() - 1))
}

/**
 * Runs `frames` display frames of `device` on a display refreshing every `refresh` ms, as the engine
 * does (the interactive loop, `measureWebgpuFrame`): each frame ticks the control at its start; one
 * it holds to measure the refresh (`measuring`, `hold`) draws nothing and the next begins a refresh later; else its image, drawn at the
 * control's scale, is shown for the whole refreshes its GPU and other work span (one at least).
 * `clock` carries the time and the frame count from a
 * run to the next. Returns, per drawn frame, the refreshes its image was shown, its scale, when its
 * frame began, ms, and the refreshes the pace held the loop's frames apart then (`cadence`), which
 * the engine's loop waits for and this device does not.
 */
export function simulate(
  control: ScaleControl,
  frames: number,
  device: Device,
  clock = { now: 0, frame: 0 },
  refresh = HZ120,
) {
  const shown: number[] = [],
    scales: number[] = [],
    at: number[] = [],
    cadences: number[] = [],
    queue: { ms: number; s: number }[] = [],
    timed = device.timed !== false
  for (let i = 0; i < frames; i++, clock.frame++) {
    control.tick(clock.now, timed)
    if (control.measuring) {
      control.hold()
      clock.now += refresh
      continue
    }
    const f = clock.frame,
      s = control.wanted(),
      ms = device.gpu(s, f),
      n = Math.max(1, Math.ceil((ms + (device.other?.(f) ?? 0)) / refresh - 1e-9))
    control.drew(s, true)
    at.push(clock.now)
    cadences.push(control.cadence)
    clock.now += n * refresh
    if (timed) {
      queue.push({ ms, s })
      while (queue.length > (device.lag ?? 2)) {
        const read = queue.shift()!
        control.observe(device.measured ? device.measured(read.ms) : read.ms, read.s)
      }
    }
    shown.push(n)
    scales.push(s)
  }
  return { shown, scales, at, cadences }
}

/** The largest scale in `[min, 1]` whose frame, `g · s²` ms on the GPU and `other` outside it,
 *  fits one `refresh`. */
export const fitting = (g: number, other: number, min = 0.5, refresh = HZ120) =>
  Math.min(1, Math.max(min, Math.sqrt((refresh - other) / g)))

/** The parts of the render scale the heuristic reads and writes (`recordFrame`, `refreshFraction`):
 *  at 1 within [0.5, 1], no floor; the edge at 1, no budget, its least 0.3; the shadow raster at 1,
 *  no budget; the settings `options` over the defaults; no CPU time — `parts` over all of them. */
export function fractionParts(
  options: SettingOptions<typeof DYNAMIC_RESOLUTION_RULES> = {},
  parts: Partial<Omit<ReturnType<typeof fractionDefaults>, 'rules'>> = {},
) {
  return { ...fractionDefaults(options), ...parts }
}

const fractionDefaults = (options: SettingOptions<typeof DYNAMIC_RESOLUTION_RULES>) => ({
  s: 1,
  bounds: { min: 0.5, max: 1 },
  floor: 0,
  edge: 1,
  edgeBudgetMs: 0,
  edgeMin: 0.3,
  pagedShadow: 1,
  pagedShadowBudgetMs: 0,
  rules: resolveSettings(DYNAMIC_RESOLUTION_RULES, options),
  cpuMs: 0,
})

/** The heuristic after the GPU times `times` (ms, oldest first, each at the fraction `parts`
 *  start at), the settings `options` over the defaults, a budget of `budgetMs`, `since` refreshes
 *  after its last change — 8, one allowed now —: its state and the parts the render scale settled
 *  on. */
export function fitted(
  options: SettingOptions<typeof DYNAMIC_RESOLUTION_RULES>,
  times: readonly number[],
  { parts = {}, since = 8, budgetMs = 10 }: FitWay = {},
) {
  const h = createDynamicResolution(),
    f = fractionParts(options, parts)
  Object.assign(h, { budgetMs, ignore: 0, framesSinceChange: since })
  for (const ms of times) recordFrame(h, f, ms, f.s)
  refreshFraction(h, f)
  return { h, f }
}
type FitWay = { parts?: Parameters<typeof fractionParts>[1]; since?: number; budgetMs?: number }

/** Ticks `control` at 120 Hz from `clock.now` through the eight frames it holds to measure the
 *  refresh (`measuring`, `hold`). Returns the clock. */
export function measured(control: ScaleControl, clock = { now: 0 }) {
  for (let i = 0; i < 8; i++) {
    control.tick((clock.now += HZ120), true)
    control.hold()
  }
  return clock
}

/** One image of `control` a 120 Hz refresh after `clock.now`: ticked, drawn at the scale it
 *  wants, its GPU time `gpuMs` observed, `steered` or not, with its visibility passes' `edgeMs`
 *  and its shadow raster's `pagedShadowMs`. */
export function drawnImage(
  control: ScaleControl,
  clock: { now: number },
  gpuMs: number,
  steered = true,
  edgeMs = NO_TIMING,
  pagedShadowMs = NO_TIMING,
) {
  control.tick((clock.now += HZ120), true)
  control.drew(control.wanted(), true)
  control.observe(gpuMs, control.wanted(), steered, edgeMs, pagedShadowMs)
}

/** A budget of the render scale's heuristic beside the render scale's own: the cut's edge scale,
 *  the shadow raster's fraction. */
type Budget = 'edge' | 'pagedShadow'

/** An 'auto' control past its refresh measure, its `budget` asked (`ask`), and its images: each
 *  takes `ms` on the GPU in all, `budgetMs` for that budget's passes, drawn at the fractions in
 *  force; an image returns the budget's fraction after it. */
export function budgetedImages(budget: Budget, ask: (control: ScaleControl) => void) {
  const control = refreshControl('auto')
  const clock = measured(control)
  ask(control)
  const image = (budgetMs: number, ms = 1, steered = true) => {
    const edgeMs = budget === 'edge' ? budgetMs : NO_TIMING
    drawnImage(control, clock, ms, steered, edgeMs, budget === 'pagedShadow' ? budgetMs : NO_TIMING)
    return control[budget].now
  }
  return { control, image }
}

/** `budgetedImages` lowered by nine images of `budgetMs`, then: a time of no timing left out, a
 *  time of 0 asking for the most a fraction may be. */
export function assertLeftOutThenMost(
  budget: Budget,
  ask: (control: ScaleControl) => void,
  budgetMs: number,
) {
  const lowered = () => {
    const images = budgetedImages(budget, ask)
    for (let i = 0; i < 9; i++) images.image(budgetMs)
    assert.ok(images.control[budget].now < 1)
    return images
  }
  const unmeasured = lowered()
  const low = unmeasured.control[budget].now
  for (let i = 0; i < 12; i++) assert.equal(unmeasured.image(NO_TIMING), low, 'left out')
  const zero = lowered()
  for (let i = 0; i < 12; i++) zero.image(0)
  assert.equal(zero.control[budget].now, 1, 'a time of 0: the most')
}

/** Ticks `control` at 120 Hz from `clock.now`, each image costing `gpuMs` on the GPU at the
 *  controller's scale, until the controller lowers it, 64 frames at most: the frames held to
 *  measure the refresh (`measuring`), then a cost over its target. Returns the clock. */
export function lowered(control: ScaleControl, gpuMs: number, clock = { now: 0, frame: 0 }) {
  const from = control.wanted()
  for (let i = 0; i < 64; i++, clock.frame++) {
    control.tick((clock.now += HZ120), true)
    // Lowered: no image is drawn at the new scale yet.
    if (control.wanted() < from) break
    if (control.measuring) control.hold()
    else control.observe(gpuMs, control.wanted())
  }
  return clock
}
