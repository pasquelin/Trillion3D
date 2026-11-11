// The backdrop's picture on the device: held in the format of its texels by the rule of a colour map
// — floats in half floats, linear; bytes a picture's colours, decoded from sRGB whatever the
// texture's colour space —, counted apart on the device, its chain built once the programs that build
// it are compiled, filled again in place when its texture is written; another texture, size or
// storage another picture; a picture past the device's side, or of texels of another storage,
// refused by name.
import test from 'node:test'
import assert from 'node:assert/strict'
import { texture } from '../../../materials/live/index.ts'
import { BACKEND } from '../../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { gatedDevice } from '../../../lighting/deferred/gatedDevice.fixture.ts'
import { buildBackdropPicture, makeBackdropPicture, picturesFit } from './picture.ts'

const floats = (width = 4, height = 2) =>
  texture.data(new Float32Array(width * height * 4), width, height, 'rgba32f')

test('a picture is held by the colour map’s rule: floats in half floats, bytes decoded from sRGB', () => {
  const { device } = gatedDevice(BACKEND)
  const viewOf = (map: ReturnType<typeof floats>) =>
    makeBackdropPicture(device, map).view as GPUTextureViewDescriptor
  assert.equal(viewOf(floats()).format, 'rgba16float', 'floats held as half floats, as Unreal does')
  assert.equal(viewOf(texture.data(new Uint16Array(32), 4, 2, 'rgba16f')).format, 'rgba16float')
  const bytes = texture.data(new Uint8Array(32), 4, 2)
  assert.equal(bytes.colorSpace, 'linear', 'raw texels say linear')
  assert.equal(
    viewOf(bytes).format,
    'rgba8unorm-srgb',
    'a colour map’s bytes are colours all the same',
  )
  bytes.colorSpace = 'srgb'
  assert.equal(viewOf(bytes).format, 'rgba8unorm-srgb', 'one rule, whatever the colour space')
})

test('a picture’s textures are counted apart on the device, under its own label', () => {
  const { device, textures } = gatedDevice(BACKEND)
  const made = textures.length
  makeBackdropPicture(device, floats())
  const labels = textures.slice(made).map((texture) => (texture as { label?: string }).label)
  assert.deepEqual(labels, ['Trillion3D sky backdrop'])
})

test('its chain is built once its programs are compiled, then filled again in place as it is written', async () => {
  const { device, textures, land } = gatedDevice(BACKEND)
  const map = floats()
  const held = makeBackdropPicture(device, map)
  buildBackdropPicture(held)
  assert.equal(held.built, false, 'its programs compiling: nothing built, nothing read')
  await land()
  buildBackdropPicture(held)
  assert.equal(held.built, true)
  map.needsUpdate = true
  assert.equal(held.sent, map.version - 1, 'the version it went up at, until followed')
  const made = textures.length
  buildBackdropPicture(held)
  assert.equal(held.sent, map.version, 'filled in place')
  assert.equal(textures.length, made, 'nothing made for a write')
  assert.equal(picturesFit(held, map), true)
  assert.equal(picturesFit(held, floats(8, 2)), false, 'another texture')
  ;(map.image as { width: number }).width = 2
  ;(map.image as { data: Float32Array }).data = new Float32Array(2 * 2 * 4)
  assert.equal(picturesFit(held, map), false, 'another size')
  const bytes = texture.data(new Uint8Array(32), 4, 2)
  const asBytes = makeBackdropPicture(device, bytes)
  ;(bytes.image as { data: ArrayBufferView }).data = new Uint16Array(32)
  Object.assign(bytes, { format: 'rgba16f' })
  assert.equal(picturesFit(asBytes, bytes), false, 'another storage')
})

test('texels of another storage, and a picture past the device’s side, are refused by name', () => {
  const limits = { ...BACKEND.limits, maxTextureDimension2D: 4 }
  const { device, textures } = gatedDevice({ ...BACKEND, limits })
  const made = textures.length
  assert.throws(() => makeBackdropPicture(device, floats(8, 2)), /TOO_LARGE: 8×2/)
  assert.equal(textures.length, made, 'before any texture is made')
  const wrong = texture.data(new Uint8Array(32), 4, 2, 'rgba32f')
  assert.throws(() => makeBackdropPicture(device, wrong), /RGBA32F takes floats/)
})
