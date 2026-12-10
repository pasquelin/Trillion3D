// An image asked of an engine disposed under a live session: the engine's own signal is aborted,
// the session's is not, and the host reads the contract's lost device (`WEBGPU_LOST`), never an
// abort it did not make.
import test from 'node:test'
import assert from 'node:assert/strict'
import { disposeSession } from '../backend/backendApi.ts'
import { drawnQuad } from '../backend/drawnQuad.fixture.ts'
import { camera } from '../backend/testScenes.fixture.ts'
import { renderWebgpuPages } from './render.ts'

test('an engine disposed under a live session refuses its image as lost, not aborted', async () => {
  const { rt } = await drawnQuad()
  // The close aborts the engine's closer and reads the device as lost before its first wait.
  const closed = disposeSession(rt, {})
  assert.equal(rt.signal.aborted, true, "the engine's signal heard the close")
  assert.equal(rt.context.signal?.aborted ?? false, false, "the session's did not")
  assert.throws(() => renderWebgpuPages(rt, camera()), /WEBGPU_LOST/)
  await closed.catch(() => undefined)
})
