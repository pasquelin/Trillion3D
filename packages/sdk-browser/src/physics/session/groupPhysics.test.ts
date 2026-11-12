// A group has no shape of its own, so it is never a body (`Group.physics`): a body set on one is
// refused at the write, naming it, whatever it holds — meshes, nothing, or groups alone —, never
// inside a frame, where a throw would stop the loop; the meshes it holds are bodies of their own.
import test from 'node:test'
import assert from 'node:assert/strict'
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { box } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { Group, type Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { liveOptions } from './liveOptions.fixture.ts'

/** A box mesh, a static body when `body`. */
function piece(body: boolean) {
  const mesh = new Mesh(box(1, 1, 1), new Material('meshStandard'))
  if (body) mesh.physics = 'static'
  return mesh
}

/** What a group holds: meshes — one a body of its own —, nothing, or groups alone. */
const HOLDINGS: Record<string, () => Object3D[]> = {
  meshes: () => [piece(true), piece(false)],
  nothing: () => [],
  groups: () => [new Group(), new Group()],
}

test('a body set on a group is refused at the write, naming it, whatever it holds; the frames go on, its meshes bodies of their own', async () => {
  for (const [holds, children] of Object.entries(HOLDINGS)) {
    const world = await liveOptions({ budget: { bodies: 8 } })
    try {
      const group = new Group()
      group.name = `crates of ${holds}`
      const held = children()
      for (const child of held) group.add(child)
      world.scene.add(group)
      const refused = (error: unknown) =>
        error instanceof EngineError &&
        error.code === 'PHYSICS_FAILED' &&
        error.message.includes(`"${group.name}"`)
      assert.throws(() => (group.physics = { type: 'dynamic', mass: 2 }), refused, holds)
      assert.equal(group.physics, null, `${holds}: no body`)
      group.physics = null
      world.frame(1 / 60)
      world.frame(1 / 60)
      assert.equal(world.physics.handle.error, null, `${holds}: nothing failed in a frame`)
      const bodies = held.filter((child) => child instanceof Mesh && child.physics)
      const session = world.physics.session()!
      for (const body of bodies) assert.notEqual(session.engineIdOf(body), -1, `${holds}: its mesh`)
    } finally {
      world.restore()
    }
  }
})
