// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { objectShadowReadResources, releaseObjectShadowRead } from './objectShadowSelf.ts'
import { nextFrame, settle, setup } from './objectShadowPublish.fixture.ts'

installGpuGlobals()

// The folded read keeps the sorted depth's rows in the table, published at every image whether or not anything casts (`publishProfiles`):
// a still view publishes the same table each image.
test('the folded table published each image, nothing in it moving, binds the same resources and allocates nothing (#1576)', async () => {
  const s = setup('foldedDepth', 0)
  const rt = s.rt as unknown as { gpu: object; lights: unknown; blendState: unknown }
  rt.lights = {}
  rt.blendState = { blendGpu: new Array(3) }
  try {
    const standIn = objectShadowReadResources(s.rt, s.device)
    assert.ok(standIn, 'the stand-ins while the table is asked')
    await settle()
    nextFrame(s)
    const live = objectShadowReadResources(s.rt, s.device)
    assert.ok(live && live.packed !== standIn.packed, 'the table granted, bound')
    const made = s.created.length,
      written = s.written.length
    let other = 0
    const bytes = grown(() => {
      nextFrame(s)
      if (objectShadowReadResources(s.rt, s.device) !== live) other++
    }, [objectShadowReadResources])
    assert.equal(other, 0, 'the same resources each image')
    assert.equal(s.created.length, made, 'no table asked')
    assert.equal(s.written.length, written, 'nothing written again')
    assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
  } finally {
    releaseObjectShadowRead(rt.gpu)
  }
})
