// The restitution threshold written on a live world (`world.physics.restitutionThreshold`) reaches
// the module's next step through the worker, in order, the session kept: the same box landing at
// 1 m/s lands dead past 2 m/s and bounces whole under it. Run whole, page and worker, on the
// committed module (`liveWorld.fixture.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { box } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { rounded } from '../bodyPushes.fixture.ts'
import { ground, liveWorld } from './liveWorld.fixture.ts'

test('the restitution threshold written live is the next step’s: a landing dead past it, whole under it', async () => {
  const world = await liveWorld()
  try {
    const floor = ground()
    floor.physics!.restitution = 1
    const crate = new Mesh(box(1, 1, 1), new Material('meshStandard'))
    crate.position.set(0, 2, -20)
    const still = { linear: 0, angular: 0 }
    crate.physics = { type: 'dynamic', mass: 10, gravityScale: 0, damping: still }
    Object.assign(crate.physics!, { restitution: 1, friction: 0 })
    world.scene.add(floor, crate)
    world.frame()
    /** The crate put 0.5 mm into the floor falling at 1 m/s, one frame drawn: its speed up after. */
    const land = () => {
      crate.position.y = 0.4995
      crate.physics!.velocity.set(0, -1, 0)
      world.frame()
      return rounded(crate.physics!.velocity)[1]
    }
    world.physics.handle.restitutionThreshold = 120
    assert.equal(land(), 0, 'past 2 m/s at 1/60 s, dead')
    world.physics.handle.restitutionThreshold = 0
    assert.equal(land(), 1, 'the same session, it bounces whole')
    assert.equal(world.physics.handle.error, null)
  } finally {
    world.restore()
  }
})
