// The irradiance field's cache given back (`releaseIrradianceField`) — by the lights' encode for an
// image that works no probe, by the bounce's stop — is let go whole and retired: an image still
// encoded, which may bind its atlases (image N gathers by the field, N+1 a raw view), is submitted
// before they go. So is what its pass lets go while the hold stays — the field idle long enough,
// its shape moved (`retireIrradianceField`), the pixels' gather made at another size
// (`retireFieldPixels`) —, and what the hold makes after is never given back with it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuDeviceLedger } from '../../gpu/core/deviceLedger.ts'
import { destroyRetired, openEncoder } from '../../gpu/core/frameRetire.ts'
import {
  releaseIrradianceField,
  retireFieldPixels,
  retireIrradianceField,
  type IrradianceFieldHold,
} from './irradianceFieldHold.ts'

/** A bounce state holding a field whose atlases say whether they were given back. */
function heldField() {
  const given: string[] = []
  const irradianceField = {
    maps: { dispose: () => void given.push('maps') },
  } as unknown as IrradianceFieldHold
  return { bounce: { irradianceField }, given }
}

test('the field given back while an image is encoded goes once that image is submitted', () => {
  const { device } = fakeDevice()
  const { bounce, given } = heldField()
  const encoder = openEncoder(device, () => device.createCommandEncoder())
  releaseIrradianceField(bounce, device)
  assert.equal(bounce.irradianceField, undefined, 'let go whole: the next image makes one anew')
  destroyRetired(device)
  assert.deepEqual(given, [], 'the open image may bind its atlases')
  destroyRetired(device, encoder)
  assert.deepEqual(given, ['maps'])
})

test('with no device the field goes at once', () => {
  const { bounce, given } = heldField()
  releaseIrradianceField(bounce, undefined)
  assert.deepEqual([bounce.irradianceField, given], [undefined, ['maps']])
})

test('what a kept hold lets go is retired with its bytes, its making forgotten, and what it makes after is kept', () => {
  const { device } = fakeDevice()
  const ledger = installGpuDeviceLedger(device, { limit: () => 1024 })
  const given: string[] = []
  const part = (name: string) => ({ bytes: 16, dispose: () => void given.push(name) })
  const hold = {
    probes: part('probes'),
    maps: part('maps'),
    pixels: part('pixels'),
    pixelsKey: '4x4:1',
    key: 'shape',
    making: {},
  } as unknown as IrradianceFieldHold
  const encoder = openEncoder(device, () => device.createCommandEncoder())
  retireIrradianceField(hold, device)
  assert.deepEqual(
    [hold.probes, hold.maps, hold.pixels, hold.pixelsKey, hold.key, hold.making],
    [undefined, undefined, undefined, undefined, undefined, undefined],
    'let go now, the making forgotten',
  )
  assert.equal(ledger.room, 1024 + 3 * 16, 'the bytes each declares given back at once')
  // The shape moved: the hold starts its probes again at once.
  hold.probes = part('next probes') as never
  destroyRetired(device)
  assert.deepEqual(given, [], 'the open image may bind them')
  destroyRetired(device, encoder)
  assert.deepEqual(given, ['probes', 'maps', 'pixels'], 'what the hold made after is kept')
  assert.equal(ledger.room, 1024, 'counted once')
})

test('the pixels’ gather made again goes once the image encoded is submitted, its bytes given back at once', () => {
  const { device } = fakeDevice()
  const ledger = installGpuDeviceLedger(device, { limit: () => 1024 })
  const given: string[] = []
  const hold = {
    pixels: { bytes: 64, dispose: () => void given.push('pixels') },
    pixelsKey: '4x4:1',
  } as unknown as IrradianceFieldHold
  const encoder = openEncoder(device, () => device.createCommandEncoder())
  retireFieldPixels(hold, device)
  assert.deepEqual([hold.pixels, hold.pixelsKey], [undefined, undefined])
  assert.equal(ledger.room, 1024 + 64, 'its declared bytes given back to the room')
  destroyRetired(device)
  assert.deepEqual(given, [], 'the open image may bind it')
  destroyRetired(device, encoder)
  assert.deepEqual(given, ['pixels'])
  assert.equal(ledger.room, 1024, 'counted once')
})
