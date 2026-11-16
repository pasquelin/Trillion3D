// A view's ray-traced sky light let go retires its light, openness, directions and sky table each
// with the bytes the ledger knows of it: every byte given back to the room at once, destroyed once
// no image may name them; so does a sky table made again at a new side (`skyTableAt`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { installGpuDeviceLedger } from '../../../gpu/core/deviceLedger.ts'
import { destroyRetired, openEncoder } from '../../../gpu/core/frameRetire.ts'
import { createSkyTable } from '../../../lighting/skyTable/skyTable.ts'
import {
  releaseSkyLightTraced,
  skyLightTracedViewOf,
  skyTableAt,
} from './skyLightTracedState.ts'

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

test("a view's sky table made again at a new side gives the old one's bytes back at once", () => {
  installGpuGlobals()
  const { device } = fakeDevice()
  const ledger = installGpuDeviceLedger(device, { limit: () => 1 << 26 })
  const rt = { gpu: {} } as unknown as WebgpuPagesRuntime
  const view = skyLightTracedViewOf(rt, device, 64, 32, 2, 1, false)
  const before = ledger.bytes
  const first = skyTableAt(view, 16)
  const old = ledger.bytes - before
  assert.ok(old > 0, 'the first table made')
  view.tableWords = new Float32Array(8)
  assert.equal(skyTableAt(view, 16), first, 'the same side: the table held')
  const encoder = openEncoder(device, () => device.createCommandEncoder())
  const held = ledger.bytes,
    room = ledger.room
  assert.notEqual(skyTableAt(view, 32), first, 'made again')
  assert.equal(view.tableWords, undefined, 'built again from the cube')
  const made = ledger.bytes - held
  assert.equal(
    ledger.room - room,
    old - made,
    "the old table's bytes given back to the room at once",
  )
  destroyRetired(device, encoder)
  assert.equal(ledger.bytes, held + made - old, 'the old table destroyed once no image may name it')
})
