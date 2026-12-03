// The sky meshes' cube's programs hold the frames only before the session's first image
// (`askedWhileLoading`): made after it — a sky surface that appears, the depth buffer switched on —
// they are started, no frame held; nothing is taken into the cube while they compile, the face asking
// to be drawn again, and the faces are taken once they land.
import test from 'node:test'
import assert from 'node:assert/strict'
import { gatedDevice } from '../../../lighting/deferred/gatedDevice.fixture.ts'
import { noteFirstImage, pipelinesCompiling } from '../../../lighting/deferred/compileLedger.ts'
import { commitSubmitted } from '../../../gpu/core/frameRetire.ts'
import { CUBE_FACES } from './layout.ts'
import { createSkyMeshes } from './skyMeshes.ts'

const lit = {} as GPUTextureView,
  depthImage = {} as GPUTextureView

test('after the first image the cube’s programs hold no frame: a face waits, drawn again, until they land', async () => {
  const gpu = gatedDevice()
  noteFirstImage(gpu.device)
  const meshes = createSkyMeshes(gpu.device, 16, true)
  const encoder = gpu.device.createCommandEncoder()
  const copyIn = (face: number) => meshes.copyIn(encoder, face, lit, [16, 16], [16, 16], depthImage)
  assert.equal(copyIn(0), true, 'compiling: nothing taken, the face drawn again')
  assert.equal(pipelinesCompiling(gpu.device), false, 'no frame held')
  commitSubmitted(encoder)
  assert.equal(meshes.revision, 0, 'nothing taken')
  await gpu.land()
  const next = gpu.device.createCommandEncoder()
  for (let face = 0; face < CUBE_FACES; face++)
    assert.equal(meshes.copyIn(next, face, lit, [16, 16], [16, 16], depthImage), false)
  commitSubmitted(next)
  assert.equal(meshes.ready, true, 'landed: every face taken, the cube whole')
})

test('before the first image the cube’s programs hold the frames, as prepare’s own', async () => {
  const gpu = gatedDevice()
  createSkyMeshes(gpu.device, 16, true)
  assert.equal(pipelinesCompiling(gpu.device), true, 'the first image waits for them')
  await gpu.land()
  assert.equal(pipelinesCompiling(gpu.device), false)
})
