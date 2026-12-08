// A page on a generated display, for the frame cap's and the pace's tests (`cadenceCap.test.ts`,
// `framePace.test.ts`): when each image is begun and shown.
import type { createScaleControl } from './scale/scaleControl.ts'
import { HZ120 } from './scale/scaleFit.fixture.ts'
import { PAUSE_MS } from './refreshClock.ts'
import { NO_TIMING } from './scale/dynamicResolution.ts'
import { createFramePace, paceCost, paceFrame } from './framePace.ts'

/** Images whose work the device runs at most: a frame is drawn once one of them is done, as the
 *  loop admits its frames (`loop/interactiveFrame.ts` `deviceSaturated`). */
const QUEUED = 2
/** Images a GPU time arrives late. */
export const LAG = 2

type Control = ReturnType<typeof createScaleControl>
/** Where a run ends: the next refresh, when the GPU is free, and when the main thread is. */
type At = { refresh: number; free: number; busy?: number }
/** How the page runs: the display's refresh, ms; whether the image is drawn at the controller's
 *  scale (`steer`) or at 1, a fixed one; the main thread's ms a frame at refresh `k` holds; whether
 *  its images are withheld from the page while its view loads (`withheld`); the refresh from which
 *  a view is drawn beside the main one (`beside`, none by default); whether its images go on the
 *  canvas at their slot (`slotted`: no view placed over the main canvas), else each with its own
 *  submit; the images whose cost the GPU times, one in `every` and the next as the engine's timer
 *  reads them (`../diagnostic/time/gpu/admission.ts`) — every one while the pace asks it
 *  (`timesEvery`, `prepare/timing.ts`) —, each filed `LAG` images on, the pace's or the loop's on
 *  time as its frame was drawn (`paced`); the refreshes
 *  the browser gives a display frame at (`given`, every one by default — a battery saver gives every other); the GPU
 *  time of an image put on the canvas at its slot, its present's own submit (`present`, none by
 *  default). */
type Page = {
  period?: number
  steer?: boolean
  cpu?: (k: number) => number
  withheld?: boolean
  beside?: number
  slotted?: boolean
  every?: number
  given?: (k: number) => boolean
  present?: number
}

/**
 * A page for `seconds` on a display refreshing every `period` ms, from `at`: at each refresh `k` the
 * loop holds the frame while the control measures the display, else draws — begun late where the
 * main thread still runs the last frame's `cpu(k)` ms, the display's frame gone where they outlast
 * it — unless the loop waits for the device to run out, from a refresh past the vsync of a paced
 * image it still runs (`loop/interactiveFrame.ts` `waitsForDevice`), its display frame is left out
 * (`skips`) or the device still runs `QUEUED` images sent at an earlier tick (counted in
 * `saturated` where the pace would have drawn); the image costs `gpu(k, s)` ms of GPU time drawn
 * at scale `s` — the controller's where `steer`, else 1 —, begun once the main thread is done with
 * it and the images before it are. Each image goes on the canvas with its own submit, or at its
 * slot as the engine dates it (`render/encoder.ts` `waitsForSlot`): `presentsAfter` of the
 * refreshes the pace measured on, half a refresh early, at the first tick the browser gives from
 * there (`slotTick`) — before any frame drawn at that tick —, the device running that copy after
 * all the work submitted before it, and it is shown at the first refresh after its copy ends and
 * after its tick; a frame drawn while an image is owed past its tick sends its work at that
 * image's tick, right after its copy (`loop/slot.ts`) — but beside a view, where the image owed
 * goes on the canvas first; a copy put on at its tick costs the device `present` ms. Returns when
 * each image was begun — the world's time it draws — and shown, and the pace's `presentsAfter` as
 * each frame was drawn (`afters`) and whether it read its costs rising (`risings`,
 * `ScaleControl.rising`).
 */
export function run(
  control: Control,
  seconds: number,
  gpu: (k: number, s: number) => number,
  at: At = { refresh: 0, free: 0 },
  page: Page = {},
) {
  const { period = HZ120, steer = false, cpu, withheld = false, beside = Infinity } = page,
    { slotted = true, every = 1, given = () => true, present = 0 } = page
  const shown: number[] = [],
    begun: number[] = [],
    afters: number[] = [],
    risings: boolean[] = [],
    sends: { sent: number; end: number; late: number }[] = [],
    late: [number, number, number, boolean][] = [],
    owed: { image: number; due: number }[] = [],
    end = at.refresh + Math.round((seconds * 1000) / period)
  let saturated = 0,
    waits = Number.NaN
  /** The image owed first goes on the canvas at refresh `k`, behind the work submitted so far, its
   *  present's own work ahead of the work the run sends after it (`queued`). */
  const put = (k: number, queued = true) => {
    const end = Math.max(at.free, k * period) + present
    if (queued && present > 0) at.free = end
    shown[owed.shift()!.image] = Math.max(k + 1, Math.ceil(end / period - 1e-9)) * period
  }
  for (let k = at.refresh; k < end; k++) {
    const t = k * period
    if (control.measuring) {
      control.tick(t, true)
      control.hold()
      continue
    }
    // A script that runs past this refresh's start begins its frame that much late, the refresh's
    // own time drawn; one that runs past its whole interval loses it.
    const lateBy = Math.max(0, (at.busy ?? 0) - t)
    if (lateBy >= period - 1e-9 || !given(k)) continue
    control.ticked(t)
    while (owed.length && owed[0].due <= k) put(k)
    const alone = k < beside,
      running = sends.filter(({ sent, end }) => sent < t - 1e-9 && end > t + 1e-9)
    // From a refresh past the vsync of a paced image the device still runs, till it ran them all.
    if (Number.isNaN(waits) && running.length && t >= running[0].late) waits = t
    if (running.length && t - waits < PAUSE_MS) continue
    waits = Number.NaN
    control.placed(slotted, alone)
    if (control.skips(t)) continue
    if (running.length >= QUEUED) {
      saturated++
      continue
    }
    // An image still owed is put on the canvas at its tick, this frame's work sent behind it.
    const due = owed.length && alone ? slotTick(owed[0].due, end, given) : k
    while (owed.length) put(due)
    control.tick(t, true, withheld)
    const s = steer ? control.wanted() : 1,
      cost = gpu(k, s)
    if (cpu) {
      const ms = cpu(k)
      at.busy = t + lateBy + ms
      control.noteCpu(ms)
    }
    const sent = Math.max(at.busy ?? t, due * period),
      after = control.presentsAfter,
      refresh = control.refreshMs ?? Number.NaN
    at.free = Math.max(at.free, sent) + cost
    // Late a refresh past the vsync it is due at, on the refresh the pace reads.
    sends.push({ sent, end: at.free, late: after > 0 ? t + (after + 1.5) * refresh : Number.NaN })
    begun.push(t)
    afters.push(after)
    risings.push(control.rising)
    // Shown as its work ends where its own submit takes the canvas; else rewritten at its tick
    // (`put`), from the refresh its slot falls on — none without a measured refresh.
    const slot = k + Math.ceil(((after - 0.5) * refresh) / period - 1e-9)
    if (slotted && after > 0 && Number.isFinite(refresh))
      owed.push({ image: shown.length, due: slot })
    shown.push(Math.max(Math.ceil(at.free / period - 1e-9), k + 1) * period)
    control.drew(s, steer)
    const image = begun.length - 1,
      timed = control.timesEvery ? 1 : every
    if (image % timed < Math.min(2, timed)) late.push([cost, s, image, control.paced])
    while (late.length && image - late[0][2] >= LAG) {
      const [gpuMs, scale, , paced] = late.shift()!
      control.observe(gpuMs, scale, steer, NO_TIMING, NO_TIMING, paced)
    }
  }
  // The images still owed go on the canvas at their tick, no work after them.
  while (owed.length) put(owed[0].due, false)
  at.refresh = end
  return { shown, begun, at, saturated, afters, risings }
}

/** The first refresh from `due` the browser gives a tick at (`given`), before `end`. */
function slotTick(due: number, end: number, given: (k: number) => boolean) {
  while (due < end && !given(due)) due++
  return due
}

/** The turns of the pace's delay over a run: its `presentsAfter` changing from frame to frame. */
export const turnsOf = (afters: number[]) =>
  afters.slice(1).filter((after, i) => after !== afters[i]).length

/** The intervals between the images shown, or begun, in refreshes of `period`. */
export const intervals = (times: number[], period = HZ120) =>
  times.slice(1).map((when, i) => Math.round((when - times[i]) / period))

/** The set of the intervals, in refreshes, between the images of `times`. */
export const cadence = (times: number[]) => new Set(intervals(times))

/** The images a second begun, or shown, at `times`, ms. */
export const imagesPerSecond = (times: number[]) =>
  ((times.length - 1) * 1000) / (times[times.length - 1] - times[0])

/** The refreshes of `period` ms each image of a run is shown after its frame began. */
export const delaysOf = ({ begun, shown }: { begun: number[]; shown: number[] }, period = HZ120) =>
  shown.map((when, i) => Math.round((when - begun[i]) / period))

/** `low` and up to `width` more, spread evenly over the refreshes `k` (the golden ratio's
 *  turns). */
export const spread = (k: number, low: number, width: number) => low + width * ((k * 0.618034) % 1)

/** −1 to 1, spread evenly over the images `i`: the golden ratio's turns. */
export const evenly = (i: number) => 2 * ((i * 0.618034) % 1) - 1

/** A cost of `base` ms drifting `share` of it either way over `period` ms from `settle` ms on, at
 *  the time `t`, ms. */
export const drifting =
  (base: number, settle: number, share = 0.2, period = 20000) =>
  (t: number) =>
    base * (1 + share * Math.sin((2 * Math.PI * Math.max(0, t - settle)) / period))

/** The pace alone at 120 Hz, each frame's cost filed as it is begun: the pace, its clock, ms, and
 *  a frame begun `gap` ms after the last that costs `cost` ms. */
export function paceAlone() {
  const pace = createFramePace(),
    clock = { now: 0 }
  const frame = (gap: number, cost: number) => {
    clock.now += gap
    paceCost(pace, clock.now, cost, 0)
    paceFrame(pace, clock.now, gap, HZ120, pace.interval)
  }
  return { pace, clock, frame }
}
