// A body is made with the velocities its physics holds (`bodies.ts` `launches`): written before the
// frame that makes it — a ball launched as it is added, as Unreal's actor takes a velocity set the
// moment it spawns —, or its last step's when it is made again for a new mass. Run whole, page and
// worker, on the committed module (`liveWorld.fixture.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import type { PhysicsBodyOptions } from '../../../../sdk-core/src/physics/options.ts'
import { box, sphere } from '../../../../sdk-core/src/world/geometry/basic.ts'
import type { Geometry } from '../../../../sdk-core/src/world/geometry/geometry.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { rounded } from '../bodyPushes.fixture.ts'
import { liveWorld } from '../session/liveWorld.fixture.ts'

/** A weightless dynamic body of 4 kg at `x, y`, 20 m ahead of the eye, that nothing slows. */
function free(geometry: Geometry, x: number, y: number, options: PhysicsBodyOptions = {}) {
  const mesh = new Mesh(geometry, new Material('meshStandard'))
  mesh.position.set(x, y, -20)
  const still = { linear: 0, angular: 0 }
  mesh.physics = { type: 'dynamic', mass: 4, gravityScale: 0, damping: still, ...options }
  return mesh
}

test('a velocity written before the body is made launches it, linear and angular, even one made asleep; made again, it moves on', async () => {
  const world = await liveWorld()
  try {
    const ball = free(sphere(0.3), -3, 3),
      top = free(box(1, 1, 1), 0, 0),
      sleeper = free(box(1, 1, 1), 3, -3, { startAwake: false })
    // Written before the frame that makes the bodies: none of them has one yet.
    ball.physics!.velocity.set(10, 0, 0)
    top.physics!.angularVelocity.set(0, 3, 0)
    sleeper.physics!.velocity.set(0, 2, 0)
    world.scene.add(ball, top, sleeper)
    // Read as the frame that makes them ends, before the worker steps: made awake.
    let made = true
    world.frame(undefined, () => (made = sleeper.physics!.asleep))
    assert.equal(made, false, 'a launch makes awake a body that asks to start asleep')
    world.frames(29)
    assert.deepEqual(rounded(ball.physics!.velocity), [10, 0, 0], 'launched')
    assert.deepEqual(rounded(top.physics!.angularVelocity), [0, 3, 0], 'spinning')
    assert.deepEqual(rounded(top.physics!.velocity), [0, 0, 0], 'in place')
    assert.equal(sleeper.physics!.asleep, false, 'and it stays so')
    assert.deepEqual(rounded(sleeper.physics!.velocity), [0, 2, 0])
    // A new mass makes the body again, where and as it moves, as Unreal's body keeps its velocity.
    ball.physics!.mass = 8
    world.frames(10)
    assert.deepEqual(rounded(ball.physics!.velocity), [10, 0, 0], 'made again, it moves on')
  } finally {
    world.restore()
  }
})

test('an impulse pushed before the body is made moves it as it is made, summed, waking one made asleep; a zero one is none', async () => {
  const world = await liveWorld()
  try {
    const pushed = free(box(1, 1, 1), -3, 0, { startAwake: false }),
      twice = free(box(1, 1, 1), 0, 0),
      naught = free(box(1, 1, 1), 3, 0, { startAwake: false })
    // Pushed before the frame that makes the bodies, as a page pushes what it has just added.
    pushed.physics!.applyImpulse(8, 0, 0)
    twice.physics!.applyImpulse(0, 4, 0)
    twice.physics!.applyImpulse({ x: 0, y: 4, z: 0 })
    naught.physics!.applyImpulse(0, 0, 0)
    world.scene.add(pushed, twice, naught)
    // Read as the frame that makes them ends, before the worker steps.
    let asleep: boolean[] = []
    world.frame(undefined, () => (asleep = [pushed.physics!.asleep, naught.physics!.asleep]))
    assert.deepEqual(
      asleep,
      [false, true],
      'a push makes awake one asking to start asleep, a zero one not',
    )
    world.frames(29)
    // 4 kg: 8 N·s is 2 m/s.
    assert.deepEqual(rounded(pushed.physics!.velocity), [2, 0, 0], 'pushed as it is made')
    assert.deepEqual(rounded(twice.physics!.velocity), [0, 2, 0], 'both pushes, summed')
    // Made again for a new mass, it moves on as it moved: the push was given once.
    pushed.physics!.mass = 8
    world.frames(10)
    assert.deepEqual(rounded(pushed.physics!.velocity), [2, 0, 0], 'the push not given again')
  } finally {
    world.restore()
  }
})
