// The kept images of the post chain — a layer, a sized image, a blur's targets and its stage —,
// read each frame by the passes and the memory count, keep V8's fast properties: their views and
// bytes are data fields written as they move, never accessors, which made each a dictionary.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { createLayer, sizedImage } from './sizedImage.ts'
import { createGaussianStage, createGaussianTargets } from './gaussianStage.ts'
import { dictionaries } from '../../../../../tests/kit/assert/fastProperties.ts'

installGpuGlobals()

/** A layer, a sized image, a blur's targets and its stage on one device. */
function images() {
  const { device } = fakeDevice()
  const describe = (width: number, height: number): GPUTextureDescriptor => ({
    size: { width, height },
    format: 'rgba16float',
    usage: GPUTextureUsage.TEXTURE_BINDING,
  })
  const targets = createGaussianTargets(device, 'rgba16float', 'blur')
  return {
    layer: createLayer(device, describe),
    image: sizedImage(device, 'image', 'rgba16float', GPUTextureUsage.RENDER_ATTACHMENT),
    targets,
    stage: createGaussianStage(device, { edge: 'clamp', targets }),
  }
}

test('the kept images keep fast properties, each made twice and sized', () => {
  for (let made = 0; made < 2; made++) {
    const kept = images()
    kept.layer.fit(8, 4)
    kept.image.view(8, 4)
    kept.targets.resize(8, 4)
    assert.deepEqual(dictionaries(kept), [], `made ${made}`)
  }
})

test('their views and bytes follow each size and each release', () => {
  const { layer, image, targets, stage } = images()
  assert.deepEqual([layer.view, layer.bytes, image.bytes, targets.bytes], [undefined, 0, 0, 0])
  layer.fit(8, 4)
  const view = image.view(16, 8)
  targets.resize(4, 2)
  assert.ok(layer.view, 'the layer made')
  assert.equal(stage.view, targets.views[1], "the stage's blur is its targets' second image")
  assert.ok(layer.bytes > 0)
  assert.equal(image.bytes, 4 * layer.bytes, 'four times the texels, one format')
  assert.equal(image.view(16, 8), view, 'the same size keeps its image')
  layer.release()
  image.release()
  targets.dispose()
  assert.deepEqual([layer.view, layer.bytes, image.bytes, targets.bytes], [undefined, 0, 0, 0])
})
