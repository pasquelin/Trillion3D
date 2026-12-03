// The main view's image counted at the frame's entry (`countMainImage`): one withheld while its view loads
// (`../../loop/firstImage.ts`) paces nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import { countMainImage } from './renderScale.ts'
import { HZ120 } from '../../scale/scaleFit.fixture.ts'
import { createScaleControl } from '../../scale/scaleControl.ts'
import type { WebgpuPagesRuntime } from '../runtime.ts'

test("a main image withheld while its view loads paces nothing: the frame's entry tells the pace so", () => {
  // A fixed scale on a 120 Hz display, its refresh measured on a second of light frames; then an
  // image of 37 ms on every fifth refresh, which the pace would space by five, its frames late.
  const scale = createScaleControl(undefined)
  const rt = {
    views: { main: { scale }, mainImages: 0 },
    timing: { gpuTiming: { supported: true } },
    run: { imageWithheld: false },
    // A world on the wall clock: the image's own clock is the frame's timestamp (`imageTimeMs`).
    context: {},
  } as unknown as WebgpuPagesRuntime
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document'),
    timeline = { currentTime: 0 },
    lag: number[] = []
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { timeline } })
  let k = 0
  /** `seconds` of frames counted by the entry (`countMainImage`) on every `every`-th refresh. */
  const play = (seconds: number, every: number, ms: number) => {
    for (const end = k + seconds * 120; k < end; k++) {
      if (k % every) continue
      timeline.currentTime = k * HZ120
      countMainImage(rt)
      scale.drew(1, false)
      lag.push(ms)
      if (lag.length > 2) scale.observe(lag.shift()!, 1, false)
    }
  }
  try {
    play(1, 1, 5)
    rt.run.imageWithheld = true
    play(3, 5, 37)
    assert.equal(scale.presentsAfter, 0, 'withheld: never paced')
    rt.run.imageWithheld = false
    play(3, 5, 37)
    assert.ok(scale.presentsAfter > 0, 'shown: paced')
  } finally {
    if (previous) Object.defineProperty(globalThis, 'document', previous)
    else Reflect.deleteProperty(globalThis, 'document')
  }
})
