// `submitPart` and the frame encoder against the GPU timer: which parts reach the queue and what becomes of the timer image.
import test from 'node:test'
import assert from 'node:assert/strict'
import { dropSubmitted, isSettledEncoder } from '../../gpu/core/frameRetire.ts'
import {
  abandonFrameEncoder,
  createImagePart,
  openFrameEncoder,
  submitColorCopy,
  submitPart,
  withRenderEncoder,
} from './encoder.ts'
import { installGpuDeviceLedger } from '../../gpu/core/deviceLedger.ts'
import { makerDevice, stubEncoder, submitting } from './encoder.fixture.ts'

test('an encoder made with a label carries it', () => {
  const labels: unknown[] = []
  const device = {
    createCommandEncoder: (descriptor?: GPUObjectDescriptorBase) => {
      labels.push(descriptor?.label)
      return stubEncoder()
    },
  } as unknown as GPUDevice
  const part = createImagePart(submitting(device), device, false, 'Trillion3D roots')
  assert.deepEqual(labels, ['Trillion3D roots'])
  dropSubmitted(part)
})

test('an encoder withRenderEncoder made and left unsubmitted cancels its timer image', () => {
  const device = makerDevice('takes')
  const rt = submitting(device)
  let cancelled = 0
  ;(rt.timing as { gpuTiming: unknown }).gpuTiming = {
    cancelUnsubmitted: () => void cancelled++,
    markSubmitted: () => undefined,
    hasSubmittedPart: () => false,
    isSampled: () => true,
    createEncoder: () => device.createCommandEncoder(),
  }
  withRenderEncoder(rt, device, () => undefined)
  assert.equal(cancelled, 1)
})

test('a readback that throws after the queue took the frame leaves its encoder released and its selection settled as sent', () => {
  const device = makerDevice('takes')
  const rt = submitting(device)
  const settled: boolean[] = []
  const frame = openFrameEncoder(rt, device)
  rt.timing.frameSelection = (submitted: boolean) => void settled.push(submitted)
  ;(rt.lights as { tiles?: unknown }).tiles = {
    submitted: () => {
      throw new Error('readback failed')
    },
  }
  assert.throws(() => submitColorCopy(rt, device, frame, 1, 1, true), /readback failed/)
  assert.equal(rt.timing.frameEncoder, undefined)
  assert.deepEqual(settled, [true])
})

test('a part the queue took marks its timer image; a refused one cancels it only while no part reached the queue', () => {
  let marked = 0
  let cancelled = 0
  let unreached = 0
  let reached = false
  const rt = submitting(makerDevice('takes'))
  const timed = (part: GPUCommandEncoder) => {
    ;(rt.timing as { gpuTiming?: unknown }).gpuTiming = {
      isSampled: (encoder: GPUCommandEncoder) => encoder === part,
      markSubmitted: () => void marked++,
      hasSubmittedPart: () => reached,
      cancelUnsubmitted: () => cancelled++,
      unreachedPart: () => void unreached++,
      submitted: () => undefined,
    }
    return part
  }
  const takes = makerDevice('takes')
  const refuses = makerDevice('refuses')
  assert.equal(submitPart(rt, takes, timed(stubEncoder())), true)
  assert.deepEqual([marked, cancelled], [1, 0])
  assert.equal(submitPart(rt, refuses, timed(stubEncoder())), false)
  assert.deepEqual([marked, cancelled], [1, 1])
  reached = true
  assert.equal(submitPart(rt, refuses, timed(stubEncoder())), false)
  assert.deepEqual(
    [marked, cancelled, unreached],
    [1, 1, 1],
    'the refused part leaves the image the other part reached',
  )
})

test('a device the ledger refused: submitPart says not taken and never throws; the frame submit throws it as before', () => {
  const refusal = new Error('ledger refused')
  const device = Object.assign(makerDevice('takes'), {
    createTexture: () => undefined,
    createBuffer: () => undefined,
  })
  installGpuDeviceLedger(device as never, { base: { refusal } as never })
  let cancelled = 0
  const part = stubEncoder()
  const rt = submitting(device)
  ;(rt.timing as { gpuTiming?: unknown }).gpuTiming = {
    isSampled: () => true,
    markSubmitted: () => undefined,
    hasSubmittedPart: () => false,
    cancelUnsubmitted: () => cancelled++,
    submitted: () => undefined,
  }
  assert.equal(submitPart(rt, device, part), false)
  assert.equal(cancelled, 1)
  assert.throws(() => submitColorCopy(rt, device, stubEncoder(), 1, 1, true), /ledger refused/)
})

test('a throw while the image is presented drops the encoder and the frame’s selection settles as not sent', () => {
  const device = makerDevice('takes')
  const rt = submitting(device)
  const settled: boolean[] = []
  const frame = openFrameEncoder(rt, device)
  rt.timing.frameSelection = (submitted: boolean) => void settled.push(submitted)
  ;(rt.vis as { textures?: unknown }).textures = {
    publishRequests: () => {
      throw new Error('publish failed')
    },
  }
  ;(rt.gpu as { feedbackView?: unknown }).feedbackView = {}
  assert.throws(() => submitColorCopy(rt, device, frame, 1, 1, true), /publish failed/)
  assert.equal(isSettledEncoder(frame), true)
  assert.equal(rt.timing.frameEncoder, undefined)
  assert.deepEqual(settled, [false])
})

test('abandoning the frame encoder after a roots part reached the queue closes the image with it, and cancels it when none did', () => {
  for (const rootsPart of [true, false]) {
    const device = makerDevice('takes')
    const rt = submitting(device)
    const calls: string[] = []
    let reached = false
    let open = false
    ;(rt.timing as { gpuTiming: unknown }).gpuTiming = {
      createEncoder: () => ((open = true), device.createCommandEncoder()),
      isSampled: () => open,
      markSubmitted: () => void (reached = true),
      hasSubmittedPart: () => reached,
      unreachedPart: () => void calls.push('unreached'),
      cancelUnsubmitted: () => void ((open = false), calls.push('cancelled')),
      submitted: () => void calls.push('closed'),
    }
    Object.assign(rt.gpu, { targetSize: [1, 1] })
    Object.assign(rt.run, { gate: { cam: { eye: [0, 0, 0] } } })
    Object.assign(rt.views.active, { scale: { drawn: 1, steered: true } })
    Object.assign(rt.views.main, { scale: { paced: false } })
    openFrameEncoder(rt, device)
    if (rootsPart) submitPart(rt, device, createImagePart(rt, device))
    abandonFrameEncoder(rt)
    assert.deepEqual(calls, rootsPart ? ['unreached', 'closed'] : ['cancelled'])
  }
})
