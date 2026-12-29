// A mesh that leaves the scene and comes back as it stood is laid out again at the next image (`sessionCoplanar.ts`, `followPlaced`).
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { flushCoplanarLayers } from './sessionCoplanar.ts'
import { square } from './coplanar.fixture.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import '../../wasm/sdkWasm.fixture.ts'
import { box } from '../../session/world/contentsAhead.fixture.ts'
import { contentsLinked } from '../../session/world/contentsLinked.fixture.ts'

// Mutant: `followPlaced` out of `layOut`, red: the second poster still shows.
test('a poster that leaves the scene and comes back as it stood shows over the other at the next image', async (t) => {
  const posters = [box(1), box(1)],
    scene = object.group().add(posters[0], posters[1])
  const { contents, link } = contentsLinked(scene)
  t.after(() => (contents.dispose(), contents.cuts.dispose()))
  scene.traverse((node) => (node._link = link))
  contents.changed(scene)
  await contents.resolve()
  const roots = [square(0, 2, posters[0]), square(1, 3, posters[1])]
  const rt = {
    setup: { source: scene },
    layout: {
      selectionRoots: roots,
      rootIndex: { revision: 0 },
      clusters: { placementInfo: { mark: () => {} } },
    },
    vis: { drawLayerSlots: 16 },
  } as unknown as WebgpuPagesRuntime
  const layers = () => (
    flushCoplanarLayers(rt, {} as GPUDevice),
    [0, 1].map((rank) => rt.vis.coplanar!.layers.layerOf(rank))
  )
  assert.deepEqual(layers(), [0, 1], 'the one placed last over the other')
  scene.remove(posters[0])
  scene.add(posters[0])
  assert.deepEqual(layers(), [1, 0], 'the one back last over the other')
})
