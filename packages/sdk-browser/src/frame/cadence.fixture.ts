// A page on a generated display, for the frame cap's and the pace's tests (`cadenceCap.test.ts`,
// `framePace.test.ts`): when each image is begun and shown.
import type { createScaleControl } from './scale/scaleControl.ts'
import { HZ120 } from './scale/scaleFit.fixture.ts'

/** Images the display queues at most: a frame is asked once one is free, as the browser's
 *  animation frames wait for the compositor (`FRAMES_IN_FLIGHT`). */
const QUEUED = 2
/** Images a GPU time arrives late. */
export const LAG = 2

type Control = ReturnType<typeof createScaleControl>
/** Where a run ends: the next refresh, when the GPU is free, and when the main thread is. */
type At = { refresh: number; free: number; busy?: number }
/** How the page runs: the display's refresh, ms; whether the image is drawn at the controller's
 *  scale (`steer`) or at 1, a fixed one; the main thread's ms a frame at refresh `k` holds; whether
 *  its images are withheld from the page while its view loads (`withheld`). */
type Page = { period?: number; steer?: boolean; cpu?: (k: number) => number; withheld?: boolean }

/**
 * A page for `seconds` on a display refreshing every `period` ms, from `at`: at each refresh `k` the
 * loop holds the frame while the control measures the display, else draws unless the main thread
 * still runs the last frame — its `cpu(k)` ms, the display's frame then gone —, its display frame
 * is left out (`skips`) or the display still queues `QUEUED` images; the image costs `gpu(k, s)` ms
 * of GPU time drawn at scale `s` — the controller's where `steer`, else 1 —, the GPU runs the images
 * one after the other, and each is shown at the first refresh after its end, and after the tick it
 * is put on the canvas at, its slot's last where the pace holds it (`presentsAfter`). Returns when
 * each image was begun — the world's time it draws — and shown.
 */
export function run(
  control: Control,
  seconds: number,
  gpu: (k: number, s: number) => number,
  at: At = { refresh: 0, free: 0 },
  { period = HZ120, steer = false, cpu, withheld = false }: Page = {},
) {
  const shown: number[] = [],
    begun: number[] = [],
    late: [number, number][] = [],
    end = at.refresh + Math.round((seconds * 1000) / period)
  for (let k = at.refresh; k < end; k++) {
    const t = k * period
    if (control.measuring) {
      control.tick(t, true)
      control.hold()
      continue
    }
    const queued = shown.filter((when) => when > t + 1e-9).length
    if (t < (at.busy ?? 0) - 1e-9 || control.skips(t) || queued >= QUEUED) continue
    control.tick(t, true, withheld)
    const s = steer ? control.wanted() : 1,
      cost = gpu(k, s)
    if (cpu) {
      const ms = cpu(k)
      at.busy = t + ms
      control.noteCpu(ms)
    }
    at.free = Math.max(at.free, at.busy ?? t) + cost
    // Shown as its work ends, and not before the refresh after the tick it goes on the canvas at.
    const ends = Math.ceil(at.free / period - 1e-9)
    shown.push(Math.max(ends, k + control.presentsAfter + 1) * period)
    begun.push(t)
    control.drew(s, steer)
    late.push([cost, s])
    if (late.length > LAG) control.observe(...late.shift()!, steer)
  }
  at.refresh = end
  return { shown, begun, at }
}

/** The intervals between the images shown, or begun, in refreshes of `period`. */
export const intervals = (times: number[], period = HZ120) =>
  times.slice(1).map((when, i) => Math.round((when - times[i]) / period))
