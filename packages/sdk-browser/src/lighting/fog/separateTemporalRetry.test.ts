// The fog filter's history is the image's once it is submitted (`stampFor`): a history made anew
// — another size, another format — by an image that was then dropped holds nothing, and its retry
// starts it again (`fresh`), never blending a texture no pass wrote.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { floats } from '../../../../../tests/kit/fakeDevice/fakeBuffers.ts'
import { FOG_TEMPORAL_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { commitSubmitted, dropSubmitted } from '../../gpu/core/frameRetire.ts'
import { createFogTemporalGpu, type TemporalInput } from './separateTemporal.ts'
import { TEMPORAL_LAYOUT } from './separateTemporalWgsl.ts'
import { IDENTITY_MATRIX4 } from '../../../../math/src/matrix/matrix4.ts'

test('a history remade by an image dropped is fresh for its retry', () => {
  const { device, buffers } = fakeDevice()
  const gpu = createFogTemporalGpu(device, () => {})
  const view = device
    .createTexture({
      size: [4, 4],
      format: 'rgba16float',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING,
    })
    .createView()
  const input: TemporalInput = {
    ...{ clipToPrevClip: Array.from(IDENTITY_MATRIX4), currentWeight: 0.1 },
    ...{ shown: 1, preExposure: 1, cut: false, slot: 0, depth: view, vectors: undefined },
    packed: false,
  }
  // The filter's uniform as the queue left it: the buffer of its own label, read as floats.
  const paramsCut = () => {
    const uniform = buffers.find((buffer) => buffer.label === FOG_TEMPORAL_PASS)!
    return floats(uniform.data)[TEMPORAL_LAYOUT.at.params + 3]
  }
  /** The image drawn at `side`, its encoder submitted or dropped; whether its filter started anew. */
  const image = (side: number, submitted: boolean) => {
    const encoder = device.createCommandEncoder()
    const size = { width: side, height: side }
    gpu.run(encoder, view, view, size, size, input)
    if (submitted) commitSubmitted(encoder)
    else dropSubmitted(encoder)
    return paramsCut()
  }
  assert.equal(image(8, true), 1, 'the first image starts its history')
  assert.equal(image(8, true), 0, 'the next blends it')
  assert.equal(image(16, false), 1, 'another size: made anew, then dropped')
  assert.equal(image(16, true), 1, 'its retry finds no history in the texture made anew')
  assert.equal(image(16, true), 0)
})
