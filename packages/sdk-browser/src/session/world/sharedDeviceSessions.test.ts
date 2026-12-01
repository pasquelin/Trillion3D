// Two worlds on one device each open their own session on it (`shareWorldDevice`): each creates
// through its own handle and gives back only what it holds. One disposed destroys none of the
// other's buffers or textures, nor the device; the other keeps every byte it held and draws on.
// The last world disposed leaves the device resting (`DEVICE_REST_MS`): every buffer and texture
// of its sessions destroyed, the device and its pipelines kept, a world made then compiling none.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { camera, quadBackend } from '../../frame/backend/testScenes.fixture.ts'
import { holdWorldDevice } from './device.ts'
import { DEVICE_REST_MS, shareWorldDevice } from './sharedDevice.ts'

/** Draws `frames` images of `backend`, each flushed. */
async function draw(backend: ReturnType<typeof quadBackend>['backend'], frames: number) {
  for (let frame = 0; frame < frames; frame++) {
    backend.render(camera())
    await backend.flush()
  }
}

/** The bytes `backend`'s session holds on the device: its own and the device's shared ones. */
const heldBytes = (backend: ReturnType<typeof quadBackend>['backend']) =>
  backend.metrics().gpuAllocatedBytes

test('two sessions on one device: each disposes only its own resources', async () => {
  installGpuGlobals()
  const gpu = fakeDevice(BACKEND)
  const made = () => new Set<object>([...gpu.buffers, ...gpu.textures])
  const first = quadBackend(gpu.device)
  await first.backend.prepare()
  await draw(first.backend, 3)
  const firstMade = made()
  const second = quadBackend(gpu.device)
  await second.backend.prepare()
  await draw(second.backend, 3)
  const secondMade = [...made()].filter((resource) => !firstMade.has(resource))
  assert.ok(secondMade.length > 0, 'the second session made resources of its own')
  const held = heldBytes(second.backend)
  assert.ok((held ?? 0) > 0)
  const destroyedBefore = gpu.destroyed.length
  await first.backend.dispose()
  first.fixture.geometry.dispose()
  const gone = new Set(gpu.destroyed.slice(destroyedBefore))
  assert.ok(gone.size > 0, 'the first session gave its resources back')
  assert.deepEqual(
    secondMade.filter((resource) => gone.has(resource)),
    [],
    "none of the second session's resources destroyed",
  )
  assert.ok(!gone.has(gpu.device), 'the device kept for the session still drawing')
  await draw(second.backend, 2)
  assert.equal(heldBytes(second.backend), held, 'the second session holds every byte it held')
  assert.equal(second.backend.metrics().gpuDeviceLost ?? null, null, 'and draws on')
  await second.backend.dispose()
  second.fixture.geometry.dispose()
})

test("a world made while the last one's device rests finds the pipelines it keeps made; the disposed one's buffers and textures are gone", async (t) => {
  installGpuGlobals()
  const gpu = fakeDevice(BACKEND)
  const hold = (told: (lostAt: number) => void) =>
    holdWorldDevice(told, async () => gpu.device as unknown as GPUDevice)
  const first = shareWorldDevice(() => {}, hold)
  await first.ready
  const before = quadBackend(first.gpuDevice!)
  await before.backend.prepare()
  await draw(before.backend, 3)
  const made = [...gpu.buffers, ...gpu.textures],
    renders = gpu.renderPipelines.length,
    computes = gpu.computePipelines.length
  assert.ok(made.length > 0 && renders > 0 && computes > 0)
  await before.backend.dispose()
  before.fixture.geometry.dispose()
  first.dispose()
  const destroyed = new Set(gpu.destroyed)
  assert.deepEqual(
    made.filter((resource) => !destroyed.has(resource)),
    [],
    'every buffer and texture of the disposed world destroyed',
  )
  assert.ok(!destroyed.has(gpu.device), 'the device kept')
  const second = shareWorldDevice(() => {}, hold)
  await second.ready
  assert.equal(second.gpuDevice, gpu.device, 'the next world draws on it')
  const after = quadBackend(second.gpuDevice!)
  await after.backend.prepare()
  await draw(after.backend, 3)
  assert.equal(gpu.computePipelines.length, computes, 'every compute pipeline found made')
  // But the visibility raster's, its session's own, let go as it closes (`releasePipelines`).
  assert.deepEqual(
    gpu.renderPipelines.slice(renders).filter((made) => made.vertex.entryPoint !== 'vis_vs'),
    [],
    'every render pipeline found made',
  )
  await after.backend.dispose()
  after.fixture.geometry.dispose()
  t.mock.timers.enable({ apis: ['setTimeout'] })
  second.dispose()
  t.mock.timers.tick(DEVICE_REST_MS)
  assert.ok(gpu.destroyed.includes(gpu.device), 'given back once its rest ran out')
})
