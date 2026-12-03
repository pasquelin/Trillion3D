// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { OBJECT_SHADOW_PACKED_WIDTH } from '../../gpu/core/objectShadowRead.ts'
import { objectShadowReadResources, releaseObjectShadowRead } from './objectShadowSelf.ts'
import { nextFrame, settle, setup } from './objectShadowPublish.fixture.ts'

installGpuGlobals()

// A table the images need, refused, is not asked again at as many rows (`askTable`): each image that needs it asks, and is told no at once.
test('a table the images need, refused and asked at every image, is said once and allocates nothing more (#1576)', async () => {
  let failing = false
  const s = setup('foldedDepth', 0, {
    pop: () => Promise.resolve(failing ? ({ message: 'oom' } as unknown) : null),
  })
  const rt = s.rt as unknown as { gpu: object; lights: unknown; blendState: unknown }
  rt.lights = {}
  rt.blendState = { blendGpu: new Array(1) }
  try {
    const standIn = objectShadowReadResources(s.rt, s.device)
    await settle()
    nextFrame(s)
    assert.notEqual(objectShadowReadResources(s.rt, s.device), standIn, 'the first table bound')
    // Two rows of items — a word an item, four a texel —: past the table in place, whose successor the device refuses.
    failing = true
    rt.blendState = { blendGpu: new Array(2 * 4 * OBJECT_SHADOW_PACKED_WIDTH) }
    nextFrame(s)
    objectShadowReadResources(s.rt, s.device)
    await settle()
    assert.equal(s.diagnostics.length, 1, 'the refusal said')
    const made = s.created.length
    let other = 0
    const bytes = grown(() => {
      nextFrame(s)
      if (objectShadowReadResources(s.rt, s.device) !== standIn) other++
    }, [objectShadowReadResources])
    assert.equal(other, 0, 'the stand-ins bound each image: the records go without')
    assert.equal(s.created.length, made, 'not asked again')
    assert.equal(s.diagnostics.length, 1, 'said once')
    assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
  } finally {
    releaseObjectShadowRead(rt.gpu)
  }
})
