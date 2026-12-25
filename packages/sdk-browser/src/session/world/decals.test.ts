// A mesh wearing a decal material is no surface of the world but a decal of its session: kept apart
// by its members, written to the session's store with its box and its material's values, removed
// once hidden.
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { createSceneDecalStore } from '../../../../sdk-core/src/scene/decal/store.ts'
import { placedSerial } from '../../placement/coplanar/placedSerial.ts'
import { createWorldDecals } from './decals.ts'
import type { MeshRefusal } from './meshRecords.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { createExplorerDecalApi } from '../../api/decalApi.ts'
import { linkedScene } from './linkedScene.fixture.ts'
import { Matrix4 } from '../../../../sdk-core/src/world/math/matrix4.ts'

const world = linkedScene

/** A session's decal calls over a real store, the engine counting the reads of it asked. */
function session() {
  const store = createSceneDecalStore()
  const engine = { asked: 0, refreshFogVolumes: () => void engine.asked++ }
  return {
    store,
    engine,
    ...createExplorerDecalApi({ check() {}, store, engine: engine as never }),
  }
}

/** `node` in a linked scene, taken by its members, a session's decal calls (`session`), and the
 *  decals the members keep in its store, each refusal said through `report` — by default kept in
 *  `refused`, in order. */
function decalsOf(node: Object3D, report?: MeshRefusal) {
  const { scene, members } = world()
  scene.add(node)
  members.take()
  const refused: unknown[] = []
  const decals = createWorldDecals(
    members.decals,
    report ?? ((_mesh, error) => void refused.push(error)),
  )
  return { api: session(), decals, refused }
}

test('a mesh wearing a decal material is a decal, not a drawn mesh, and moves back once retyped', () => {
  const { scene, members } = world()
  const decal = object.mesh(geometry.box(2, 1, 0.5), material.deferredDecal({ color: 0xff0000 }))
  scene.add(decal)
  members.take()
  assert.ok(members.decals.has(decal))
  assert.ok(!members.meshes.has(decal))
  decal.material = material.meshStandard()
  members.retype(decal)
  const { added } = members.take()
  assert.ok(members.meshes.has(decal) && !members.decals.has(decal))
  assert.deepEqual(added, [decal])
  // Drawn as a surface from here, it is placed from here: the coplanar layers read that place (#1679).
  assert.ok(placedSerial(new Float64Array(2), decal), 'no place in the scene’s order')
})

test('the session holds each shown decal mesh with its box, its values and its order, none once hidden', () => {
  const decal = object.mesh(
    geometry.box(2, 1, 0.5),
    material.deferredDecal({ color: 0xff0000, opacity: 0.25, blending: 'alphaComposite' }),
  )
  decal.position.set(3, 0, 0)
  decal.renderOrder = 2
  const { api, decals, refused } = decalsOf(decal)
  decals.sync(api)
  const [held] = [...api.store.values]
  assert.equal(api.store.count, 1)
  assert.deepEqual(held.boundsMin, [-1, -0.5, -0.25])
  assert.deepEqual(held.boundsMax, [1, 0.5, 0.25])
  assert.equal(held.matrix[12], 3, 'placed by its pose')
  assert.deepEqual(held.color, [1, 0, 0])
  assert.equal(held.opacity, 0.25)
  assert.equal(held.blend, 'alphaComposite')
  assert.equal(held.sortOrder, 2)
  const revision = api.store.revision
  decals.sync(api)
  assert.equal(api.store.revision, revision, 'nothing moved, nothing written')
  // Nor the scene told: a still scene with a decal rests.
  assert.equal(api.engine.asked, 1, 'the engine asked to read the store once, at the add')
  decal.position.x = 4
  decals.sync(api)
  assert.equal(api.engine.asked, 2, 'a decal moved: read again')
  decal.visible = false
  decals.sync(api)
  assert.equal(api.store.count, 0)
  assert.deepEqual(refused, [])
})

test('a decal of a flat box is refused once, and holds nothing in the session', () => {
  const flat = object.mesh(geometry.plane(1, 1), material.deferredDecal())
  const { api, decals, refused } = decalsOf(flat)
  decals.sync(api)
  decals.sync(api)
  assert.equal(api.store.count, 0)
  assert.equal(refused.length, 1)
  assert.match(String(refused[0]), /no extent/)
})

test('an instanced decal mesh is one decal a placement it draws: one hidden is left out, back once shown', () => {
  const red = material.deferredDecal({ color: 0xff0000 })
  const stamps = object.instanced(geometry.box(1, 1, 1), red, 3)
  for (let at = 0; at < 3; at++) stamps.setMatrixAt(at, new Matrix4().makeTranslation(at, 0, 0))
  const { api, decals } = decalsOf(stamps)
  const placedAt = () => [...api.store.values].map((held) => held.matrix[12]).sort((a, b) => a - b)
  decals.sync(api)
  assert.deepEqual(placedAt(), [0, 1, 2])
  stamps.setVisibleAt(1, false)
  decals.sync(api)
  assert.deepEqual(placedAt(), [0, 2])
  stamps.setVisibleAt(1, true)
  decals.sync(api)
  assert.deepEqual(placedAt(), [0, 1, 2])
})

test('a report that throws leaves no identifier behind: the decal is added once its box has extent', () => {
  const flat = object.mesh(geometry.plane(1, 1), material.deferredDecal())
  let throws = true
  const { api, decals } = decalsOf(flat, () => {
    if (throws) throw new Error('the report failed')
  })
  assert.throws(() => decals.sync(api), /the report failed/)
  throws = false
  flat.geometry = geometry.box(1, 1, 1)
  decals.sync(api)
  assert.equal(api.store.count, 1, 'added, not set under an identifier the store never held')
})

test('a decal the host removed itself is said, the next ones still removed once the mesh hides', () => {
  const stamps = object.instanced(geometry.box(1, 1, 1), material.deferredDecal(), 3)
  const { api, decals, refused } = decalsOf(stamps)
  decals.sync(api)
  api.removeDecal('world-decal-2')
  stamps.visible = false
  decals.sync(api)
  assert.equal(api.store.count, 0, 'the third decal removed too')
  assert.equal(refused.length, 1)
  assert.match(String(refused[0]), /world-decal-2/)
})

test('a refusal whose report throws is still said once', () => {
  let said = 0
  const { api, decals } = decalsOf(
    object.mesh(geometry.plane(1, 1), material.deferredDecal()),
    () => {
      said++
      throw new Error('the report failed')
    },
  )
  assert.throws(() => decals.sync(api), /the report failed/)
  decals.sync(api)
  assert.equal(said, 1)
})
