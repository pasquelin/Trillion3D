// The objects of a world that clear its grass: `auto` where fixed and opaque, `clear` always,
// `keep` never; hidden ones, see-through ones, moving ones and the engine's own none; a model
// looked at in O(1) at an image, a new shape where it changed alone.
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../../../../../../sdk-core/src/world/material/index.ts'
import { Mesh } from '../../../../../../sdk-core/src/world/object/mesh.ts'
import type { Geometry } from '../../../../../../sdk-core/src/world/geometry/geometry.ts'
import * as geometry from '../../../../../../sdk-core/src/world/geometry/basic.ts'
import { assignOffsetSwitches } from '../../../../../../sdk-core/src/world/object/offsetSwitches.ts'
import { markInternal } from '../../../../../../sdk-core/src/world/object/internalNode.ts'
import type { LoadedModel } from '../../../../session/world/models/loadedModel.ts'
import { createUndersideObjects } from './undersideObjects.ts'

let rank = 0

/** A model standing at x `x`, of one unit triangle, wearing `surface` (opaque by default). */
function model(x: number, surface = material.meshStandard({})) {
  const source = new Mesh(undefined, surface)
  const node = {
    index: rank++,
    _alive: true,
    visible: true,
    parent: null,
    _worldVersion: 1,
    materials: [],
    matrixWorld: { elements: Float64Array.from([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, 0, 1]) },
    record: { scene: { source } },
    surface: async () => ({
      positions: Float32Array.from([0, 0, 0, 1, 0, 0, 0, 0, 1]),
      indices: Uint32Array.from([0, 1, 2]),
    }),
  }
  return node as unknown as LoadedModel & { _worldVersion: number; visible: boolean }
}

/** The surfaces' reads landed. */
const landed = () => new Promise((done) => setTimeout(done, 0))

/** `objects`' sets after their surfaces landed: the x of each shape of `auto` and of `clear`. */
async function setsOf(models: LoadedModel[]) {
  const objects = createUndersideObjects()
  objects.update(models)
  await landed()
  objects.update(models)
  const xs = (set: typeof objects.auto) => set.shapes.map((s) => s.placements[12]).sort()
  return { objects, auto: xs(objects.auto), clear: xs(objects.clear) }
}

test('auto clears where fixed and opaque, clear always, keep never', async () => {
  const plain = model(0),
    cleared = model(1, material.meshStandard({ transparent: true, opacity: 0.4 })),
    kept = model(2),
    glass = model(3, material.meshStandard({ transparent: true, opacity: 0.4 })),
    cutout = model(4, material.meshStandard({ alphaTest: 0.5 })),
    moving = model(5)
  assignOffsetSwitches(cleared, { grassUnder: 'clear' })
  assignOffsetSwitches(kept, { grassUnder: 'keep' })
  assignOffsetSwitches(moving, { mobility: 'movable' })
  const { auto, clear } = await setsOf([plain, cleared, kept, glass, cutout, moving])
  assert.deepEqual(auto, [0, 1], 'auto: the plain rock, and the one set clear')
  assert.deepEqual(clear, [1], 'clear alone: the one set clear, see-through as it is')
})

test('hidden objects and the engine’s own clear nothing', async () => {
  const hidden = model(0),
    own = model(1)
  hidden.visible = false
  markInternal(own as never)
  const { auto } = await setsOf([hidden, own, model(2)])
  assert.deepEqual(auto, [2])
})

test('an image where no model changed changes nothing; a moved model gets a new shape alone', async () => {
  const a = model(0),
    b = model(1)
  const { objects } = await setsOf([a, b])
  const [first, second] = objects.auto.shapes,
    revision = objects.auto.revision
  assert.equal(objects.update([a, b]), false)
  assert.equal(objects.auto.revision, revision)
  b._worldVersion++
  ;(b.matrixWorld.elements as Float64Array)[12] = 7
  assert.equal(objects.update([a, b]), true)
  assert.equal(objects.auto.revision, revision + 1)
  assert.ok(objects.auto.shapes.includes(first), 'the still one kept as it was')
  assert.ok(!objects.auto.shapes.includes(second), 'the moved one made anew')
  // A switch set to keep takes it out; a model gone takes it out too.
  assignOffsetSwitches(a, { grassUnder: 'keep' })
  objects.update([a, b])
  assert.equal(objects.auto.shapes.length, 1)
  objects.update([])
  assert.equal(objects.auto.shapes.length, 0)
})

/** A page's mesh of `geometry` standing at x `x`, wearing `surface`, its world read. */
function pageMesh(x: number, shape: Geometry, surface = material.meshStandard({})) {
  const mesh = new Mesh(shape, surface)
  mesh.position.set(x, 0, 0)
  mesh.updateMatrixWorld()
  return mesh
}

test("a page's mesh clears by its drawn triangles, read once a geometry's version, fixed and opaque as a model", async () => {
  const slab = geometry.box(2, 0.2, 2),
    plain = pageMesh(0, slab),
    glass = pageMesh(4, slab, material.meshStandard({ transparent: true, opacity: 0.4 })),
    moving = pageMesh(8, slab)
  assignOffsetSwitches(moving, { mobility: 'movable' })
  const objects = createUndersideObjects()
  objects.update([], [plain, glass, moving])
  assert.deepEqual(
    objects.auto.shapes.map((s) => s.placements[12]),
    [0],
    'the plain slab alone',
  )
  const [shape] = objects.auto.shapes
  assert.equal(shape.positions, slab.attributes.position.array, 'its positions read, not copied')
  assert.equal(shape.indices.length, slab.index!.array.length)
  assert.deepEqual(Array.from(shape.box), [-1, -0.1, -1, 1, 0.1, 1])
  // An image where nothing changed reads nothing again.
  assert.equal(objects.update([], [plain, glass, moving]), false)
  // Its geometry written: a new shape, read again.
  slab.translate(0, 1, 0)
  assert.equal(objects.update([], [plain, glass, moving]), true)
  assert.notEqual(objects.auto.shapes[0], shape)
  assert.equal(objects.auto.shapes[0].box[1], 0.9)
})

test('a material made see-through on a still object is heard at the next image, and made opaque again', async () => {
  const surface = material.meshStandard({}),
    mesh = pageMesh(0, geometry.box(1, 1, 1), surface)
  const rock = model(2)
  ;(rock as unknown as { _dressVersion: number })._dressVersion = 0
  const { objects } = await setsOf([rock])
  objects.update([rock], [mesh])
  assert.equal(objects.auto.shapes.length, 2)
  surface.transparent = true
  assert.equal(objects.update([rock], [mesh]), true, "the mesh's material written in place")
  assert.equal(objects.auto.shapes.length, 1)
  surface.transparent = false
  objects.update([rock], [mesh])
  assert.equal(objects.auto.shapes.length, 2, 'opaque again')
  // A model's dress written (`setMaterial`, or a worn material written in place): told by its
  // version, read at the next image.
  const dress = rock as unknown as { _dressVersion: number; record: { scene: { source: Mesh } } }
  ;(dress.record.scene.source.material as { transparent: boolean }).transparent = true
  dress._dressVersion++
  assert.equal(objects.update([rock], [mesh]), true, "the model's dress written")
  assert.equal(objects.auto.shapes.length, 1)
})
