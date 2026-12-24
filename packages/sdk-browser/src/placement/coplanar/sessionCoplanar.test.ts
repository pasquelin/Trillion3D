// The session's coplanar layers over the roots it holds (`sessionCoplanar.ts`): a line reaches over the deepest layer the
// compiler stacked a primitive's own surfaces to — a decal compiled onto a face, which the detector lays out none of —, as
// over the placed objects' layers, and its record is written again; a compaction of the roots' ranks keeps each root that
// stays above those placed before it, the later seated showing, and brings down those laid over a root let go.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { LINE_DEPTH_LAYER } from '../../../../sdk-core/src/lod/depthLayer.ts'
import { flushCoplanarLayers } from './sessionCoplanar.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import '../../wasm/sdkWasm.fixture.ts'
import { box } from '../../session/world/contentsAhead.fixture.ts'
import { contentsLinked } from '../../session/world/contentsLinked.fixture.ts'
import { Geometry } from '../../../../sdk-core/src/world/geometry/geometry.ts'
import { BufferAttribute } from '../../../../sdk-core/src/world/buffer/attribute.ts'
import { compactList, renumberHeld, renumberingOf } from '../ranks/rankMap.ts'
import { IDENTITY_MATRIX4 } from '../../../../math/src/matrix/matrix4.ts'

test('a line reaches over the layer the compiler stacked a decal to on a face, its record written again', () => {
  const world = { elements: Array.from(IDENTITY_MATRIX4) }
  // A compiled wall, placed twice, whose decal the compiler stacked two layers up; then a line.
  const wall = [{ depthLayer: 0 }, { depthLayer: 2 }]
  const roots = [
    { world, pages: wall },
    { world, pages: wall },
    { world, pages: [{ depthLayer: LINE_DEPTH_LAYER }], runtime: true },
  ]
  const marked: number[] = []
  const rt = {
    layout: {
      selectionRoots: roots,
      clusters: { placementInfo: { mark: (rank: number) => marked.push(rank) } },
    },
    vis: { drawLayerSlots: 3 },
  } as unknown as WebgpuPagesRuntime
  flushCoplanarLayers(rt, {} as GPUDevice)
  const { layers } = rt.vis.coplanar!
  assert.equal(layers.layerOf(2), 2, 'the line on the decal’s layer')
  assert.ok(layers.layerOf(2) + LINE_DEPTH_LAYER > 2, 'its own step over the decal')
  assert.ok(marked.includes(2), 'its record written again')
  assert.deepEqual([layers.layerOf(0), layers.layerOf(1)], [0, 0], 'the walls laid out by none')
})

/** A run-time primitive's root: a square of the plane y = 0 from (`from`, `from`) to (`to`, `to`), facing up. */
function square(
  from: number,
  to: number,
  node: object = { primitive: 'triangles', renderOrder: 0 },
) {
  const geometry = new Geometry()
  geometry.setAttribute(
    'position',
    new BufferAttribute(Float32Array.of(from, 0, from, to, 0, from, to, 0, to, from, 0, to), 3),
  )
  geometry.setIndex(new BufferAttribute(Uint32Array.of(0, 2, 1, 0, 3, 2), 1))
  const drawSource = {
    geometry,
    declaration: { side: 'front' },
    node,
  }
  return {
    world: { elements: Array.from(IDENTITY_MATRIX4) },
    runtime: true,
    pages: [{ depthLayer: 0, drawSource }],
  }
}

test('a compaction keeps the later seated root above, and brings down the roots laid over one let go', () => {
  // A wall, then two posters on it, overlapping: the first poster seated again, so it shows.
  const roots = [square(0, 4), square(1, 3), square(1.5, 3.5)]
  const rt = {
    layout: { selectionRoots: roots, clusters: { placementInfo: { mark: () => {} } } },
    vis: { drawLayerSlots: 16 },
  } as unknown as WebgpuPagesRuntime
  flushCoplanarLayers(rt, {} as GPUDevice)
  const coplanar = rt.vis.coplanar!
  coplanar.seated(1)
  flushCoplanarLayers(rt, {} as GPUDevice)
  assert.ok(coplanar.layers.layerOf(1) > coplanar.layers.layerOf(2), 'the poster seated last shows')
  // The wall let go, then the lists follow.
  const none = renumberingOf(0, () => true),
    map = renumberingOf(3, (old) => old !== 0)
  renumberHeld(rt.layout, { roots: map, packed: none, items: none })
  compactList(roots, map)
  flushCoplanarLayers(rt, {} as GPUDevice)
  assert.deepEqual(
    [coplanar.layers.layerOf(0), coplanar.layers.layerOf(1)],
    [1, 0],
    'the seated poster still above the other, both down by the wall let go',
  )
})

test('two overlapping coplanar placements of one object — two rows of an instanced mesh, two primitives of a mesh — take two layers', () => {
  const node = { primitive: 'triangles', renderOrder: 0 }
  const roots = [square(0, 2, node), square(1, 3, node)]
  const rt = {
    layout: { selectionRoots: roots, clusters: { placementInfo: { mark: () => {} } } },
    vis: { drawLayerSlots: 16 },
  } as unknown as WebgpuPagesRuntime
  flushCoplanarLayers(rt, {} as GPUDevice)
  const { layers } = rt.vis.coplanar!
  assert.deepEqual(
    [layers.layerOf(0), layers.layerOf(1)],
    [0, 1],
    'the one that joined later over the other, never both on layer 0 to fight in depth',
  )
})

// Mutant: `followPlaced` out of `flushCoplanarLayers`, red: the second poster still shows.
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
