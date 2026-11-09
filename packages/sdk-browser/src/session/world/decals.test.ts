// A mesh wearing a decal material is no surface of the world but a decal of its session: kept apart
// by its members, written to the session's store with its box and its material's values, removed
// once hidden.
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import type { SceneLink } from '../../../../sdk-core/src/world/object/sceneLink.ts'
import type { SceneDecal } from '../../../../sdk-core/src/scene/decal/contracts.ts'
import { createSceneDecalStore } from '../../../../sdk-core/src/scene/decal/store.ts'
import { createWorldMembers } from './members.ts'
import { createWorldDecals } from './decals.ts'
import { Scene } from './scene.ts'

function world() {
  const scene = new Scene(),
    members = createWorldMembers(scene, () => {})
  scene._link = {
    pose: () => {},
    posed: () => {},
    structure: (parent: Object3D) => members.changed(parent),
    entered: (node: Object3D) => members.entered(node),
    content: () => {},
  } as SceneLink
  return { scene, members }
}

/** A session's decal calls over a real store. */
function session() {
  const store = createSceneDecalStore()
  return {
    store,
    addDecal: (decal: SceneDecal) => store.add(decal),
    setDecal: (id: string, patch: Partial<SceneDecal>) => store.set(id, patch),
    removeDecal: (id: string) => store.remove(id),
  }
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
})

test('the session holds each shown decal mesh with its box, its values and its order, none once hidden', () => {
  const { scene, members } = world()
  const decal = object.mesh(
    geometry.box(2, 1, 0.5),
    material.deferredDecal({ color: 0xff0000, opacity: 0.25, blending: 'alphaComposite' }),
  )
  decal.position.set(3, 0, 0)
  decal.renderOrder = 2
  scene.add(decal)
  members.take()
  const api = session()
  const refused: unknown[] = []
  const decals = createWorldDecals(members.decals, (_mesh, error) => void refused.push(error))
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
  decal.visible = false
  decals.sync(api)
  assert.equal(api.store.count, 0)
  assert.deepEqual(refused, [])
})

test('a decal of a flat box is refused once, and holds nothing in the session', () => {
  const { scene, members } = world()
  const flat = object.mesh(geometry.plane(1, 1), material.deferredDecal())
  scene.add(flat)
  members.take()
  const api = session()
  const refused: unknown[] = []
  const decals = createWorldDecals(members.decals, (_mesh, error) => void refused.push(error))
  decals.sync(api)
  decals.sync(api)
  assert.equal(api.store.count, 0)
  assert.equal(refused.length, 1)
  assert.match(String(refused[0]), /no extent/)
})
