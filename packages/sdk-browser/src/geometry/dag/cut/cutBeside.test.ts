// The bytes a growth makes beside the cut's tables count on the device's ledger of the cut from
// their making (`CutHeld.beside`, `admitBeside`); a table refused takes its bytes off at once
// (`release`), never at the end of the growth that refused it, which may make the next ones meanwhile.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDeviceCore.ts'
import { admitBeside, type CutHeld } from './cutBuffers.ts'

test('a table refused beside the cut’s takes its bytes off those held beside them at once', () => {
  const { device } = fakeDevice()
  const cut: CutHeld = {
    ...{ buffers: [], textures: [], device, admit: () => {} },
    ...{ share: 1 << 20, beside: { bytes: 0 } },
  }
  const made = (bytes: number) => () => device.createBuffer({ size: bytes, usage: 128 })
  const kept = admitBeside<GPUBuffer>(cut, 0)
  kept.admit({ label: 'Trillion3D DAG kept', bytes: 256 }, made(256))
  const refused = admitBeside<GPUBuffer>(cut, 0, 256)
  refused.admit({ label: 'Trillion3D DAG refused', bytes: 512 }, made(512))
  assert.equal(cut.beside!.bytes, 768, 'both held beside while made')
  refused.release()
  assert.equal(cut.beside!.bytes, 256, 'the refused one let go at once')
})
