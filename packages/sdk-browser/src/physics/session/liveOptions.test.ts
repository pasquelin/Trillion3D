// The options a session starts with, written on a live world (`WorldPhysicsOptions` `step`,
// `restitutionThreshold`, `budget`): the restitution threshold and the fixed step reach the running
// worker in order, the session kept, as Unreal's solver takes them (`SetRestitutionThreshold`,
// `SetAsyncDeltaTime`); the envelopes, which size the module, open the session again on them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { MIB } from '../../../../math/src/constants.ts'
import { DEFAULT_PHYSICS_BUDGET } from '../../../../sdk-core/src/physics/options.ts'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import { loaded } from '../worker.fixture.ts'
import { worldPhysicsAlone } from '../worldPhysics.fixture.ts'
import { liveOptions } from './liveOptions.fixture.ts'

test('the restitution threshold written live reaches the running worker in order, no session opened again; a wrong one is refused, nothing sent', async () => {
  const world = await liveOptions({ restitutionThreshold: 4 })
  try {
    const { handle } = world.physics
    assert.equal(world.start(0).restitutionThreshold, 4)
    assert.equal(handle.restitutionThreshold, 4)
    handle.restitutionThreshold = 0.5
    assert.deepEqual(world.sent.at(-1), { to: 0, message: { type: 'restitution', threshold: 0.5 } })
    assert.equal(handle.restitutionThreshold, 0.5)
    const count = world.sent.length
    handle.restitutionThreshold = 0.5
    for (const wrong of [-1, NaN, Infinity])
      assert.throws(() => (handle.restitutionThreshold = wrong), RangeError, `${wrong}`)
    assert.equal(world.sent.length, count, 'the same one, or a refused one, sends nothing')
    assert.equal(handle.restitutionThreshold, 0.5, 'a refused one leaves the last')
    assert.deepEqual([world.workers.length, world.ended()], [1, []], 'the session kept')
    // Off, it waits for the next session, which starts with it.
    handle.enabled = false
    handle.restitutionThreshold = 2
    handle.enabled = true
    await loaded()
    world.ready()
    assert.equal(world.start(1).restitutionThreshold, 2)
  } finally {
    world.restore()
  }
})

test('the fixed step written live reaches the running worker in order, the session kept: its clock owes the next steps in it, its water runs on unbroken', async () => {
  const world = await liveOptions()
  try {
    const { physics } = world
    physics.handle.water = { waves: [], level: 0 }
    const session = physics.session()!
    for (let n = 0; n < 3; n++) world.frame(1 / 60)
    physics.handle.fixedStep = 1 / 120
    assert.equal(physics.handle.fixedStep, 1 / 120)
    assert.deepEqual(world.sent.at(-1), {
      to: 0,
      message: { type: 'fixedStep', step: 1 / 120, at: 3 },
    })
    assert.equal(physics.session(), session, 'the same session')
    assert.deepEqual([world.workers.length, world.ended()], [1, []], 'no worker ended or started')
    // Each frame draws a step behind the clock (`drawn`): the waves' time, step after step.
    const near = (seconds: number, what: string) => {
      world.frame(1 / 120)
      assert.ok(Math.abs(session.waterTime() - seconds) < 1e-12, `${what}: ${session.waterTime()}`)
    }
    near(2 / 60, 'the step before it came, in the step before')
    near(3 / 60, 'the step it came at, as the waves ran to it')
    near(3 / 60 + 1 / 120, 'one step of the new on')
    near(3 / 60 + 2 / 120, 'two')
    const count = world.sent.length
    physics.handle.fixedStep = 1 / 120
    for (const wrong of [0, -1 / 60, NaN, Infinity])
      assert.throws(() => (physics.handle.fixedStep = wrong), RangeError, `${wrong}`)
    assert.equal(world.sent.length, count, 'the same step, or a refused one, sends nothing')
    // Off, it waits for the next session, which starts with it.
    physics.handle.enabled = false
    physics.handle.fixedStep = 1 / 30
    physics.handle.enabled = true
    await loaded()
    world.ready()
    assert.equal(world.start(1).step, 1 / 30)
  } finally {
    world.restore()
  }
})

test('the envelopes written live open the session again at once, sized by them: each member write, a whole write once, over the current ones', async () => {
  const world = await liveOptions({ budget: { bodies: 64, memoryBytes: 64 * MIB } })
  try {
    const { handle, budget } = world.physics
    assert.equal(handle.budget, budget, 'world.budget.physics, the same object')
    assert.equal(world.start(0).budget.bodies, 64)
    handle.budget.bodies = 64
    assert.deepEqual(world.ended(), [], 'the same value opens nothing')
    handle.budget.bodies = 32
    assert.deepEqual([world.ended(), world.workers.length], [[0], 2], 'opened again at once')
    const kept = { ...DEFAULT_PHYSICS_BUDGET, bodies: 32, memoryBytes: 64 * MIB }
    assert.deepEqual(world.start(1).budget, kept, 'createWorld’s memory kept')
    // Written whole: the given keys over the current ones, one session for them all.
    handle.budget = { contactEvents: 512, threads: 1 }
    assert.deepEqual([world.ended(), world.workers.length], [[0, 1], 3])
    assert.deepEqual(world.start(2).budget, { ...kept, contactEvents: 512, threads: 1 })
    handle.budget = { threads: 1 }
    assert.equal(world.workers.length, 3, 'the same values open nothing')
    world.ready()
    assert.throws(
      () => (handle.budget.bodies = '8' as unknown as number),
      /^TypeError: Physics budget "bodies" must be a number/,
    )
    const unknown = /^TypeError: Physics budget "triangles" does not exist/
    assert.throws(() => ((handle.budget as unknown as Record<string, number>).triangles = 8))
    assert.throws(
      () => (handle.budget = { triangles: 8 } as never),
      unknown,
      'whole: the same kind',
    )
    assert.throws(() => (handle.budget = { bodies: 8, triangles: 8 } as never), unknown)
    assert.throws(
      () => (handle.budget = null as never),
      /^TypeError: physics\.budget must be an object/,
    )
    assert.deepEqual(world.ended(), [0, 1], 'a refused write opens nothing, writes nothing')
    assert.equal(budget.bodies, 32)
    const camera = () => new Camera('perspective')
    const runtime = { invalidate() {}, explorer: null }
    const wrong = { bodies: '8' as unknown as number }
    assert.throws(
      () => worldPhysicsAlone(runtime, new Group(), camera, { budget: wrong }),
      /^TypeError: Physics budget "bodies" must be a number/,
      'as createWorld refuses it',
    )
  } finally {
    world.restore()
  }
})
