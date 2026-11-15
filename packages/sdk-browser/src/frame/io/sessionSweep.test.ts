// A session's close sweeps its handle (`sweepSession`): what its holders keep between uses goes as
// what the sweep is there for, said nowhere; what its teardown forgot goes too, a failure said by
// label and bytes on the session's diagnostic and tallied on the device's ledger.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { installGpuDeviceLedger } from '../../gpu/core/deviceLedger.ts'
import { namesNoSession, sessionHandle } from '../../gpu/core/sessionHandle.ts'
import { heldBuffers } from '../../gpu/core/heldBuffers.ts'
import { sweepSession, TEARDOWN_FORGOT } from './sessionSweep.ts'
import type { PagesSession } from '../backend/backendApi.ts'
import type { EngineDiagnostic } from '../../diagnostic/events/types.ts'

installGpuGlobals()

/** A session's handle on a kit's device, its ledger over the device's, as a backend opens one. */
function session() {
  const gpu = fakeDevice()
  const base = installGpuDeviceLedger(gpu.device, { counts: namesNoSession })
  const handle = sessionHandle(gpu.device, '@t3d:5')
  installGpuDeviceLedger(handle.device, { base })
  const heard: EngineDiagnostic[] = []
  const close = () =>
    sweepSession({ claim: { device: handle.device } } as unknown as PagesSession, (said) =>
      heard.push(said),
    )
  return { gpu, base, device: handle.device, heard, close }
}

const USAGE = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST

test("a close frees what holders keep between uses, saying nothing, and says what the teardown forgot, by label and bytes, on the device's ledger too", () => {
  const { gpu, base, device, heard, close } = session()
  heldBuffers().grow(device, 'held between uses', 64, USAGE)
  device.createBuffer({ label: 'forgotten', size: 32, usage: USAGE })
  close()
  assert.deepEqual(
    heard.map(({ phase, context }) => [phase, context.count, context.bytes, context.byLabel]),
    [[TEARDOWN_FORGOT, 1, 32, { forgotten: 32 }]],
  )
  assert.deepEqual([...base.forgotten], [['forgotten', 32]], "tallied on the device's ledger")
  assert.equal(gpu.destroyed.length, 2, 'both destroyed')
})

// A buffer lent by a hold is its taker's until given back: given back, it sits in the hold, held by
// design; one never given back is the taker's leak, which the sweep names (`heldBuffers.test.ts`).
test('a close whose teardown let go of all it made says nothing', () => {
  const { base, device, heard, close } = session()
  const hold = heldBuffers()
  hold.give(device, 'lent', hold.take(device, 'lent', 16, USAGE))
  device.createBuffer({ label: 'given back', size: 8, usage: USAGE }).destroy()
  close()
  assert.deepEqual(heard, [])
  assert.deepEqual([...base.forgotten], [])
})

test('what the teardown forgot is said by its own label, whatever the label: one an object holds by name too', () => {
  const { device, heard, close } = session()
  device.createBuffer({ label: 'constructor', size: 32, usage: USAGE })
  device.createBuffer({ label: 'constructor', size: 16, usage: USAGE })
  close()
  assert.deepEqual(
    heard.map(({ context }) => context.byLabel),
    [{ constructor: 48 }],
  )
})
