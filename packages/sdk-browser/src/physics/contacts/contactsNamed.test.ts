// A contact names its other side as a scene query does (`emitContacts`): a ragdoll's part by its
// model, as Unreal's hit names the skeletal mesh component its physics asset's body is of, and the
// part it met (`ContactEvent.part`), the very part a hit then strikes. Run whole, page and worker,
// on the committed module (`liveWorld.fixture.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { box } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { XYZLike } from '../../../../sdk-core/src/world/math/likes.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { humanoid } from '../ragdoll/ragdollHumanoid.fixture.ts'
import { makeRagdoll } from '../ragdoll/ragdollCode.ts'
import type { RagdollPartControl } from '../ragdoll/ragdollTypes.ts'
import { ground, liveWorld } from '../session/liveWorld.fixture.ts'

test("a crate dropped on a ragdoll's head is told it met the ragdoll's model and its head, the part a hit there strikes", async () => {
  const world = await liveWorld()
  try {
    const floor = ground()
    // Standing as animated, its head's top 1.95 m up; the crate over it. Its model has no cook to
    // read: its ragdoll runs all the same (`model.collision`).
    const { model } = humanoid()
    model.collision = false
    world.scene.add(floor, model)
    const ragdoll = makeRagdoll(model)
    const crate = new Mesh(box(0.3, 0.3, 0.3), new Material('meshStandard'))
    crate.position.set(0, 2.5, 0)
    crate.physics = { mass: 2 }
    // What each contact named, told apart by identity: an assertion never prints a model whole.
    const met: string[] = []
    const named = (other: Object3D | null) =>
      other === model ? 'model' : other === floor ? 'ground' : (other?.name ?? 'nothing')
    const first: { part?: RagdollPartControl; point?: XYZLike } = {}
    crate.physics!.on('contact', ({ other, part, point }) => {
      if (other === model && !met.includes('model')) Object.assign(first, { part, point })
      met.push(named(other))
    })
    world.scene.add(crate)
    world.frames(60)
    assert.equal(met[0], 'model', 'its first contact, the head, names the model')
    assert.ok(!met.includes('nothing'), `no contact names nothing: ${met}`)
    const head = ragdoll.part('head')
    assert.ok(first.part === head, `its head is named, not ${first.part?.role ?? 'none'}`)
    assert.ok(
      ragdoll.hit(first.point!, { x: 0, y: -1, z: 0 }, first.part) === head,
      'a hit there strikes the part named',
    )
  } finally {
    world.restore()
  }
})
