// The reflection captures a session holds (`heldReflectionCaptures`), made at the look of an image
// it submits (`reflectionCapturesSubmitted`), go with it: its teardown gives them up
// (`disposeReflectionCaptures`), their cube array, records and depth stand-in destroyed and none
// held, where they stayed for the handle's sweep at every close.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createSceneReflectionCaptureStore } from '../../../../sdk-core/src/scene/reflectionCapture/store.ts'
import { drawnQuad } from '../backend/drawnQuad.fixture.ts'
import {
  disposeReflectionCaptures,
  reflectionCapturesSubmitted,
} from './encodeReflectionCapture.ts'
import { heldReflectionCaptures } from './reflectionCaptureState.ts'

/** What the captures make at their first look, one capture in the scene. */
const MADE = [
  'Trillion3D reflection capture no depth',
  'Trillion3D reflection capture records',
  'Trillion3D reflection captures',
]

test("a session's reflection captures are given up with it: their cubes, records and depth stand-in destroyed, none held", async () => {
  const { rt, gpu } = await drawnQuad()
  const store = createSceneReflectionCaptureStore()
  store.add({ id: 'hall' })
  Object.assign(rt.context, { sceneReflectionCapture: store })
  reflectionCapturesSubmitted(rt)
  const made = [...gpu.textures, ...gpu.buffers].filter(({ label }) => MADE.includes(label ?? ''))
  assert.deepEqual(made.map(({ label }) => label).sort(), MADE, 'made at the look')
  disposeReflectionCaptures(rt)
  assert.deepEqual(
    made.filter((resource) => !gpu.destroyed.includes(resource)),
    [],
    'destroyed',
  )
  assert.equal(heldReflectionCaptures.get(rt), undefined, 'none held')
})
