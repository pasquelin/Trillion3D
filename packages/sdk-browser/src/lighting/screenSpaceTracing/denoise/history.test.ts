// A signal's history carried from one image to the next (`encodeAccumulation`) moves only once the
// image that wrote it is submitted (`commitOnSubmit`), counted in the images drawn (`run.images`,
// `DenoiseRun.frame`): an image encoded then dropped — asked and not drawn — leaves the history the
// image before wrote, and its retry, the same image, reads that history, in the turn it was written
// in, never the one the dropped image would have written.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDeviceCore.ts'
import { commitSubmitted, dropSubmitted } from '../../../gpu/core/frameRetire.ts'
import { createDenoiseMeta, createDenoiseSignal, encodeDenoise, type DenoiseRun } from './frame.ts'
import type { ScreenSpaceInputs } from '../frame.ts'

const SIZE = 16

/** What the stand-in inputs are made for: read by any pass. */
const BUFFER = 64 | 128 | 8,
  TEXTURE = 4 | 8 | 16

/** A signal's denoiser on the kit's device, its inputs stand-ins, the image `image` run on it. */
function denoiser() {
  const { device } = fakeDevice()
  const view = (format: GPUTextureFormat = 'rgba16float') =>
    device.createTexture({ size: [SIZE, SIZE], format, usage: TEXTURE }).createView()
  const inputs = {
    view: device.createBuffer({ size: 256, usage: BUFFER }),
    depth: {
      resources: [
        view('r32float'),
        view('r32float'),
        { buffer: device.createBuffer({ size: 16, usage: BUFFER }) },
      ],
    },
    normals: view(),
    flags: view(),
    lobes: view(),
    vectors: view(),
    sampler: device.createSampler(),
  } as unknown as ScreenSpaceInputs
  const signal = createDenoiseSignal(device, 'reflections', SIZE, SIZE, 1)
  const meta = createDenoiseMeta(device, SIZE, SIZE)
  const source = signal.set('spatial0')
  const encode = (image: number) => {
    const encoder = device.createCommandEncoder()
    const run: DenoiseRun = {
      ...{ samples: 4, preConvolution: 0, temporal: true, frame: image },
      ...{ cut: false, noiseFrame: 0, exposure: 1 },
    }
    encodeDenoise(device, encoder, signal, meta, inputs, view(), source, run)
    return encoder
  }
  return { signal, encode }
}

test('an image dropped leaves the history the image before wrote; its retry reads it', () => {
  const { signal, encode } = denoiser()
  commitSubmitted(encode(10))
  const held = { turn: signal.turn, lastFrame: signal.lastFrame }
  assert.deepEqual(held, { turn: 1, lastFrame: 10 }, 'image 10 submitted: its history kept')
  // Image 11 encoded, then dropped: not drawn.
  dropSubmitted(encode(11))
  assert.deepEqual({ turn: signal.turn, lastFrame: signal.lastFrame }, held, 'nothing moved')
  // Its retry, the same image 11, submitted.
  commitSubmitted(encode(11))
  assert.deepEqual({ turn: signal.turn, lastFrame: signal.lastFrame }, { turn: 2, lastFrame: 11 })
})
