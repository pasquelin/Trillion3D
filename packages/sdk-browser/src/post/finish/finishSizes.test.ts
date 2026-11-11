// The sizes the memory budget reserves the display finishing by (`finishSizes.ts`) are those of the
// resources the finishing makes: the grain's texture, made at its first ask, holds what the reserve
// counts for it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { textureBytesOf } from '../../gpu/core/textureBytes.ts'
import { GRAIN_BYTES } from './finishSizes.ts'
import { grainTexels, lazyGrain } from './grain.ts'

test('the grain the reserve counts is the texture made at its first ask, texel for texel', () => {
  const gpu = fakeDevice()
  const grain = lazyGrain(gpu.device)
  assert.equal(grain.bytes, 0, 'none held before the first ask')
  grain.view()
  const [texture] = gpu.textures
  assert.equal(textureBytesOf(texture), GRAIN_BYTES, 'the texture made')
  assert.equal(grain.bytes, GRAIN_BYTES, 'what it says it holds')
  assert.equal(grainTexels().bytes.byteLength, GRAIN_BYTES, 'the texels it is written with')
  grain.dispose()
})
