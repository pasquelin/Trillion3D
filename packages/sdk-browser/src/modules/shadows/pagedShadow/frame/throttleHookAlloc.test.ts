// What the page marking runs between its rects and its tables is one hook made once, the frame it
// throttles written into a record of the module (`throttleAfterRects`): a frame hands it with
// nothing allocated — where each frame made a closure of its frame, and the context it read the
// frame from; the marking's frame reads the target's size by index, where a destructured pair
// walked an iterator. Measured as the optimiser compiles it, escape analysis off, on a process of
// its own (`heapGrowth.fixture.ts`, imported first): an object made a frame weighs sixteen bytes at
// least.
import { grown, SAMPLES } from '../../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import type { PagedShadowFrame } from './pagedShadowProject.ts'
import { throttleAfterRects } from './pagedShadowEncode.ts'

test('a frame that runs the throttle hands the marking its hook with nothing allocated; one that runs none hands none', () => {
  const frame = { throttle: {} } as unknown as PagedShadowFrame
  const hook = throttleAfterRects(frame)
  assert.ok(hook, 'the throttle runs')
  assert.equal(
    throttleAfterRects({ throttle: undefined } as unknown as PagedShadowFrame),
    undefined,
  )
  let other = 0
  const bytes = grown(() => {
    if (throttleAfterRects(frame) !== hook) other++
  }, [throttleAfterRects])
  assert.equal(other, 0, 'the same hook at every frame')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} frames`)
})
