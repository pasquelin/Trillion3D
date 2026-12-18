// What the journal-followed objects' tests share (`undersideObjectsJournals.test.ts`,
// `undersideObjectsJournalsChanges.test.ts`): a world, counted objects and an image of them.
import assert from 'node:assert/strict'
import * as geometry from '../../../../../../sdk-core/src/world/geometry/basic.ts'
import { material } from '../../../../../../sdk-core/src/world/material/index.ts'
import { Mesh } from '../../../../../../sdk-core/src/world/object/mesh.ts'
import { Object3D } from '../../../../../../sdk-core/src/world/object/object3d.ts'
import type { SceneLink } from '../../../../../../sdk-core/src/world/object/sceneLink.ts'
import { RevisedSet } from '../../../../../../sdk-core/src/runtime/revisedSet.ts'
import type { LoadedModel } from '../../../../session/world/models/loadedModel.ts'
import { type UndersideObjects } from './undersideObjects.ts'

/** A world as the objects see it: a root its link hangs every node under in, and the world's
 *  lists of meshes and models, which count their changes. */
export function world() {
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

export function counted<T extends Object3D>(node: T) {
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
export function box(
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
export function model(parent: Object3D, models: Set<LoadedModel>, x: number) {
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
export function image(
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
