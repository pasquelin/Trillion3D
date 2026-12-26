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
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { enteredWorld, objectPlacedBy, placedCount, rowsPlacedBy } from './placedSerial.ts'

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

/** A session over `roots` (`square`), its layers flushed. */
function sessionOver(roots: ReturnType<typeof square>[]) {
  const rt = {
    layout: { selectionRoots: roots, clusters: { placementInfo: { mark: () => {} } } },
    vis: { drawLayerSlots: 16 },
  } as unknown as WebgpuPagesRuntime
  flushCoplanarLayers(rt, {} as GPUDevice)
  return { rt, layers: () => roots.map((_, rank) => rt.vis.coplanar!.layers.layerOf(rank)) }
}

test('a compaction keeps the later seated root above, and brings down the roots laid over one let go', () => {
  // A wall, then two posters on it, overlapping: the first poster's row seated on an object
  // added after them all, so it shows.
  const roots = [square(0, 4), square(1, 3), square(1.5, 3.5)]
  const { rt } = sessionOver(roots)
  const coplanar = rt.vis.coplanar!
  const added = { primitive: 'triangles', renderOrder: 0 }
  enteredWorld(added as unknown as Object3D)
  roots[1].pages[0].drawSource.node = added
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
  const { layers } = sessionOver([square(0, 2, node), square(1, 3, node)])
  assert.deepEqual(
    layers(),
    [0, 1],
    'the one that joined later over the other, never both on layer 0 to fight in depth',
  )
})
test('two sheets of one plane: the one added to the scene later shows, whichever root joins first, and one removed and added back is the later', () => {
  const [first, later] = [square(0, 3), square(1, 4)]
  const node = (root: ReturnType<typeof square>) =>
    root.pages[0].drawSource.node as unknown as Object3D
  // Added in this order; their geometry ready the other way round, the later's root joining first.
  enteredWorld(node(first))
  enteredWorld(node(later))
  const { rt } = sessionOver([later, first])
  const { layers } = rt.vis.coplanar!
  assert.deepEqual([layers.layerOf(0), layers.layerOf(1)], [1, 0], 'the sheet added later on top')
  // The first taken out of the scene and added back: placed again, after the other.
  enteredWorld(node(first))
  rt.vis.coplanar!.looked(1)
  flushCoplanarLayers(rt, {} as GPUDevice)
  assert.deepEqual([layers.layerOf(0), layers.layerOf(1)], [0, 1], 'on top once it came back')
})

/** Nodes entered in the order given, each a number then (`enteredWorld`). */
const enteredNodes = (n: number) =>
  Array.from({ length: n }, () => {
    const node = { parent: null, primitive: 'triangles', renderOrder: 0 } as unknown as Object3D
    enteredWorld(node)
    return node
  })

/** `root` drawing row `index` of `rows` (`placedSerial`). */
const at = <T extends object>(root: T, rows: object, index: number) =>
  Object.assign(root, { placement: { rows, index } })

test('a recycled row taken by an object placed earlier goes under the one placed between', () => {
  const [early, between, recent] = enteredNodes(3)
  const [row, other] = [square(0, 3), square(1, 4)]
  row.pages[0].drawSource.node = recent as never
  other.pages[0].drawSource.node = between as never
  const { rt, layers } = sessionOver([row, other])
  assert.deepEqual(layers(), [1, 0], 'the recent one on top')
  // The recent one let its row go; the early one is seated on it, the row reported reseated.
  row.pages[0].drawSource.node = early as never
  rt.vis.coplanar!.seated(0)
  flushCoplanarLayers(rt, {} as GPUDevice)
  assert.deepEqual(layers(), [0, 1], 'the early one under the one placed between')
})

test('a model row taken by another model of the same file, its source the same, takes that model’s place', () => {
  const [earliest, middle, latest] = enteredNodes(3)
  const placers = [latest]
  const [row, other] = [square(0, 3), square(1, 4)].map((root, k) => {
    const rows = {}
    rowsPlacedBy(rows, k ? [middle] : placers)
    return at(root, rows, 0)
  })
  const { rt, layers } = sessionOver([row, other])
  assert.deepEqual(layers(), [1, 0], 'the latest model on top')
  // The latest destroyed, the earliest's copy writes the same row of the same file's mesh: its
  // pose written, the root looked at again.
  placers[0] = earliest
  rt.vis.coplanar!.looked(0)
  flushCoplanarLayers(rt, {} as GPUDevice)
  assert.deepEqual(layers(), [0, 1], 'under the middle one now')
})

test('the copies of two files in one plane are stacked by their models, then by their rows', () => {
  const [first, second] = enteredNodes(2)
  const [copies, other] = [{}, {}]
  rowsPlacedBy(copies, [first, first])
  rowsPlacedBy(other, [second])
  // The second file loaded first: its copy joins at rank 0, then the first's two copies.
  const { layers } = sessionOver([
    at(square(1, 4), other, 0),
    at(square(0, 3), copies, 1),
    at(square(0.5, 3.5), copies, 0),
  ])
  assert.deepEqual(
    layers(),
    [2, 1, 0],
    'the second model over the first’s copies, its later copy over its first',
  )
})

/** A root of a cell's row of a streamed model: it draws the file's mesh of rank `mesh`, its row the
 *  placement's own object of it, which stands for `model` (`objectPlacedBy`). */
function cellRoot(model: Object3D, mesh: number, from: number, to: number) {
  const root = square(from, to)
  Object.assign(root.pages[0].drawSource, { mesh })
  const own = {}
  objectPlacedBy(own, model)
  return at(root, { sources: [own] }, 0)
}

test('a streamed model’s own objects take its place against another model', () => {
  const [streamed, loaded] = enteredNodes(2)
  const rows = {}
  rowsPlacedBy(rows, [loaded])
  const modelRoot = at(square(1, 4), rows, 0)
  // The model added second loaded first.
  const { layers } = sessionOver([modelRoot, cellRoot(streamed, 0, 0, 3)])
  assert.deepEqual(layers(), [1, 0], 'the model added second on top')
})

test('two meshes of one streamed model in one plane are stacked by their ranks in the file', () => {
  const [model] = enteredNodes(1)
  // The later mesh of the file joins first.
  const { layers } = sessionOver([cellRoot(model, 5, 1, 4), cellRoot(model, 2, 0, 3)])
  assert.deepEqual(layers(), [1, 0], 'the later mesh of the file on top')
})

test('two copies of one mesh keep the order of their rows past two million numbers taken', () => {
  const before = placedCount()
  placedCount(2 ** 21 + 7)
  try {
    const [model] = enteredNodes(1)
    const rows = {}
    rowsPlacedBy(rows, [model, model])
    const { layers } = sessionOver([at(square(1, 4), rows, 1), at(square(0, 3), rows, 0)])
    assert.deepEqual(layers(), [1, 0], 'the later row on top')
  } finally {
    placedCount(before)
  }
})

test('a root of neither node nor placer takes no number as it moves', () => {
  const [node] = enteredNodes(1)
  const bare = square(0, 3)
  bare.pages[0].drawSource.node = undefined as never
  const other = square(1, 4)
  other.pages[0].drawSource.node = node as never
  const { rt } = sessionOver([bare, other])
  const taken = placedCount()
  for (let frame = 0; frame < 1000; frame++) {
    rt.vis.coplanar!.looked(0)
    flushCoplanarLayers(rt, {} as GPUDevice)
  }
  assert.equal(placedCount(), taken, 'no number taken by its moves')
})

test('a look at a row its placement let go, its file mesh in no world, takes no number', () => {
  const [model, other] = enteredNodes(2)
  const fileMesh = { parent: null, primitive: 'triangles', renderOrder: 0 }
  const placers: (Object3D | undefined)[] = [model]
  const rows = {}
  rowsPlacedBy(rows, placers)
  const row = at(square(0, 3), rows, 0)
  row.pages[0].drawSource.node = fileMesh as never
  const sheet = square(1, 4)
  sheet.pages[0].drawSource.node = other as never
  const { rt } = sessionOver([row, sheet])
  // The model destroyed: its row forgotten, drawing the file's mesh, looked at as it parks.
  placers[0] = undefined
  const taken = placedCount()
  rt.vis.coplanar!.looked(0)
  flushCoplanarLayers(rt, {} as GPUDevice)
  assert.equal(placedCount(), taken, 'no number taken by the look')
})

test('a row let go and seated again by the same node stays under the sheet added after it', () => {
  const [first, later] = enteredNodes(2)
  const [row, other] = [square(0, 3), square(1, 4)]
  row.pages[0].drawSource.node = first as never
  other.pages[0].drawSource.node = later as never
  const { rt, layers } = sessionOver([row, other])
  assert.deepEqual(layers(), [0, 1], 'the later on top')
  // A batch recycles a freed row: the first sheet seated on it again, the row reported reseated.
  rt.vis.coplanar!.seated(0)
  flushCoplanarLayers(rt, {} as GPUDevice)
  assert.deepEqual(layers(), [0, 1], 'still under the later')
})

test('two loaded models in one plane keep the order they were added in when the second file loads first', () => {
  // Each model's row draws the file's mesh, which never enters the world: the model placed it.
  const models = enteredNodes(2)
  const [rootA, rootB] = [square(0, 3), square(1, 4)].map((root, k) => {
    const rows = {}
    rowsPlacedBy(rows, [models[k]])
    return at(root, rows, 0)
  })
  // The second model's file loaded first: its root joins at rank 0.
  const { layers } = sessionOver([rootB, rootA])
  assert.deepEqual(layers(), [1, 0], 'the model added second on top')
})

test('two instances of one mesh in one plane are stacked by their rows, whichever joins first', () => {
  const node = { primitive: 'triangles', renderOrder: 0 }
  enteredWorld(node as unknown as Object3D)
  const rows = {}
  const [first, second] = [square(0, 3), square(1, 4)].map((root, index) => {
    root.pages[0].drawSource.node = node
    return at(root, rows, index)
  })
  const { layers } = sessionOver([second, first])
  assert.deepEqual(layers(), [1, 0], 'the later row on top')
})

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
