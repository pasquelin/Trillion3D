// The penetration slop written on a live world (`world.physics.penetrationSlop`) reaches the
// module's next step through the worker, in order, the session kept: a weightless crate put 1.5 cm
// into the floor is pressed out to the default slop, and stays in under a deeper slop written live.
// Run whole, page and worker, on the committed module (`liveWorld.fixture.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_PENETRATION_SLOP } from '../../../../sdk-core/src/physics/options.ts'
import { box } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { ground, liveWorld } from './liveWorld.fixture.ts'

/** How deep the crate is put into the floor, m: past the default slop, short of the one written
 *  over it; the slop written; how near each depth it ends, m; the frames it is left. */
const SUNK = 0.015
const SLOP = 0.02
const NEAR = 0.002
const LEFT = 30

test('the penetration slop written live is the next step’s: a crate sunk past the default is pressed out to it, kept in under a deeper one', async () => {
  const world = await liveWorld()
  try {
    const crate = new Mesh(box(1, 1, 1), new Material('meshStandard'))
    const still = { linear: 0, angular: 0 }
    crate.physics = { type: 'dynamic', mass: 10, gravityScale: 0, damping: still }
    world.scene.add(ground(), crate)
    /** The crate put `SUNK` into the floor at rest, `LEFT` frames run: how deep it stands. */
    const sunk = () => {
      crate.position.set(0, 0.5 - SUNK, -20)
      crate.physics!.velocity.set(0, 0, 0)
      for (let frame = 0; frame < LEFT; frame++) world.frame()
      return 0.5 - crate.position.y
    }
    assert.equal(world.physics.handle.penetrationSlop, DEFAULT_PENETRATION_SLOP)
    const pressed = sunk()
    assert.ok(
      Math.abs(pressed - DEFAULT_PENETRATION_SLOP) <= NEAR,
      `pressed out to ${pressed} m in, the default slop ${DEFAULT_PENETRATION_SLOP}`,
    )
    world.physics.handle.penetrationSlop = SLOP
    const kept = sunk()
    assert.ok(Math.abs(kept - SUNK) <= NEAR, `under a slop of ${SLOP} m it stays ${kept} m in`)
    assert.throws(() => (world.physics.handle.penetrationSlop = 0.2), RangeError, 'past 0.1 m')
    assert.equal(world.physics.handle.penetrationSlop, SLOP, 'a refused one leaves the last')
    assert.equal(world.physics.handle.error, null)
  } finally {
    world.restore()
  }
})
