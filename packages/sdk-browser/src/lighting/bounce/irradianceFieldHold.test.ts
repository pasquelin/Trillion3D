// The irradiance field's cache given back (`releaseIrradianceField`) — by the lights' encode for an
// image that works no probe, by the bounce's stop — is let go whole and retired: an image still
// encoded, which may bind its atlases (image N gathers by the field, N+1 a raw view), is submitted
// before they go.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { destroyRetired, openEncoder } from '../../gpu/core/frameRetire.ts'
import { releaseIrradianceField, type IrradianceFieldHold } from './irradianceFieldHold.ts'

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
