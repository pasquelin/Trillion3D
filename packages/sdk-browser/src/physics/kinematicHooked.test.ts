// A kinematic body a page's per-step hook moves (`onStep`) reads the velocity its body runs at over
// each step: the hooks' moves go one step at a time (`stepEach`), each its own step's move, and the
// velocity is told as each step goes (`stepped`, `bodies/kinematicMoves.ts`) — not over the
// frame's steps from the moves the frame before sent, a frame late, twice or half the speed on a
// frame of two steps after one of one. Run whole, page and worker (`session/liveWorld.fixture.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { PHYSICS_STEP } from '../../../sdk-core/src/physics/options.ts'
import { box } from '../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../sdk-core/src/world/object/mesh.ts'
import { unevenFrames } from './bodyPushes.fixture.ts'
import { liveWorld } from './session/liveWorld.fixture.ts'

/** The slab's steady speed along x, m/s, and how far its velocity may stray from it, a share. */
const SPEED = 1.5
const SHARE = 1e-6

test("a kinematic body a per-step hook moves reads its speed at every frame, whatever the frame's steps", async () => {
  const world = await liveWorld()
  try {
    const slab = new Mesh(box(4, 0.5, 4), new Material('meshStandard'))
    slab.physics = { type: 'kinematic' }
    world.scene.add(slab)
    world.frame()
    let x = 0
    world.physics.handle.onStep((_step, dt) => {
      x += SPEED * dt
      slab.position.x = x
    })
    // Frames of one step and of two, as a display at 40 images a second gives them.
    const next = unevenFrames(1 / 40)
    let read = 0
    for (let f = 0; f < 200; f++) {
      world.frame(next())
      if (f < 4) continue
      const v = slab.physics!.velocity
      assert.ok(Math.abs(v.x / SPEED - 1) < SHARE, `frame ${f}: ${v.x} m/s`)
      assert.deepEqual([v.y, v.z], [0, 0], `frame ${f}`)
      read++
    }
    assert.equal(world.physics.handle.error, null)
    assert.equal(read, 196)
  } finally {
    world.restore()
  }
})

test('a step of no hook move after a moving one reads the kinematic body still', async () => {
  const world = await liveWorld()
  try {
    const slab = new Mesh(box(4, 0.5, 4), new Material('meshStandard'))
    slab.physics = { type: 'kinematic' }
    world.scene.add(slab)
    world.frame()
    let moving = true
    world.physics.handle.onStep((_step, dt) => {
      if (moving) slab.position.x += SPEED * dt
    })
    world.frames(10)
    assert.ok(Math.abs(slab.physics!.velocity.x / SPEED - 1) < SHARE)
    moving = false
    world.frames(3, undefined, 2 * PHYSICS_STEP)
    assert.equal(slab.physics!.velocity.x, 0)
  } finally {
    world.restore()
  }
})
