// Two worlds on one device each open their own session on it (`shareWorldDevice`): each creates
// through its own handle and gives back only what it holds. One disposed destroys none of the
// other's buffers or textures, nor the device; the other keeps every byte it held and draws on.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { camera, quadBackend } from '../../frame/backend/testScenes.fixture.ts'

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
  assert.ok(held !== null && held > 0)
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
