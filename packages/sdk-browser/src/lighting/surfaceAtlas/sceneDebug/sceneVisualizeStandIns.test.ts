// The scene view's stand-ins for what the world lacks — the probes' table and the sky's map, made
// with the view — are given back with it: none of them stays alive once the view is disposed.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { createSceneVisualize } from './sceneVisualize.ts'

test("the scene view's stand-ins are given back with it, none left alive", () => {
  installGpuGlobals()
  const gpu = fakeDevice()
  const device = gpu.device as unknown as GPUDevice
  const view = createSceneVisualize(device)
  /** The stand-in textures the device made for the view and destroyed none of. */
  const alive = () =>
    gpu.textures.filter(
      (texture) =>
        /^Trillion3D debug scene visualization (table|sky|final)$/.test(texture.label ?? '') &&
        !gpu.destroyed.includes(texture),
    ).length
  assert.equal(alive(), 2, "the probes' table and the sky's map made with the view")
  view.dispose(undefined)
  assert.equal(alive(), 0, 'none left alive')
})
