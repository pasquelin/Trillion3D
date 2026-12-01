// The stand-ins the scene trace's any-hit test binds until the lighting names the colour atlas (`sceneMaskNone`) are the device's tenure's: no
// pass writes them, so a session that bound them closes with nothing forgotten, the next session binds the same, and the tenure's end destroys them.
// Mutant: the stand-ins made on the session's handle (`oncePerDevice`, as before) — the close names its six textures and buffers forgotten.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { deviceOwner } from '../../../../../../tests/kit/fakeDevice/fakeWebgpuDevice.ts'
import { claimGpuDevice } from '../../../gpu/core/deviceOwners.ts'
import { installGpuDeviceLedger } from '../../../gpu/core/deviceLedger.ts'
import { holdDeviceTenure } from '../../../gpu/core/deviceTenure.ts'
import { sceneMaskNone } from './sceneMaskNone.ts'

installGpuGlobals()

const NONE = /scene mask none/

test("a session that bound the any-hit test's stand-ins forgets nothing at its close; the tenure's end destroys them", () => {
  const gpu = fakeDevice()
  const world = holdDeviceTenure(gpu.device)
  const first = claimGpuDevice(gpu.device, deviceOwner())
  const ledger = installGpuDeviceLedger(first.device)
  const made = sceneMaskNone(first.device)
  assert.deepEqual(ledger.sweep(), [], 'nothing forgotten at the close')
  first.release()
  const second = claimGpuDevice(gpu.device, deviceOwner())
  assert.equal(sceneMaskNone(second.device), made, 'the next session binds the same stand-ins')
  second.release()
  assert.equal(gpu.destroyed.filter(({ label }) => NONE.test(label ?? '')).length, 0)
  world()
  assert.equal(
    gpu.destroyed.filter(({ label }) => NONE.test(label ?? '')).length,
    6,
    'every texture and buffer destroyed at the tenure’s end',
  )
})
