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
import {
  cancellingTimer,
  makerDevice,
  nothingOpen,
  stubEncoder,
  submitting,
} from './encoder.fixture.ts'

/** A queue that refuses what it is given, and one whose submit throws. */
const refusing = { queue: { submits: 3, submit: () => undefined } } as unknown as GPUDevice
const throwing = {
  queue: {
    submits: 0,
    submit: () => {
      throw new Error('refused')
    },
  },
} as unknown as GPUDevice

/** A frame encoder on a runtime submitting to `device`, its selection recording how it settled. */
function framed(device: GPUDevice) {
  const rt = submitting(device)
  const frame = stubEncoder()
  const settled: boolean[] = []
  rt.timing.frameEncoder = frame
  rt.timing.frameSelection = (submitted: boolean) => void settled.push(submitted)
  return { rt, frame, settled }
}

test('the frame encoder the queue refused or whose submit threw leaves the frame, and its selection settles as not submitted', () => {
  for (const device of [refusing, throwing]) {
    const { rt, frame, settled } = framed(device)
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
  const { rt, frame, settled } = framed(device)
  submitColorCopy(rt, device, frame, 1, 1, true)
  assert.equal(rt.timing.frameEncoder, undefined)
  assert.deepEqual(settled, [true])
})

test('a timed part beside the frame that the queue refused or whose submit threw cancels its timer image; an untimed one cancels nothing', () => {
  for (const device of [refusing, throwing]) {
    const timed = stubEncoder()
    const plain = stubEncoder()
    const rt = submitting(device)
    const timer = cancellingTimer(rt, {
      isSampled: (encoder: GPUCommandEncoder) => encoder === timed,
      submitted: () => undefined,
    })
    const submit = (encoder: GPUCommandEncoder) => {
      try {
        submitColorCopy(rt, device, encoder, 1, 1, true)
        return 'returned'
      } catch (error) {
        return (error as Error).message
      }
    }
    const failed = device === throwing ? 'refused' : 'returned'
    assert.equal(submit(plain), failed)
    assert.equal(timer.cancelled, 0)
    assert.equal(submit(timed), failed)
    assert.equal(timer.cancelled, 1)
  }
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
  const timer = cancellingTimer(rt, { createEncoder: () => device.createCommandEncoder() })
  const frame = openFrameEncoder(rt, device)
  onSettled(frame, () => {
    throw new Error('first release')
  })
  rt.timing.frameSelection = (submitted: boolean) => void settled.push(submitted)
  assert.throws(() => abandonFrameEncoder(rt), /first release/)
  assert.deepEqual(settled, [false])
  assert.equal(timer.cancelled, 1)
  assert.equal(isSettledEncoder(frame), true)
})

test('a part abandoned cancels its timer image though its release threw, and the release error is thrown', () => {
  const device = makerDevice('takes')
  const rt = submitting(device)
  const part = createImagePart(rt, device)
  const timer = cancellingTimer(rt)
  onSettled(part, () => {
    throw new Error('release failed')
  })
  assert.throws(() => abandonPart(rt, part), /release failed/)
  assert.equal(timer.cancelled, 1)
})
