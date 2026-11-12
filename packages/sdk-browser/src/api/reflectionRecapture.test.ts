// A recapture of the reflection captures asked by the page wakes what draws it: the views are drawn
// once, as a change of the store does, and that image's look reads the ask and starts the captures
// (`encodeReflectionCapture.ts`). A still view, whose images are held, would never read it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createSceneReflectionCaptureStore } from '../../../sdk-core/src/scene/reflectionCapture/store.ts'
import { createExplorerReflectionCaptureApi } from './reflectionCaptureApi.ts'

test('a recapture asked at a still view draws the views once, whose look reads the ask', () => {
  const store = createSceneReflectionCaptureStore()
  let drawnAgain = 0
  const api = createExplorerReflectionCaptureApi({
    check: () => {},
    store,
    engine: { refreshFogVolumes: () => void drawnAgain++ } as never,
  })
  api.recaptureReflectionCaptures()
  assert.equal(store.recaptures, 1, 'the ask counted for the look')
  assert.equal(drawnAgain, 1, 'the views asked to draw again, as a change of the store does')
})
