// The bounce's stop gives back the meshes' grid the screen probes culled through
// (`ScreenProbeStore.release`): the grid's buffers are retired each with its own bytes by the grid's
// own dispose (`viewResources`), the one owner of them, and destroyed once the image that may name
// them is submitted.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { destroyRetired, openEncoder, retireDisposable } from '../../../gpu/core/frameRetire.ts'
import { viewResources } from '../../distanceField/viewResources.ts'
import { createScreenProbeStore } from './store.ts'

// Fails where the stop answers the grid inside a part retired whole: its dispose then retires the
// buffers a second time, behind the next image's encoder, their bytes declared twice.
test("the stop's grid is destroyed once the image that may name it is submitted", () => {
  const { device, destroyed } = fakeDevice()
  const made = viewResources(device, 'Trillion3D test grid')
  const cells = made.buffer('cells', 256, GPUBufferUsage.STORAGE)
  const store = createScreenProbeStore()
  store.meshes.grid.view = { bytes: 256, dispose: made.dispose } as never
  const image = openEncoder(device, () => device.createCommandEncoder())
  retireDisposable(device, store.release(false))
  assert.equal(store.meshes.grid.view, undefined, 'the store holds no grid')
  // The next image is encoded when the first is submitted.
  openEncoder(device, () => device.createCommandEncoder())
  destroyRetired(device, image)
  assert.ok(destroyed.includes(cells as never), 'its buffer destroyed after the submit')
})
