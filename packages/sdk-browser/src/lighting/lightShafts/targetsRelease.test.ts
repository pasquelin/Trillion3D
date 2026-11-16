// The light shafts' images a view lets go (`createLightShaftTargets`' `dispose`, a new size's
// `imagesFor`) are retired one texture at a time, which the budget counts: their bytes go back to it
// at once, though they stand until the image that may name them settled.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { installGpuDeviceLedger } from '../../gpu/core/deviceLedger.ts'
import { destroyRetired, openEncoder } from '../../gpu/core/frameRetire.ts'
import { createLightShaftTargets } from './targets.ts'

installGpuGlobals()

test("the light shafts' images let go give their bytes back to the budget at once, destroyed once the image that may name them settled", () => {
  const { device } = fakeDevice()
  const ledger = installGpuDeviceLedger(device, { limit: () => 1_000_000 })
  const targets = createLightShaftTargets(device)
  targets.imagesFor({ shaft: { texture: { width: 8, height: 8 } } } as never)
  const live = ledger.bytes
  assert.ok(live > 0, 'the images counted live')
  const image = openEncoder(device, () => device.createCommandEncoder())
  targets.dispose()
  assert.deepEqual([ledger.bytes, ledger.room], [live, 1_000_000], 'live, their bytes given back')
  destroyRetired(device, image)
  assert.deepEqual([ledger.bytes, ledger.room], [0, 1_000_000], 'given back once')
})
