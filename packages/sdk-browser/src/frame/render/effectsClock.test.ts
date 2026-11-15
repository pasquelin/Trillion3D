// The passes on the lit and the resolved image read the image's time on the clock the world lives by
// (`readResolveFrame`, `imageTimeMs`): a world on a fixed time step gives the motion blur its step
// between two images, whatever the wall clock did meanwhile — a stall, a burst —, so the streak of
// one motion is one length at 12, 30 or 120 images a second however fast the machine drew; a world
// on the wall clock gives it the gap between the display frames, as before.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readResolveFrame, resolveFrame } from './effectsFrame.ts'
import { createMotionBlurClock } from '../../post/effects/motionBlur/motionBlurClock.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'

/** The wall clock's gaps between two images, ms, in turn: a stall, a burst, a hiccup, a refresh. */
const WALL = [500, 0.25, 7, 95, 1000 / 60]
/** The blur's frame rates: relative to 30 images a second, and following the page's own (0). */
const TARGETS = [30, 0]

/** The time scales the motion blur's clock (`createMotionBlurClock`, as the pass advances it once an
 *  image) takes from twelve images' frames as the passes read them (`readResolveFrame`), for each
 *  of `TARGETS`, the display's frames `WALL` apart, the world living `stepMs` a frame on a fixed
 *  time step, on the wall clock where none is given. */
function play(stepMs?: number) {
  const real = Float64Array.of(0),
    timeline = { currentTime: 1000 },
    saved = Object.getOwnPropertyDescriptor(globalThis, 'document')
  const size = [8, 4]
  const rt = {
    gpu: { displaySize: size, targetSize: size, allocatedSize: size },
    run: {},
    context: {
      freezeTemporalSequences: true,
      worldImageClock: stepMs !== undefined,
      realClock: real,
    },
  } as unknown as WebgpuPagesRuntime
  const cam = { projection: [], perspective: 1, near: 0.1 } as unknown as EngineCamera
  const clocks = TARGETS.map(() => createMotionBlurClock()),
    scales = TARGETS.map(() => [] as number[])
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { timeline } })
  try {
    for (let image = 0; image < 12; image++) {
      timeline.currentTime += WALL[image % WALL.length]
      // The world's frames lived: the steps taken times the step (`frames.ts`).
      if (stepMs !== undefined) real[0] = ((image + 1) * stepMs) / 1000
      readResolveFrame(resolveFrame, rt, cam, 'after-resolve', true, undefined)
      for (const [k, target] of TARGETS.entries())
        scales[k].push(clocks[k].next(resolveFrame.now, target))
    }
  } finally {
    if (saved) Object.defineProperty(globalThis, 'document', saved)
    else Reflect.deleteProperty(globalThis, 'document')
  }
  return scales
}

/** The time scales a blur's clock takes from twelve frames `intervals` ms apart, in turn. */
function expected(intervals: number[]) {
  return TARGETS.map((target) => {
    const clock = createMotionBlurClock()
    let now = 0
    return Array.from({ length: 12 }, (_, image) => {
      if (image > 0) now += intervals[image % intervals.length]
      return clock.next(now, target)
    })
  })
}

/** Whether `scales` are `wanted`, each to a millionth of it. */
const same = (scales: number[][], wanted: number[][]) =>
  scales.every((row, k) => row.every((s, i) => Math.abs(s - wanted[k][i]) <= 1e-6 * wanted[k][i]))

test('on a fixed time step the motion blur scales its streak by the step, whatever the wall clock did', () => {
  const read = [1000 / 12, 1000 / 30, 1000 / 120].map((stepMs) => {
    const scales = play(stepMs)
    assert.ok(same(scales, expected([stepMs])), `${(1000 / stepMs).toFixed(0)} a second: ${scales}`)
    return scales[0].at(-1)!
  })
  // Relative to 30 images a second, the streak is the motion of a thirtieth of a second: 0.4 of an
  // image's motion at 12, all of it at 30, four times it at 120.
  assert.deepEqual(
    read.map((scale) => +scale.toFixed(6)),
    [0.4, 1, 4],
  )
})

test('on the wall clock the motion blur scales its streak by the gap between the display frames', () => {
  const scales = play()
  assert.ok(same(scales, expected(WALL)), `${scales}`)
})
