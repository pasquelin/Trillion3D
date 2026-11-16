// The translucent light volume's GPU work is given back whole after the image that may name it
// (`disposeTranslucentLightVolume`, `retireDisposable`): its dispose then destroys all of it at once —
// its textures and its list of ranks among them —, none retired a second time behind the next
// image, nor its bytes declared again.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  destroyAllRetired,
  destroyRetired,
  openEncoder,
  retireDisposable,
} from '../../gpu/core/frameRetire.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { installGpuDeviceLedger } from '../../gpu/core/deviceLedger.ts'
import { createTranslucencyResources } from './resources.ts'

test('the volume retired whole is destroyed whole once the image that named it settled, the next one open', () => {
  installGpuGlobals()
  const { device } = fakeDevice()
  const ledger = installGpuDeviceLedger(device, { limit: () => 1 << 30 })
  const before = ledger.bytes
  const resources = createTranslucencyResources(device, () => {})
  assert.ok(resources.texturesOf(8, true, true, false), 'its textures made')
  resources.ranksOf(16)
  const image = openEncoder(device, () => device.createCommandEncoder())
  retireDisposable(device, resources)
  // The next image is encoded while the one that named the volume settles.
  const next = openEncoder(device, () => device.createCommandEncoder())
  destroyRetired(device, image)
  assert.equal(ledger.bytes, before, 'every byte destroyed, none held behind the next image')
  destroyRetired(device, next)
  destroyAllRetired(device)
})
