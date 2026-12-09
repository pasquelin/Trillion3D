// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import assert from 'node:assert/strict'
import { objectShadowReadResources } from './objectShadowSelf.ts'
import { nextFrame, type setup } from './objectShadowPublish.fixture.ts'

/** Images of `s` (`setup`), each asking its read: asserts each binds `held` and the heap grows by under a byte an image. */
export function steadyImages(s: ReturnType<typeof setup>, held: unknown, why: string) {
  let other = 0
  const bytes = grown(() => {
    nextFrame(s)
    if (objectShadowReadResources(s.rt, s.device) !== held) other++
  }, [objectShadowReadResources])
  assert.equal(other, 0, why)
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
}
