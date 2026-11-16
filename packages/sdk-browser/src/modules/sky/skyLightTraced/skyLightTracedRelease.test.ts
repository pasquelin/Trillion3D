// A view's ray-traced sky light let go retires its light, openness, directions and sky table each
// with the bytes the ledger knows of it: every byte given back to the room at once, destroyed once
// no image may name them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { installGpuDeviceLedger } from '../../../gpu/core/deviceLedger.ts'
import { destroyRetired, openEncoder } from '../../../gpu/core/frameRetire.ts'
import { createSkyTable } from '../../../lighting/skyTable/skyTable.ts'
import { releaseSkyLightTraced, skyLightTracedViewOf } from './skyLightTracedState.ts'

test("a view's ray-traced sky light is given back whole to the ledger at its release", () => {
  installGpuGlobals()
  const { device } = fakeDevice()
  const ledger = installGpuDeviceLedger(device, { limit: () => 1 << 26 })
  const rt = { gpu: {} } as unknown as WebgpuPagesRuntime
  const view = skyLightTracedViewOf(rt, device, 64, 32, 2, 1, false)
  view.table = createSkyTable(device, 16, 'Trillion3D sky light')
  const held = ledger.bytes
  assert.ok(held > 0, 'its textures, directions and table made')
  const room = ledger.room
  const encoder = openEncoder(device, () => device.createCommandEncoder())
  releaseSkyLightTraced(rt.gpu)
  assert.equal(ledger.room - room, held, 'every byte given back to the room at once')
  destroyRetired(device, encoder)
  assert.equal(ledger.bytes, 0, 'all destroyed once no image may name them')
})
