// `submitColorCopy` (lot 3): the frame encoder and the encode paths: what leaves the frame, what is dropped, what stays open.
import test from 'node:test'
import assert from 'node:assert/strict'
import { isSettledEncoder, onSettled } from '../../gpu/core/frameRetire.ts'
import {
  abandonFrameEncoder,
  abandonPart,
  createImagePart,
  openFrameEncoder,
  submitColorCopy,
  submitPart,
  withRenderEncoder,
} from './encoder.ts'
import { makerDevice, nothingOpen, stubEncoder, submitting } from './encoder.fixture.ts'

test('the frame encoder the queue refused or whose submit threw leaves the frame, and its selection settles as not submitted', () => {
  const refusing = { queue: { submits: 3, submit: () => undefined } } as unknown as GPUDevice
  const throwing = {
    queue: {
      submits: 0,
      submit: () => {
        throw new Error('refused')
      },
    },
  } as unknown as GPUDevice
  for (const device of [refusing, throwing]) {
    const frame = stubEncoder()
    const rt = submitting(device)
    const settled: boolean[] = []
    rt.timing.frameEncoder = frame
    rt.timing.frameSelection = (submitted: boolean) => void settled.push(submitted)
    try {
      submitColorCopy(rt, device, frame, 1, 1, true)
    } catch {
      // The throwing queue rethrows its error: the frame is cleaned in the same finally.
    }
    assert.equal(rt.timing.frameEncoder, undefined)
    assert.equal(rt.timing.frameSelection, undefined)
    assert.deepEqual(settled, [false])
  }
})

test('the frame encoder the queue took leaves the frame and its selection settles as submitted', () => {
  const queue = { submits: 0, submit: () => void queue.submits++ }
  const device = { queue } as unknown as GPUDevice
  const rt = submitting(device)
  const frame = stubEncoder()
  const settled: boolean[] = []
  rt.timing.frameEncoder = frame
  rt.timing.frameSelection = (submitted: boolean) => void settled.push(submitted)
  submitColorCopy(rt, device, frame, 1, 1, true)
  assert.equal(rt.timing.frameEncoder, undefined)
  assert.deepEqual(settled, [true])
})

test('a throwing submit of a timed part beside the frame cancels its timer image', () => {
  const device = {
    queue: {
      submits: 0,
      submit: () => {
        throw new Error('refused')
      },
    },
  } as unknown as GPUDevice
  const timed = stubEncoder()
  let cancelled = 0
  const rt = submitting(device)
  ;(rt.timing as { gpuTiming?: unknown }).gpuTiming = {
    isSampled: (encoder: GPUCommandEncoder) => encoder === timed,
    cancelUnsubmitted: () => cancelled++,
    markSubmitted: () => undefined,
    hasSubmittedPart: () => false,
    submitted: () => undefined,
  }
  assert.throws(() => submitColorCopy(rt, device, timed, 1, 1, true), /refused/)
  assert.equal(cancelled, 1)
})

test('a throw at encode leaves no open encoder, whichever path made it', () => {
  // withRenderEncoder, an encoder of its own and the frame's.
  let device = makerDevice('takes')
  assert.throws(
    () =>
      withRenderEncoder(submitting(device), device, () => {
        throw new Error('encode failed')
      }),
    /encode failed/,
  )
  assert.equal(nothingOpen(device), true)
  device = makerDevice('takes')
  let rt = submitting(device)
  openFrameEncoder(rt, device)
  assert.throws(
    () =>
      withRenderEncoder(rt, device, () => {
        throw new Error('encode failed')
      }),
    /encode failed/,
  )
  abandonFrameEncoder(rt)
  assert.equal(nothingOpen(device), true)
  // The frame encoder opened and abandoned.
  device = makerDevice('takes')
  rt = submitting(device)
  openFrameEncoder(rt, device)
  abandonFrameEncoder(rt)
  assert.equal(nothingOpen(device), true)
})

test('an encoder withRenderEncoder made and its encode left unsubmitted is dropped, the frame’s own is left to its owner', () => {
  let device = makerDevice('takes')
  withRenderEncoder(submitting(device), device, () => undefined)
  assert.equal(nothingOpen(device), true)
  device = makerDevice('takes')
  const rt = submitting(device)
  openFrameEncoder(rt, device)
  withRenderEncoder(rt, device, () => undefined)
  assert.equal(nothingOpen(device), false)
  abandonFrameEncoder(rt)
  assert.equal(nothingOpen(device), true)
})

test('a part submitted, refused by the queue or whose submit threw, and a part abandoned, leave no open encoder', () => {
  for (const queue of ['takes', 'refuses', 'throws'] as const) {
    const device = makerDevice(queue)
    const rt = submitting(device)
    const part = createImagePart(rt, device)
    try {
      submitPart(rt, device, part)
    } catch {
      // The throwing queue rethrows its error: the part is settled in the same finally.
    }
    assert.equal(nothingOpen(device), true, queue)
  }
  const device = makerDevice('takes')
  const rt = submitting(device)
  const part = createImagePart(rt, device)
  assert.equal(nothingOpen(device), false)
  abandonPart(rt, part)
  assert.equal(nothingOpen(device), true)
})

test('a part already settled is refused with a diagnostic and submits nothing', () => {
  const device = makerDevice('takes')
  const rt = submitting(device)
  const queue = device.queue as unknown as { submits: number }
  const failures: string[] = []
  ;(rt.diag as { diagnosticFailure: unknown }).diagnosticFailure = (code: string) =>
    failures.push(code)
  const part = createImagePart(rt, device)
  assert.equal(submitPart(rt, device, part), true)
  assert.equal(submitPart(rt, device, part), false)
  assert.deepEqual(failures, ['gpu-settled-submit-failed'])
  assert.equal(queue.submits, 1)
})

test('a throw at encode leaves the frame’s own encoder open for its owner, not dropped by withRenderEncoder', () => {
  const device = makerDevice('takes')
  const rt = submitting(device)
  const frame = openFrameEncoder(rt, device)
  assert.throws(
    () =>
      withRenderEncoder(rt, device, () => {
        throw new Error('encode failed')
      }),
    /encode failed/,
  )
  assert.equal(rt.timing.frameEncoder, frame)
  assert.equal(isSettledEncoder(frame), false)
  abandonFrameEncoder(rt)
  assert.equal(isSettledEncoder(frame), true)
})

test('abandoning the frame encoder settles the selection and cancels the timer whatever a release threw, the first error winning', () => {
  const device = makerDevice('takes')
  const rt = submitting(device)
  const settled: boolean[] = []
  let cancelled = 0
  ;(rt.timing as { gpuTiming: unknown }).gpuTiming = {
    cancelUnsubmitted: () => void cancelled++,
    markSubmitted: () => undefined,
    hasSubmittedPart: () => false,
    isSampled: () => true,
    createEncoder: () => device.createCommandEncoder(),
  }
  const frame = openFrameEncoder(rt, device)
  onSettled(frame, () => {
    throw new Error('first release')
  })
  rt.timing.frameSelection = (submitted: boolean) => void settled.push(submitted)
  assert.throws(() => abandonFrameEncoder(rt), /first release/)
  assert.deepEqual(settled, [false])
  assert.equal(cancelled, 1)
  assert.equal(isSettledEncoder(frame), true)
})

test('a part abandoned cancels its timer image though its release threw, and the release error is thrown', () => {
  const device = makerDevice('takes')
  const rt = submitting(device)
  let cancelled = 0
  const part = createImagePart(rt, device)
  ;(rt.timing as { gpuTiming: unknown }).gpuTiming = {
    cancelUnsubmitted: () => void cancelled++,
    markSubmitted: () => undefined,
    hasSubmittedPart: () => false,
    isSampled: () => true,
  }
  onSettled(part, () => {
    throw new Error('release failed')
  })
  assert.throws(() => abandonPart(rt, part), /release failed/)
  assert.equal(cancelled, 1)
})
