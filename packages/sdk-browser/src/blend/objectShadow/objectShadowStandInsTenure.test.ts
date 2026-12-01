// The stand-ins the blends bind where the translucent object shadows hold no table (`standIns`, `objectShadowSelf.ts`) are the device's
// tenure's: no pass writes them, so a session that bound them closes with nothing forgotten, the next session binds the same, and the
// tenure's end destroys them. Mutant: the stand-ins made on the session's handle (`oncePerDevice`, as before) — the close names them forgotten.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { deviceOwner } from '../../../../../tests/kit/fakeDevice/fakeWebgpuDevice.ts'
import { claimGpuDevice } from '../../gpu/core/deviceOwners.ts'
import { installGpuDeviceLedger } from '../../gpu/core/deviceLedger.ts'
import { holdDeviceTenure } from '../../gpu/core/deviceTenure.ts'
import { objectShadowReadResources } from './objectShadowSelf.ts'
import { setup } from './objectShadowPublish.fixture.ts'

installGpuGlobals()

const STAND_IN = /object shadow (packed )?stand-in/

test("a session that bound the object shadows' stand-ins forgets nothing at its close; the tenure's end destroys them", () => {
  const gpu = fakeDevice()
  const world = holdDeviceTenure(gpu.device)
  // A view that asks no table (no light takes a shadow): the blends bind the stand-ins.
  const rt = Object.assign(setup('texture', 1).rt as object, {
    context: { shadowQuality: 0 },
  }) as Parameters<typeof objectShadowReadResources>[0]
  const first = claimGpuDevice(gpu.device, deviceOwner())
  const ledger = installGpuDeviceLedger(first.device)
  const made = objectShadowReadResources(rt, first.device)
  assert.ok(made?.atlas && made.packed, 'the stand-ins of a read that samples the atlas')
  assert.deepEqual(ledger.sweep(), [], 'nothing forgotten at the close')
  first.release()
  const second = claimGpuDevice(gpu.device, deviceOwner())
  assert.equal(
    objectShadowReadResources(rt, second.device),
    made,
    'the next session binds the same',
  )
  second.release()
  assert.equal(gpu.destroyed.filter(({ label }) => STAND_IN.test(label ?? '')).length, 0)
  world()
  assert.equal(
    gpu.destroyed.filter(({ label }) => STAND_IN.test(label ?? '')).length,
    2,
    'both destroyed at the tenure’s end',
  )
})
