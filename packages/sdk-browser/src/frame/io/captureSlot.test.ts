// An engine capture due while another holds the capture slot — one drawing aside, a
// `capture.surface` result the page keeps — waits for it, and the slot let go draws the views once
// (`captureDue`), whose look starts it: a still view never waits on a camera move for it. Let go
// with none waiting, or held again, it asks nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { tellingGate } from '../../lighting/deferred/gatedDevice.fixture.ts'
import { createWebgpuCaptureState } from '../backend/state/capture.ts'
import { captureSlotFree, captureSlotFreed } from './captureSlot.ts'

/** A runtime's capture state and a gate that writes down the causes it is asked. */
function slot() {
  const gate = tellingGate()
  const rt = { capture: createWebgpuCaptureState(), run: { gate } }
  return { rt, asked: gate.told }
}

test('a capture due while a surface capture is kept waits; its release draws the views once, then nothing', () => {
  const { rt, asked } = slot()
  assert.equal(captureSlotFree(rt), true, 'free: it starts')
  captureSlotFreed(rt)
  assert.deepEqual(asked, [], 'none waited: nothing asked')
  rt.capture.surfaceCapture = {} as never
  assert.equal(captureSlotFree(rt), false, 'held: it waits')
  captureSlotFreed(rt)
  assert.deepEqual(asked, [], 'still held: nothing asked')
  rt.capture.surfaceCapture = undefined
  captureSlotFreed(rt)
  assert.deepEqual(asked, [CAUSE.captureDue], 'let go: the views drawn once')
  captureSlotFreed(rt)
  assert.deepEqual(asked, [CAUSE.captureDue], 'once: no loop')
})

test('a capture due while another draws aside waits; the end of that capture draws the views once', () => {
  const { rt, asked } = slot()
  rt.capture.capturing = true
  assert.equal(captureSlotFree(rt), false)
  rt.capture.capturing = false
  captureSlotFreed(rt)
  assert.deepEqual(asked, [CAUSE.captureDue])
  assert.equal(captureSlotFree(rt), true, 'its look finds the slot free')
})
