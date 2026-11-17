// What the samples phase encoded before the shadow maps left the marking (`holdEarlySamples`,
// `sampledMarkingSamples`) is let go once the image's lighting read it (`letGoEarlySamples`): no
// record names the image's samples past it, so a session whose samples are no longer marked from
// holds none of the last image's.
import test from 'node:test'
import assert from 'node:assert/strict'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import {
  forgetSampled,
  frontLightPacked,
  holdEarlySamples,
  holdFrontPacked,
  letGoEarlySamples,
  sampledMarkingSamples,
} from './sampledOutputs.ts'

// Fails where the early record keeps its samples and the marking's record past the image: the
// samples' texture and parameters stay named once the samples are no longer marked from.
test("the marking's samples are let go once the image's lighting read them", async () => {
  // Frozen sequences: the noise's image is 0, the one the samples are held for.
  const rt = { context: { freezeTemporalSequences: true } } as unknown as WebgpuPagesRuntime
  const held = (() => {
    const samples = {
      geometry: { sampleView: [16, 8] },
      samples: {} as GPUTextureView,
      params: {} as GPUBuffer,
    }
    holdEarlySamples(rt, 'surface', 0, samples as never)
    const marking = sampledMarkingSamples(rt)
    assert.equal(marking?.texture, samples.samples, 'the marking reads the samples')
    return [samples, samples.samples, samples.params].map((made) => new WeakRef(made))
  })()
  letGoEarlySamples(rt)
  assert.equal(sampledMarkingSamples(rt), undefined, 'no image answered from them')
  assert.ok(await collectUntil(() => held.every((ref) => !ref.deref())), 'the samples let go')
})

// Fails where the blend read the layer's light whatever the image packed: an image whose pack's
// kernel compiled read the light the last pack left, still marked lit.
test("the blend reads the layer's light only at an image that packed it", () => {
  const run = { frame: 4 }
  const rt = { run } as unknown as WebgpuPagesRuntime
  assert.equal(frontLightPacked(rt), false, 'never packed: the lights walked')
  holdFrontPacked(rt, 4)
  assert.equal(frontLightPacked(rt), true, 'packed this image: read')
  run.frame = 5
  assert.equal(
    frontLightPacked(rt),
    false,
    'the next image packed none: walked, not the last light',
  )
  holdFrontPacked(rt, 5)
  forgetSampled(rt)
  assert.equal(frontLightPacked(rt), false, "the module's stop forgets it")
})
