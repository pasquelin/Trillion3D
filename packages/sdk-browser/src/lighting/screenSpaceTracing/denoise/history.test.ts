// A signal's history carried from one image to the next (`encodeAccumulation`) moves only once the
// image that wrote it is submitted (`commitOnSubmit`), counted in the view’s images drawn (`viewImages`,
// `DenoiseRun.frame`): an image encoded then dropped — asked and not drawn — leaves the history the
// image before wrote, and its retry, the same image, reads that history, in the turn it was written
// in, never the one the dropped image would have written.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDeviceCore.ts'
import { commitSubmitted, dropSubmitted } from '../../../gpu/core/frameRetire.ts'
import {
  createDenoiseMeta,
  createDenoiseSignal,
  encodeDenoise,
  encodeDenoiseKeep,
  type DenoiseRun,
} from './frame.ts'
import type { ScreenSpaceInputs } from '../frame.ts'
import { denoiseRun } from '../stage.ts'
import { noiseClock } from '../../../frame/revisions.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'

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
  /** Image `image`'s surface kept, as the trace's stage keeps it beside the denoise. */
  const keep = (image: number) => {
    const encoder = device.createCommandEncoder()
    encodeDenoiseKeep(device, encoder, meta, inputs, view(), image, SIZE, SIZE)
    return encoder
  }
  return { signal, meta, encode, keep }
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

// The surface kept beside the history (`encodeDenoiseKeep`) moves alike, at its encoder's submit
// alone: the image before's stands across a dropped image, and its retry keeps its own.
test('the kept surface moves at its image’s submit alone: a dropped image keeps the one before', () => {
  const { meta, keep } = denoiser()
  commitSubmitted(keep(10))
  const kept = { keptFrame: meta.keptFrame, slot: meta.slot }
  assert.equal(kept.keptFrame, 10)
  dropSubmitted(keep(11))
  assert.deepEqual({ keptFrame: meta.keptFrame, slot: meta.slot }, kept, 'nothing kept')
  commitSubmitted(keep(11))
  assert.deepEqual([meta.keptFrame, meta.previousKept, meta.slot], [11, 10, 1 - kept.slot])
})

// Two images encoded before either is submitted: each submit commits what its own encoder wrote —
// its history's turn and image, its kept surface —, never the later one's.
test('each submit commits what its own encoder wrote, whatever was encoded after it', () => {
  const { signal, meta, encode, keep } = denoiser()
  const first = encode(10),
    second = encode(11)
  commitSubmitted(first)
  assert.deepEqual([signal.turn, signal.lastFrame], [1, 10], 'the history of image 10')
  commitSubmitted(second)
  assert.equal(signal.lastFrame, 11)
  const kept10 = keep(12),
    kept11 = keep(13)
  commitSubmitted(kept10)
  assert.equal(meta.keptFrame, 12, 'the surface of image 12')
  commitSubmitted(kept11)
  assert.deepEqual([meta.keptFrame, meta.previousKept], [13, 12])
})

// Mutant: the run numbered by the session's images (`run.images`), red — the images another view
// draws between two of this view's leave no image before, and its history starts again at each.
test('a view drawn beside another numbers its runs by its own images, and reads the history of the one before', () => {
  const { signal, encode } = denoiser()
  const noise = { ...noiseClock() }
  const rt = {
    run: { images: 10, gate: { hold: { noise } } },
    gpu: { reflection: { frame: {} } },
    context: {},
    lights: {},
  } as unknown as WebgpuPagesRuntime
  const run = () => denoiseRun(rt, 4, 0, true).frame
  commitSubmitted(encode(run()))
  // Another view draws the session's image 11 (`away`); this view's next is the session's 12.
  Object.assign(rt.run, { images: 12 })
  noise.away += 1
  assert.equal(run(), signal.lastFrame + 1, 'the image after the history’s, its own')
})
