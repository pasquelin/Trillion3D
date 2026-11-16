// The scene view's triangle trace target (`target.ts`) makes its textures again at a draw of
// another size, and gives back those it replaces retired with the image that may still name them:
// a view of another size drawn while an image is held open for its slot binds nothing destroyed;
// once no image may name them, they go.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { destroyAllRetired, openEncoder } from '../../../../gpu/core/frameRetire.ts'
import { createHardwareTarget } from './target.ts'

test('the textures a draw of another size replaces are retired with the image that may name them', () => {
  installGpuGlobals()
  const gpu = fakeDevice()
  const device = gpu.device as unknown as GPUDevice
  const target = createHardwareTarget(device)
  const { radiance, hits } = target.texturesOf([8, 4], true)
  const replaced = [radiance, hits]
  const given = () => replaced.filter((texture) => gpu.destroyed.includes(texture!)).length
  openEncoder(device, () => device.createCommandEncoder())
  const made = target.texturesOf([16, 8], true)
  assert.ok(made.radiance !== radiance && made.hits !== hits, 'made again at the new size')
  assert.equal(given(), 0, 'none destroyed while an image may name them')
  destroyAllRetired(device)
  assert.equal(given(), 2, 'both destroyed once none may')
})
