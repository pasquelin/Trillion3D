// A recapture of the reflection captures asked by the page wakes what draws it and nothing more:
// where the store holds a capture, the main view alone draws once (its hold broken under its own
// cause, no scene or resource revision moved), and that image's look reads the ask and starts the
// captures (`modules/reflectionCaptures/encodeReflectionCapture.ts`); where it holds none, nothing is drawn for it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createSceneReflectionCaptureStore } from '../../../sdk-core/src/scene/reflectionCapture/store.ts'
import { CAUSE } from '../diagnostic/why/names.ts'
import { drawnQuad } from '../frame/backend/drawnQuad.fixture.ts'
import { recaptureReflections } from '../modules/reflectionCaptures/engine.ts'
import { createExplorerReflectionCaptureApi } from './reflectionCaptureApi.ts'

test('a recapture asked draws the main view once where the store holds a capture, and nothing where it holds none', () => {
  const store = createSceneReflectionCaptureStore()
  let asked = 0
  const api = createExplorerReflectionCaptureApi({
    check: () => {},
    store,
    engine: { refreshFogVolumes() {}, recaptureReflections: () => void asked++ } as never,
  })
  api.recaptureReflectionCaptures()
  assert.equal(asked, 0, 'no capture: nothing drawn for it')
  api.addReflectionCapture({ id: 'c0' })
  api.recaptureReflectionCaptures()
  assert.equal(store.recaptures, 2, 'each ask counted for the look')
  assert.equal(asked, 1, 'the main view asked to draw once')
})

test('the recapture breaks the main view’s hold alone: no scene or resource revision moves', async () => {
  const { rt } = await drawnQuad()
  const { gate } = rt.run
  const scene = gate.revisions.scene,
    resources = gate.revisions.resources
  const broken: number[] = []
  const breakView = gate.breakView.bind(gate)
  Object.assign(gate, {
    breakView: (cause: number, hold?: Parameters<typeof gate.breakView>[1]) => (
      broken.push(cause),
      breakView(cause, hold)
    ),
  })
  recaptureReflections(rt)
  assert.deepEqual(broken, [CAUSE.reflectionRecapture], 'the main view drawn once, for its cause')
  assert.equal(gate.revisions.scene, scene, 'no view restarts its convergence')
  assert.equal(gate.revisions.resources, resources, 'no cache keyed on the resources redraws')
})
