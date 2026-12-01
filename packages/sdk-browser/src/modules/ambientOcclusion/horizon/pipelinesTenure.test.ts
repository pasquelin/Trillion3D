// The stand-ins the horizon search binds where a pass reads no history or no vectors (`horizonStandIns`) are the device's tenure's:
// no pass writes them, so a session that made the search's programs closes with nothing forgotten, the next session binds the same,
// and the tenure's end destroys them. Mutant: the stand-ins made with the programs on the session's handle (`oncePerDevice`, as before)
// — the close names them forgotten.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { deviceOwner } from '../../../../../../tests/kit/fakeDevice/fakeWebgpuDevice.ts'
import { claimGpuDevice } from '../../../gpu/core/deviceOwners.ts'
import { installGpuDeviceLedger } from '../../../gpu/core/deviceLedger.ts'
import { holdDeviceTenure } from '../../../gpu/core/deviceTenure.ts'
import { horizonPrograms } from './pipelines.ts'

installGpuGlobals()

const STAND_IN = /horizon no (history|vectors)/

test("a session that made the horizon search's programs forgets nothing at its close; the tenure's end destroys its stand-ins", () => {
  const gpu = fakeDevice()
  const world = holdDeviceTenure(gpu.device)
  const first = claimGpuDevice(gpu.device, deviceOwner())
  const ledger = installGpuDeviceLedger(first.device)
  const made = horizonPrograms(first.device)
  assert.deepEqual(ledger.sweep(), [], 'nothing forgotten at the close')
  first.release()
  const second = claimGpuDevice(gpu.device, deviceOwner())
  const next = horizonPrograms(second.device)
  assert.equal(next.noHistory, made.noHistory, 'the next session binds the same history stand-in')
  assert.equal(next.noVectors, made.noVectors, 'and the same vectors stand-in')
  second.release()
  assert.equal(gpu.destroyed.filter(({ label }) => STAND_IN.test(label ?? '')).length, 0)
  world()
  assert.equal(
    gpu.destroyed.filter(({ label }) => STAND_IN.test(label ?? '')).length,
    2,
    'both destroyed at the tenure’s end',
  )
})
