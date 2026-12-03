// The bounding sphere the occlusion's scatter and the meshes' trace draw (`boundingSphere`, `sphere.ts`) is the device's tenure's: a session
// that made the meshes' trace's programs (`startMeshGridPrograms`, at its preparation) and closed with no teardown — a preparation that failed
// tears nothing down — leaves its ledger nothing forgotten; the next session draws the same buffers; the tenure's end destroys them.
// Mutant: the sphere made on the session's handle (`oncePerDevice`, as before) — the close names its two buffers forgotten.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { deviceOwner } from '../../../../../../tests/kit/fakeDevice/fakeWebgpuDevice.ts'
import { claimGpuDevice } from '../../../gpu/core/deviceOwners.ts'
import { installGpuDeviceLedger } from '../../../gpu/core/deviceLedger.ts'
import { holdDeviceTenure } from '../../../gpu/core/deviceTenure.ts'
import { startMeshGridPrograms } from '../../rays/meshTrace/gridPasses.ts'
import { boundingSphere } from './sphere.ts'

installGpuGlobals()

const SPHERE = /sphere (vertices|indices)/

test("a session that made the meshes' trace's programs and closed without a teardown forgets nothing; the tenure's end destroys the sphere", () => {
  const gpu = fakeDevice()
  const world = holdDeviceTenure(gpu.device)
  const first = claimGpuDevice(gpu.device, deviceOwner())
  const ledger = installGpuDeviceLedger(first.device)
  startMeshGridPrograms(first.device)
  const made = boundingSphere(first.device)
  assert.deepEqual(ledger.sweep(), [], 'nothing forgotten at the close')
  first.release()
  const second = claimGpuDevice(gpu.device, deviceOwner())
  assert.equal(boundingSphere(second.device), made, 'the next session draws the same buffers')
  second.release()
  assert.equal(gpu.destroyed.filter(({ label }) => SPHERE.test(label ?? '')).length, 0)
  world()
  assert.equal(
    gpu.destroyed.filter(({ label }) => SPHERE.test(label ?? '')).length,
    2,
    'both destroyed at the tenure’s end',
  )
})
