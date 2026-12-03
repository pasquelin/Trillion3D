// A session opened on a scene of no cluster — a world whose scene holds no mesh and no model —
// draws its background and sky like any other: its first image is shown, never withheld waiting for
// cluster records no cut will ever take, and a capture of it reads that image, never refused for a
// cut it has none of to read back.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import { drawnQuad } from '../backend/drawnQuad.fixture.ts'
import { camera, quadScene } from '../backend/testScenes.fixture.ts'
import { QUAD_MANIFEST } from '../../session/engine/pagesEngineScenes.fixture.ts'
import { captureColorView } from '../io/colorCapture.ts'

/** The quad's scene emptied: no node, no primitive, no draw, as a world of nothing opens. */
const nothing = () =>
  ({
    ...quadScene(),
    source: new Group(),
    pages: [],
    metadata: { ...QUAD_MANIFEST, primitives: [] },
    indices: new Map(),
    associations: new Map(),
    draws: [],
  }) as unknown as ReturnType<typeof quadScene>

test('a scene of no cluster shows its first image: no record is owed without a cut', async () => {
  const { rt } = await drawnQuad({}, nothing())
  assert.equal(rt.run.gpuSelection, undefined, 'no cut: nothing for one to select')
  assert.equal(rt.services.clustersOwed(), false)
  assert.deepEqual([rt.run.initialLoad, rt.run.imageWithheld], [false, false], 'shown')
})

test('a scene of no cluster is captured', async () => {
  const { rt } = await drawnQuad({}, nothing())
  const pixels = await captureColorView(rt, camera(), { width: 8, height: 4 })
  assert.equal(pixels.length, 8 * 4 * 4)
})
