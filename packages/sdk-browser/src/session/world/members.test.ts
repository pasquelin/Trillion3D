// worldMembers.ts with the scene's own reports (`Object3D.add`, `remove`, the link a node enters a
// world with): who the world draws stays exact through a move between parents, a subtree edited
// while out of the world and brought back in the same burst, and a node destroyed in the world; a
// take says which loaded models entered and left.
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import { linkedScene } from './linkedScene.fixture.ts'
import { placedSerial } from '../../placement/coplanar/placedSerial.ts'
import { loadedModel, meshLinks } from './models/models.fixture.ts'

/** A scene whose link reports every changed parent to its members, as the world's does. */
function world() {
  const { scene, members } = linkedScene()
  return { scene, members, drawn: (mesh: Mesh) => members.meshes.has(mesh) }
}
const box = () => object.mesh(geometry.box(1, 1, 1))

test('a mesh moved between parents stays drawn when its former parent changes later', () => {
  const { scene, members, drawn } = world()
  const [a, b] = [object.group(), object.group()],
    mesh = box()
  scene.add(a, b)
  a.add(mesh)
  members.take()
  b.add(mesh)
  members.take()
  a.add(box())
  members.take()
  assert.equal(drawn(mesh), true, 'the former parent no longer lists it')
})

// The coplanar layers read that place (`placedSerial.ts`), told of it as it comes (`returns.ts`).
test('a mesh moved to another parent is placed after the others, as one gone and back is', () => {
  const { scene, members } = world()
  const [a, b] = [object.group(), object.group()],
    [first, second] = [box(), box()]
  const serial = (mesh: Mesh) => {
    const out = new Float64Array(2)
    placedSerial(out, mesh)
    return out[0]
  }
  scene.add(a, b)
  a.add(first, second)
  members.take()
  assert.ok(serial(first) < serial(second))
  b.add(first)
  members.take()
  assert.ok(serial(first) > serial(second), 'moved')
  a.remove(second)
  a.add(second)
  members.take()
  scene.remove(b)
  members.take()
  scene.add(b)
  members.take()
  assert.ok(serial(first) > serial(second), 'gone, then back: placed after')
})

test('a mesh added under a node out of the world, brought back in the same burst, is drawn', () => {
  const { scene, members, drawn } = world()
  const group = object.group(),
    inner = object.group(),
    mesh = box()
  scene.add(group)
  group.add(inner)
  members.take()
  scene.remove(group)
  inner.add(mesh)
  scene.add(group)
  const { added } = members.take()
  assert.deepEqual([drawn(mesh), added.includes(mesh)], [true, true])
})

test('a node destroyed in the world leaves it, its meshes with it, and nothing throws', () => {
  const { scene, members, drawn } = world()
  const group = object.group(),
    mesh = box()
  scene.add(group)
  group.add(mesh)
  members.take()
  group.add(object.group()) // heard, then destroyed before the world reads it
  group.destroy()
  const { removed } = members.take()
  assert.deepEqual([drawn(mesh), removed.includes(mesh)], [false, true])
})

test('a take says which loaded models entered and left — not one destroyed, its world’s watch says it —, a model moved between parents neither', () => {
  const { scene, members } = world()
  const [a, b] = [object.group(), object.group()]
  const { loaded: kept } = loadedModel(meshLinks(1)),
    { loaded: gone } = loadedModel(meshLinks(1))
  // Named, never printed whole: a model's graph is too large to print.
  const take = () => {
    const { added, removed } = members.take().models,
      named = (models: object[]) => models.map((model) => (model === kept ? 'kept' : 'gone'))
    return { added: named(added), removed: named(removed) }
  }
  scene.add(a, b)
  a.add(kept, gone)
  assert.deepEqual(take(), { added: ['kept', 'gone'], removed: [] })
  b.add(kept)
  assert.equal(members.drop(gone), true, 'a member')
  gone.destroy()
  assert.deepEqual(take(), { added: [], removed: [] }, 'the destroyed one none of the take’s')
  assert.equal(members.drop(gone), false, 'no member any more')
  scene.remove(b)
  assert.deepEqual(take(), { added: [], removed: ['kept'] })
})

test('the shape moves with each take that found a node entered, left or changed parent, never otherwise', () => {
  const { scene, members } = world()
  const [a, b] = [object.group(), object.group()],
    mesh = box()
  scene.add(a, b)
  a.add(mesh)
  members.take()
  const shape = members.shape
  members.take()
  mesh.position.x = 2
  members.take()
  assert.equal(members.shape, shape, 'a take with nothing moved among the parents, nor a pose')
  // Moved to another parent at the same world: where a model hangs may differ, the shape moves.
  b.add(mesh)
  assert.equal(members.shape, shape, 'read at the take')
  members.take()
  assert.equal(members.shape, shape + 1)
})

test('a drawn mesh moved to another parent is said moved, read again, never one that entered or left', () => {
  const { scene, members } = world()
  const [a, b] = [object.group(), object.group()],
    mesh = box()
  scene.add(a, b)
  a.add(mesh)
  members.take()
  b.add(mesh)
  const { added, removed, moved } = members.take()
  assert.deepEqual([added.length, removed.length, moved], [0, 0, [mesh]])
})

// Mutant: `retype` out of `cameBack`, red on each but a volume or a decal that stays one: the mesh is
// left where its former material put it.
const DOMAINS = {
  surface: () => material.meshStandard(),
  volume: () => material.volume(),
  decal: () => material.deferredDecal(),
}
type Domain = keyof typeof DOMAINS
for (const from of Object.keys(DOMAINS) as Domain[])
  for (const to of Object.keys(DOMAINS) as Domain[])
    test(`a ${from} removed, given a ${to} material and added back in one turn is a ${to} (#1787)`, () => {
      const { scene, members } = world()
      const group = object.group(),
        mesh = object.mesh(geometry.box(1, 1, 1), DOMAINS[from]()) as Mesh
      scene.add(group.add(mesh))
      members.take()
      scene.remove(group)
      mesh.material = DOMAINS[to]()
      scene.add(group)
      const { added, moved, removed } = members.take()
      const kept = { surface: members.meshes, volume: members.volumes, decal: members.decals }
      assert.deepEqual(
        (Object.keys(kept) as Domain[]).filter((domain) => kept[domain].has(mesh)),
        [to],
      )
      const was = from === 'surface',
        is = to === 'surface'
      assert.deepEqual(
        [added, moved, removed].map((list) => list.length),
        [is && !was, was && is, was && !is].map(Number),
      )
      assert.equal(members.pending, false, 'nothing left to read')
    })

test('only the nodes that came back are read again, and one that left again is not (#1787)', () => {
  const { scene, members, drawn } = world()
  const [back, still, gone] = [box(), box(), box()]
  scene.add(back, still, gone)
  members.take()
  scene.remove(back, gone)
  scene.add(back, gone)
  scene.remove(gone)
  const { added, moved, removed } = members.take()
  assert.deepEqual([added.length, removed.length, moved.length], [0, 1, 1])
  assert.ok(moved[0] === back && removed[0] === gone && !drawn(gone))
  assert.deepEqual(members.take().moved, [], 'read again once')
})

test('a mesh that came back in one turn, then left, is held by nothing of the members (#1787)', async () => {
  const { scene, members } = world()
  const ref = (() => {
    const mesh = box()
    scene.add(mesh)
    members.take()
    scene.remove(mesh)
    mesh.geometry = geometry.box(2, 1, 1)
    scene.add(mesh)
    assert.equal(members.take().moved.length, 1)
    scene.remove(mesh)
    scene.add(mesh)
    scene.remove(mesh)
    members.take()
    return new WeakRef(mesh)
  })()
  assert.ok(await collectUntil(() => !ref.deref()), 'the mesh let go')
  assert.equal(members.meshes.size, 0)
})
