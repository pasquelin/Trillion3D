// A session opened on a scene of no cluster — a world whose scene holds no mesh and no model —
// draws its background and sky like any other: its first image is shown, never withheld waiting for
// cluster records no cut will ever take, and a capture of it reads that image, never refused for a
// cut it has none of to read back.
import test from 'node:test'
import assert from 'node:assert/strict'
import { drawnQuad } from '../backend/drawnQuad.fixture.ts'
import { camera } from '../backend/testScenes.fixture.ts'
import { emptiedQuad } from '../../placement/append/classMove.fixture.ts'
import { captureColorView } from '../io/colorCapture.ts'

test('a scene of no cluster shows its first image: no record is owed without a cut', async () => {
  const { rt } = await drawnQuad({}, emptiedQuad())
  assert.equal(rt.run.gpuSelection, undefined, 'no cut: nothing for one to select')
  assert.equal(rt.services.clustersOwed(), false)
  assert.deepEqual([rt.run.initialLoad, rt.run.imageWithheld], [false, false], 'shown')
})

test('a scene of no cluster is captured', async () => {
  const { rt } = await drawnQuad({}, emptiedQuad())
  const pixels = await captureColorView(rt, camera(), { width: 8, height: 4 })
  assert.equal(pixels.length, 8 * 4 * 4)
})
