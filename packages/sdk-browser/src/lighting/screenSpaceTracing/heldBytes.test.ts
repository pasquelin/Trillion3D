// What the screen-space traces keep of a view declares the bytes the device made for it — the
// targets (the indirect light's and the confusion's once made), a denoiser's signal and its kept
// surfaces —, so its retire whole (`retireDisposable`, a resize, the view's release) gives the
// ledger back exactly what it counts, where a wrapper of no bytes gave it none back.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuDeviceLedger } from '../../gpu/core/deviceLedger.ts'
import { createScreenSpaceTargets } from './frame.ts'
import { createDenoiseMeta, createDenoiseSignal } from './denoise/frame.ts'

test("the screen-space traces' targets and denoiser declare the bytes made for them", () => {
  installGpuGlobals()
  const { device } = fakeDevice()
  const ledger = installGpuDeviceLedger(device)
  const counted = () => ledger.bytes
  const targets = createScreenSpaceTargets(device, 64, 32, 2, true)
  assert.equal(targets.bytes, counted(), 'the targets as made')
  targets.indirectTargets()
  targets.confusionTarget()
  assert.equal(targets.bytes, counted(), 'the indirect light and the confusion once made')
  const before = counted()
  const signal = createDenoiseSignal(device, 'reflections', 64, 32, 2)
  signal.set('spatial')
  assert.equal(signal.bytes, counted() - before, "a signal's sets and parameters")
  const kept = counted()
  const meta = createDenoiseMeta(device, 64, 32)
  assert.equal(meta.bytes, counted() - kept, 'the kept surfaces')
})
