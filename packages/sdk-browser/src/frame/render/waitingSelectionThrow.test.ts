// The waiting selection when the cut or its release throws: both ran, the failure is reported once, sample numbers stay distinct.
import test from 'node:test'
import assert from 'node:assert/strict'
import { dispatchWaitingSelection } from './gpuCutStream.ts'
import { createImagePart, submitPart } from './encoder.ts'
import {
  installOpenImageTiming,
  resetRun,
  waiting,
  waitingCutThrowingAfterRoots,
} from './waitingSelection.fixture.ts'

test('a selection send that throws inside the submit, after the roots part reached the queue, closes the image with the roots', () => {
  const calls: string[] = []
  const f = waiting(
    () => {
      submitPart(f.rt, f.device, createImagePart(f.rt, f.device))
      // From here the queue throws: the cut's own part is the one that fails.
      ;(f.device.queue as unknown as { submit: () => void }).submit = () => {
        throw new Error('refused')
      }
      return () => undefined
    },
    () => ({}),
  )
  resetRun(f.rt)
  installOpenImageTiming(f, calls, { closesOnSubmit: true })
  assert.equal(dispatchWaitingSelection(f.rt), false)
  assert.deepEqual(f.failures, ['gpu-selection-dispatch-failed'])
  assert.deepEqual(calls, ['unreached', 'closed'])
})

test('a cut that throws releases its part and closes the image though the part’s release threw: both ran, the failure is reported once', () => {
  const calls: string[] = []
  const f = waitingCutThrowingAfterRoots()
  installOpenImageTiming(f, calls, {
    unreachedPart: () => {
      calls.push('unreached')
      throw new Error('release failed')
    },
  })
  assert.equal(dispatchWaitingSelection(f.rt), false)
  assert.deepEqual(calls, ['unreached', 'closed'])
  assert.deepEqual(f.failures, ['gpu-selection-release-failed', 'gpu-selection-dispatch-failed'])
})

test('the waiting sends take distinct sample numbers, and a send the queue took answers true though a later step threw', () => {
  const numbers: number[] = []
  const f = waiting(
    () => () => undefined,
    () => ({}),
  )
  resetRun(f.rt, 7)
  let closing = (): void => undefined
  let open = false
  ;(f.rt.timing as { gpuTiming?: unknown }).gpuTiming = {
    createEncoder: () => ((open = true), f.device.createCommandEncoder()),
    isSampled: () => open,
    markSubmitted: () => undefined,
    hasSubmittedPart: () => true,
    submitted: (_: unknown, metadata: { submission: number }) => {
      open = false
      numbers.push(metadata.submission)
      closing()
    },
    cancelUnsubmitted: () => undefined,
    cancelUnused: () => undefined,
  }
  assert.equal(dispatchWaitingSelection(f.rt), true)
  assert.equal(dispatchWaitingSelection(f.rt), true)
  closing = () => {
    throw new Error('closing failed')
  }
  // The queue took the part; the closing threw after it: the send ran, the throw is reported.
  assert.equal(dispatchWaitingSelection(f.rt), true)
  assert.deepEqual(numbers, [1, 2, 3])
  assert.deepEqual(f.failures, ['gpu-selection-dispatch-failed'])
  assert.equal(f.rt.run.imageRevision, 7)
})
