// The fog filter's history is the image's once it is submitted (`stampFor`): a history made anew
// — another size, another format — by an image that was then dropped holds nothing, and its retry
// starts it again (`fresh`), never blending a texture no pass wrote.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { commitSubmitted, dropSubmitted } from '../../gpu/core/frameRetire.ts'
import { createFogTemporalGpu, type TemporalInput } from './separateTemporal.ts'
import { TEMPORAL_LAYOUT } from './separateTemporalWgsl.ts'

test('a history remade by an image dropped is fresh for its retry', () => {
  const { device, writes } = fakeDevice()
  const gpu = createFogTemporalGpu(device, () => {})
  const view = device
    .createTexture({
      size: [4, 4],
      format: 'rgba16float',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING,
    })
    .createView()
  const input: TemporalInput = {
    ...{ clipToPrevClip: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], currentWeight: 0.1 },
    ...{ shown: 1, preExposure: 1, cut: false, slot: 0, depth: view, vectors: undefined },
    packed: false,
  }
  // The uniform as the queue's writes left it, its bytes laid where each write put them.
  const mirror = new Uint8Array(TEMPORAL_LAYOUT.words * 4)
  let applied = 0
  const paramsCut = () => {
    for (; applied < writes.length; applied++) {
      // `data`, the window the write sent, laid at its offset.
      const { data, offset } = writes[applied]!
      const view = data as ArrayBufferView
      mirror.set(new Uint8Array(view.buffer, view.byteOffset, view.byteLength), offset)
    }
    return new Float32Array(mirror.buffer)[TEMPORAL_LAYOUT.at.params + 3]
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
