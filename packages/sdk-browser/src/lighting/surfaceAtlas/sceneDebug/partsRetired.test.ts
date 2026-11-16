// A debug view's part given back (`dispose(on)`, on the device the owner holds now) retires its own
// buffers and textures with the image that may still name them: the ledger counts their bytes given
// back at once, as it counts a buffer retired alone — where a dispose run whole later, wrapped in a
// resource of no bytes, gave the ledger none back —, and they go once no image may name them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuDeviceLedger } from '../../../gpu/core/deviceLedger.ts'
import { destroyRetired, openEncoder } from '../../../gpu/core/frameRetire.ts'
import { createCursorImprint } from './cursorImprint.ts'
import { createRadianceProbes } from './radianceProbes.ts'
import { createRadiosityProbes } from './radiosityProbes.ts'
import { createSceneVisualize } from './sceneVisualize.ts'

test("a debug view's parts given back are retired, their bytes given back to the ledger at once", () => {
  installGpuGlobals()
  const { device } = fakeDevice()
  const ledger = installGpuDeviceLedger(device, { limit: () => 1 << 30 })
  const parts = [
    createSceneVisualize(device),
    createRadianceProbes(device),
    createRadiosityProbes(device),
    createCursorImprint(device),
  ]
  const held = ledger.bytes
  assert.ok(held > 0, 'the parts hold buffers and textures')
  const room = ledger.room
  const encoder = openEncoder(device, () => device.createCommandEncoder())
  for (const part of parts) part.dispose(device)
  assert.equal(ledger.room - room, held, 'every byte given back to the room at once')
  assert.equal(ledger.bytes, held, 'still live while the image may name them')
  destroyRetired(device, encoder)
  assert.equal(ledger.bytes, 0, 'destroyed once no image may')
})

test("a part given back where the session holds no device is destroyed at once", () => {
  installGpuGlobals()
  const { device } = fakeDevice()
  const ledger = installGpuDeviceLedger(device)
  const part = createSceneVisualize(device)
  assert.ok(ledger.bytes > 0)
  part.dispose(undefined)
  assert.equal(ledger.bytes, 0)
})
