// The objects of a world that clear its grass followed by the engine's journals (`undersideObjects.ts`):
// an image where nothing moved looks at no object, and every change — a move, a parent hidden, a
// material or a geometry replaced or written, copies written, an object added, removed or destroyed,
// a switch, a mark, waves or a skeleton set, a body, a pose of its own storage, a surface landing —
// makes the very sets a walk of every object at each image makes, image after image.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as geometry from '../../../../../../sdk-core/src/world/geometry/basic.ts'
import { material } from '../../../../../../sdk-core/src/world/material/index.ts'
import { Mesh } from '../../../../../../sdk-core/src/world/object/mesh.ts'
import { InstancedMesh } from '../../../../../../sdk-core/src/world/object/instancedMesh.ts'
import { Object3D } from '../../../../../../sdk-core/src/world/object/object3d.ts'
import { Matrix4 } from '../../../../../../sdk-core/src/world/math/matrix4.ts'
import { assignOffsetSwitches } from '../../../../../../sdk-core/src/world/object/offsetSwitches.ts'
import { markInternal } from '../../../../../../sdk-core/src/world/object/internalNode.ts'
import { noteContentWrite } from '../../../../../../sdk-core/src/scene/core/nodeEdits.ts'
import type { SceneLink } from '../../../../../../sdk-core/src/world/object/sceneLink.ts'
import { RevisedSet } from '../../../../../../sdk-core/src/runtime/revisedSet.ts'
import { Skeleton } from '../../../../../../sdk-core/src/world/animation/engine.ts'
import { WaterSurface } from '../../../../../../sdk-core/src/fluids/waterSurface.ts'
import { markHelper } from '../../../../session/world/helperMark.ts'
import type { LoadedModel } from '../../../../session/world/models/loadedModel.ts'
import { createUndersideObjects, type UndersideObjects } from './undersideObjects.ts'
import { landed } from './undersideObjects.fixture.ts'

/** A world as the objects see it: a root its link hangs every node under in, and the world's
 *  lists of meshes and models, which count their changes. */
function world() {
  const link: SceneLink = { pose() {}, posed() {}, structure() {}, content() {} }
  const root = new Object3D()
  root._link = link
  return { root, meshes: new RevisedSet<Mesh>(), models: new RevisedSet<LoadedModel>() }
}

/** The getter `name` of `node`'s class, wherever up its prototypes it lies. */
function getterOf(node: object, name: string) {
  for (let proto = Object.getPrototypeOf(node); proto; proto = Object.getPrototypeOf(proto)) {
    const got = Object.getOwnPropertyDescriptor(proto, name)?.get
    if (got) return got
  }
  throw new Error(name)
}

/** How many times an object was looked at: each look reads its `_alive` first. */
let looks = 0
function counted<T extends Object3D>(node: T) {
  const alive = getterOf(node, '_alive')
  Object.defineProperty(node, '_alive', {
    get() {
      looks++
      return alive.call(this) as boolean
    },
  })
  return node
}

/** A box mesh at x `x`, wearing `surface`, under `parent`, kept in `meshes`. */
function box(
  parent: Object3D,
  meshes: Set<Mesh>,
  x: number,
  surface = material.meshStandard({}),
  shape = geometry.box(1, 0.2, 1),
) {
  const mesh = counted(new Mesh(shape, surface))
  mesh.position.set(x, 0, 0)
  parent.add(mesh)
  meshes.add(mesh)
  return mesh
}

/** A model of one unit triangle at x `x` under `parent`, kept in `models`: a node of the page's
 *  tree that answers what the objects read of a model. */
function model(parent: Object3D, models: Set<LoadedModel>, x: number) {
  const node = counted(new Object3D())
  Object.assign(node, {
    materials: [],
    _dressVersion: 0,
    record: { scene: { source: new Mesh(undefined, material.meshStandard({})) } },
    surface: async () => ({
      positions: Float32Array.from([0, 0, 0, 1, 0, 0, 0, 0, 1]),
      indices: Uint32Array.from([0, 1, 2]),
    }),
  })
  node.position.set(x, 0, 3)
  parent.add(node)
  const loaded = node as unknown as LoadedModel
  models.add(loaded)
  return loaded
}

/** A shape and the set it is in, as numbers: its placements, its triangles' count and box. */
const keyOf = (shape: UndersideObjects['auto']['shapes'][number]) =>
  [...shape.placements, shape.count, shape.indices.length, ...Array.from(shape.box)].join(',')
const keys = (set: UndersideObjects['auto']) => set.shapes.map(keyOf).sort()

/**
 * `objects` brought level with `meshes` and `models` at an image, beside `walked`, a second set of
 * objects handed copies of the lists — walked whole at each image, as before the journals —: both
 * say they changed alike and hold the same shapes. How many objects `objects` looked at.
 */
function image(
  objects: UndersideObjects,
  walked: UndersideObjects,
  meshes: Set<Mesh>,
  models: Set<LoadedModel>,
  root: Object3D,
  what: string,
) {
  root.updateMatrixWorld()
  const before = looks
  const moved = objects.update(models, meshes)
  const read = looks - before
  const again = walked.update([...models], [...meshes])
  assert.equal(moved, again, `${what}: changed alike`)
  assert.deepEqual(keys(objects.auto), keys(walked.auto), `${what}: auto`)
  assert.deepEqual(keys(objects.clear), keys(walked.clear), `${what}: clear`)
  return read
}

test('an image where nothing moved looks at no object; one moved is looked at alone', async () => {
  const { root, meshes, models } = world()
  const group = new Object3D()
  root.add(group)
  const all = [0, 1, 2, 3, 4, 5].map((x) => box(group, meshes, x))
  model(group, models, 0)
  const objects = createUndersideObjects(),
    walked = createUndersideObjects()
  const step = (what: string) => image(objects, walked, meshes, models, root, what)
  step('first')
  await landed()
  step('landed')
  for (let k = 0; k < 10; k++) assert.equal(step(`still ${k}`), 0, 'no object looked at')
  all[2].position.x = 9
  assert.equal(step('one moved'), 1)
  assert.equal(step('still again'), 0)
})

test('a camera and an unrelated node moving every image look at no object', () => {
  const { root, meshes, models } = world()
  for (let x = 0; x < 8; x++) box(root, meshes, x)
  const eye = new Object3D()
  root.add(eye)
  const objects = createUndersideObjects(),
    walked = createUndersideObjects()
  image(objects, walked, meshes, models, root, 'first')
  for (let k = 0; k < 5; k++) {
    eye.position.z = k
    eye.visible = k % 2 === 0
    assert.equal(image(objects, walked, meshes, models, root, `eye ${k}`), 0)
  }
})

test('each change makes the sets a walk of every object makes', async () => {
  const { root, meshes, models } = world()
  const group = new Object3D(),
    inner = new Object3D()
  root.add(group)
  group.add(inner)
  const glass = material.meshStandard({ transparent: true, opacity: 0.5 })
  const plain = box(group, meshes, 0),
    worn = box(inner, meshes, 2),
    shaped = box(inner, meshes, 4),
    switched = box(group, meshes, 6)
  const rock = model(inner, models, 1)
  // Meshes alone under it: a model destroyed leaves its world's list at once (`members.ts`, `drop`).
  const doomed = new Object3D()
  group.add(doomed)
  box(doomed, meshes, 8)
  box(doomed, meshes, 9)
  const copies = counted(new InstancedMesh(geometry.box(1, 1, 1), material.meshStandard({}), 4))
  copies.count = 2
  group.add(copies)
  meshes.add(copies)
  const objects = createUndersideObjects(),
    walked = createUndersideObjects()
  const step = (what: string) => image(objects, walked, meshes, models, root, what)
  step('first')
  await landed()
  step('the model landed')
  const at = new Matrix4()
  const changes: [string, () => void][] = [
    ['a mesh moved', () => (plain.position.x = 11)],
    ['a parent moved', () => (group.position.z = 3)],
    ['a parent hidden', () => (inner.visible = false)],
    ['a parent shown', () => (inner.visible = true)],
    ['a material replaced', () => (worn.material = glass)],
    ['a material worn written', () => (glass.transparent = false)],
    ['a material worn written back', () => (glass.transparent = true)],
    ['a list of materials', () => (worn.material = [material.meshStandard({}), glass])],
    ['a member of the list replaced', () => ((worn.material as unknown[])[1] = plain.material)],
    ['a geometry replaced', () => (shaped.geometry = geometry.box(3, 1, 3))],
    [
      'a geometry written',
      () => {
        const position = shaped.geometry.attributes.position
        ;(position.array as Float32Array)[0] = -5
        position.needsUpdate = true
      },
    ],
    ['waves set once hung', () => (shaped.waves = new WaterSurface({ level: 0, waves: [] }))],
    ['waves unset', () => (shaped.waves = undefined)],
    ['a skeleton set once hung', () => (shaped.skeleton = new Skeleton([new Object3D()]))],
    ['no skeleton', () => (shaped.skeleton = undefined)],
    ['an exception: keep', () => assignOffsetSwitches(switched, { grassUnder: 'keep' })],
    ['forced: clear', () => assignOffsetSwitches(switched, { grassUnder: 'clear' })],
    ['movable', () => assignOffsetSwitches(plain, { mobility: 'movable' })],
    ['a copy placed', () => copies.setMatrixAt(1, at.makeTranslation(0, 0, 8))],
    ['the copies counted', () => (copies.count = 4)],
    ['a copy hidden', () => copies.setVisibleAt(3, false)],
    [
      'the copies written by hand',
      () => {
        copies.instanceMatrix.array[12] = 20
        copies.instanceMatrix.needsUpdate = true
      },
    ],
    ['a body', () => (plain.physics = 'dynamic')],
    ['no body', () => (plain.physics = null)],
    ['a model moved', () => ((rock as unknown as Object3D).position.x = 5)],
    ['a model kept', () => assignOffsetSwitches(rock, { grassUnder: 'keep' })],
    ['a model shown again', () => assignOffsetSwitches(rock, { grassUnder: 'auto' })],
    [
      'a model dressed',
      () => {
        ;(rock as unknown as { _dressVersion: number })._dressVersion++
        noteContentWrite(rock)
      },
    ],
    ['a node marked the engine’s own once hung', () => markInternal(shaped)],
    ['a parent marked a helper once hung', () => markHelper(inner)],
    [
      'a mesh added',
      () => {
        box(root, meshes, 13)
      },
    ],
    ['a mesh removed from the list', () => meshes.delete(switched)],
    [
      'a parent taken out of the scene, the lists not yet told',
      () => {
        group.removeFromParent()
      },
    ],
    ['the parent hung back', () => root.add(group)],
    [
      'a node destroyed, the lists not yet told',
      () => {
        doomed.destroy()
      },
    ],
  ]
  for (const [what, change] of changes) {
    change()
    step(what)
    step(`${what}, then still`)
  }
})

test("a mesh out of a world, one whose matrix was handed out, and a model's surface on its way are looked at at each image", async () => {
  const { root, meshes, models } = world()
  const outside = counted(new Mesh(geometry.box(1, 0.2, 1), material.meshStandard({})))
  meshes.add(outside)
  const pulled = box(root, meshes, 3)
  void pulled.matrix
  const objects = createUndersideObjects(),
    walked = createUndersideObjects()
  const step = (what: string) => image(objects, walked, meshes, models, root, what)
  step('first')
  assert.equal(step('still'), 2, 'the two looked at again')
  // Out of a world, its geometry is heard by none: read at the next image all the same.
  const position = outside.geometry.attributes.position
  ;(position.array as Float32Array)[0] = -4
  position.needsUpdate = true
  step('a mesh out of a world written')
  // Storage of its own, written unannounced: taken in by the read of its world.
  const own = Float64Array.from(pulled.matrix.elements)
  pulled.matrixAutoUpdate = false
  pulled.matrix.elements = own
  own[12] = 30
  step('a matrix of its own storage written')
  const rock = model(root, models, 0)
  step('a model added')
  assert.ok(step('its surface on its way') >= 3)
  await landed()
  step('its surface landed')
  void rock
})

test('a journal overrun walks every object, and makes the same sets', () => {
  const { root, meshes, models } = world()
  const moved = box(root, meshes, 0)
  box(root, meshes, 2)
  const objects = createUndersideObjects(),
    walked = createUndersideObjects()
  image(objects, walked, meshes, models, root, 'first')
  const spin = new Object3D()
  root.add(spin)
  for (let k = 0; k < 40000; k++) {
    spin.position.x = k
    spin.updateMatrixWorld()
  }
  moved.position.x = 7
  assert.equal(image(objects, walked, meshes, models, root, 'past the ring'), 2, 'walked whole')
})
