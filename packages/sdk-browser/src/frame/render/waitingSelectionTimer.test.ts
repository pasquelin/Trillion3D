// The waiting selection against the timer image: when the roots part reached the queue and what closes or cancels it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { onSettled } from '../../gpu/core/frameRetire.ts'
import { dispatchWaitingSelection } from './gpuCutStream.ts'
import { createImagePart, submitPart } from './encoder.ts'
import {
  installOpenImageTiming,
  resetRun,
  waiting,
  waitingCutThrowingAfterRoots,
} from './waitingSelection.fixture.ts'

test('a send whose submit threw is settled by the submit alone: its timer image is cancelled once, not abandoned again', () => {
  const settled: boolean[] = []
  let releases = 0
  const f = waiting(
    (encoder) => {
      onSettled(encoder, () => void releases++)
      return (submitted: boolean) => void settled.push(submitted)
    },
    () => ({}),
  )
  ;(f.device.queue as unknown as { submit: () => void }).submit = () => {
    throw new Error('refused')
  }
  const cancels: string[] = []
  ;(f.rt.timing as { gpuTiming: unknown }).gpuTiming = {
    isSampled: () => true,
    markSubmitted: () => undefined,
    hasSubmittedPart: () => false,
    cancelUnsubmitted: () => void cancels.push('cancel'),
    cancelUnused: () => undefined,
    createEncoder: () => f.device.createCommandEncoder(),
    submitted: () => undefined,
  }
  assert.equal(dispatchWaitingSelection(f.rt), false)
  assert.deepEqual(f.failures, ['gpu-selection-dispatch-failed'])
  assert.deepEqual(settled, [false])
  assert.equal(releases, 1)
  assert.deepEqual(cancels, ['cancel'])
})

test('a cut with nothing to send closes the timer image when the roots part reached the queue, and cancels it as unused when no part did', () => {
  for (const rootsPart of [true, false]) {
    const calls: string[] = []
    let reached = false
    const f = waiting(
      () => {
        if (rootsPart) submitPart(f.rt, f.device, createImagePart(f.rt, f.device))
        return undefined
      },
      () => ({}),
    )
    resetRun(f.rt)
    ;(f.rt.timing as { gpuTiming?: unknown }).gpuTiming = {
      createEncoder: (_frame: number, label?: string) => f.device.createCommandEncoder({ label }),
      isSampled: () => true,
      markSubmitted: () => void (reached = true),
      hasSubmittedPart: () => reached,
      submitted: () => void calls.push('closed'),
      cancelUnsubmitted: () => void calls.push('cancelled'),
      cancelUnused: () => void calls.push('unused'),
    }
    assert.equal(dispatchWaitingSelection(f.rt), true)
    assert.deepEqual(calls, [rootsPart ? 'closed' : 'unused'])
  }
})

test('a selection send the queue did not take closes the image the roots part reached and says it did not run, without a failure reported', () => {
  for (const rootsPart of [true, false]) {
    const calls: string[] = []
    let reached = false
    // The timer image is open until cancelled, as the real one.
    let open = false
    const settled: boolean[] = []
    const f = waiting(
      () => {
        if (rootsPart) submitPart(f.rt, f.device, createImagePart(f.rt, f.device))
        // From here the queue takes nothing.
        ;(f.device.queue as unknown as { submit: () => void }).submit = () => undefined
        return (submitted: boolean) => void settled.push(submitted)
      },
      () => ({}),
    )
    resetRun(f.rt)
    ;(f.rt.timing as { gpuTiming?: unknown }).gpuTiming = {
      createEncoder: (_frame: number, label?: string) => (
        (open = true),
        f.device.createCommandEncoder({ label })
      ),
      isSampled: () => open,
      markSubmitted: () => void (reached = true),
      hasSubmittedPart: () => reached,
      submitted: () => void calls.push('closed'),
      cancelUnsubmitted: () => void ((open = false), calls.push('cancelled')),
      unreachedPart: () => void calls.push('unreached'),
      cancelUnused: () => undefined,
    }
    assert.equal(dispatchWaitingSelection(f.rt), false)
    assert.deepEqual(settled, [false])
    assert.deepEqual(calls, rootsPart ? ['unreached', 'closed'] : ['cancelled'])
    assert.deepEqual(f.failures, [])
  }
})

test('a cut that throws after the roots part reached the queue lets go of the cut part and closes the image with the roots', () => {
  const calls: string[] = []
  const f = waitingCutThrowingAfterRoots()
  installOpenImageTiming(f, calls)
  assert.equal(dispatchWaitingSelection(f.rt), false)
  assert.deepEqual(f.failures, ['gpu-selection-dispatch-failed'])
  assert.deepEqual(calls, ['unreached', 'closed'])
})
