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
  const session = new AbortController()
  const { rt } = await drawnQuad({ signal: session.signal })
  // The engine fully disposed — nothing was still preparing — while the session's signal lives on.
  await disposeSession(rt, {})
  assert.equal(rt.signal.aborted, true, "the engine's signal heard the close")
  assert.equal(session.signal.aborted, false, "the session's did not")
  assert.equal(rt.context.signal, session.signal, 'the image reads the session’s own')
  assert.throws(() => renderWebgpuPages(rt, camera()), /WEBGPU_LOST/)
})
