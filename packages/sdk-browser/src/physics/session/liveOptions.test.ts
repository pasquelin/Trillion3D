// The options a session starts with, written on a live world (`WorldPhysicsOptions` `step`,
// `restitutionThreshold`, `budget`), as Unreal reads `UPhysicsSettings` again: the restitution
// threshold reaches the running worker in order, the fixed step and the envelopes open the session
// again on them, every body made again where its last step left it, moving as it moved.
import test from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_PHYSICS_BUDGET } from '../../../../sdk-core/src/physics/options.ts'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { box } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { ToPhysics } from '../protocol.ts'
import { fakeWorkers, loaded } from '../worker.fixture.ts'
import { createWorldPhysics } from '../worldPhysics.ts'
import type { WorldPhysicsOptions } from '../worldPhysicsOptions.ts'

/** A world's physics on fake workers, on: each message kept with the rank of the worker it went to,
 *  each worker's end counted; `open` waits for the session the last write asked and readies it. */
async function liveOptions(options: WorldPhysicsOptions = {}) {
  const sent: { to: number; message: ToPhysics }[] = []
  const { workers, restore } = fakeWorkers((message) =>
    sent.push({ to: workers.length - 1, message: message as ToPhysics }),
  )
  const ended: number[] = []
  const scene = new Group()
  const runtime = { invalidate() {}, explorer: null }
  const physics = createWorldPhysics(runtime, scene, () => new Camera('perspective'), options)
  const open = async () => {
    await loaded()
    const at = workers.length - 1
    Object.assign(workers[at], { terminate: () => ended.push(at) })
    workers[at].onmessage({ data: { type: 'ready' } })
  }
  await open()
  /** The start message worker `to` was sent. */
  const start = (to: number) =>
    sent.find((one) => one.to === to && one.message.type === 'start')!.message as Extract<
      ToPhysics,
      { type: 'start' }
    >
  return { physics, scene, workers, sent, ended, open, start, restore }
}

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
    assert.deepEqual([world.workers.length, world.ended], [1, []], 'the session kept')
    // Off, it waits for the next session, which starts with it.
    handle.enabled = false
    handle.restitutionThreshold = 2
    handle.enabled = true
    await world.open()
    assert.equal(world.start(1).restitutionThreshold, 2)
  } finally {
    world.restore()
  }
})

test('the fixed step written live opens the session again on it: the worker ended, a new one started, every body made again moving as it moved', async () => {
  const world = await liveOptions()
  try {
    const { physics, scene } = world
    const crate = new Mesh(box(1, 1, 1), new Material('meshStandard'))
    crate.physics = { type: 'dynamic', gravityScale: 0 }
    crate.physics!.velocity.set(3, 0, 0)
    scene.add(crate)
    physics.frame()
    assert.equal(world.start(0).step, 1 / 60)
    physics.handle.fixedStep = 1 / 120
    assert.equal(physics.handle.fixedStep, 1 / 120)
    assert.deepEqual(world.ended, [0], 'its worker ended at once')
    assert.equal(physics.session(), null, 'no session until the next one starts')
    await world.open()
    assert.equal(world.start(1).step, 1 / 120)
    // The new session's first frame makes the scene's bodies again, as it stands.
    const made: string[] = []
    const { writer } = physics.session()!
    const [add, velocity] = [writer.add.bind(writer), writer.velocity.bind(writer)]
    writer.add = (body) => (made.push('add'), add(body))
    writer.velocity = (index, linear) => (
      made.push(`velocity ${Array.from(linear)}`),
      velocity(index, linear)
    )
    physics.frame()
    assert.deepEqual(made, ['add', 'velocity 3,0,0'])
    physics.handle.fixedStep = 1 / 120
    for (const wrong of [0, -1 / 60, NaN, Infinity])
      assert.throws(() => (physics.handle.fixedStep = wrong), RangeError, `${wrong}`)
    assert.deepEqual(world.ended, [0], 'the same step, or a refused one, opens nothing')
  } finally {
    world.restore()
  }
})

test('the envelopes written live open the session again once, sized by them, whatever the keys written in a row', async () => {
  const world = await liveOptions({ budget: { bodies: 64 } })
  try {
    const { handle, budget } = world.physics
    assert.equal(handle.budget, budget, 'world.budget.physics, the same object')
    assert.equal(world.start(0).budget.bodies, 64)
    handle.budget.bodies = 64
    assert.deepEqual(world.ended, [], 'the same value opens nothing')
    handle.budget.bodies = 32
    handle.budget.contactEvents = 512
    assert.deepEqual(world.ended, [0])
    await world.open()
    assert.equal(world.workers.length, 2, 'one session for both writes')
    assert.deepEqual(world.start(1).budget, {
      ...DEFAULT_PHYSICS_BUDGET,
      bodies: 32,
      contactEvents: 512,
    })
    // Written whole: the given keys over the defaults, as createWorld takes them.
    handle.budget = { threads: 1 }
    await world.open()
    assert.deepEqual(world.start(2).budget, { ...DEFAULT_PHYSICS_BUDGET, threads: 1 })
    assert.deepEqual({ ...budget }, { ...DEFAULT_PHYSICS_BUDGET, threads: 1 })
    assert.throws(
      () => (handle.budget.bodies = '8' as unknown as number),
      /^TypeError: Physics budget "bodies" must be a number/,
    )
    assert.throws(
      () => ((handle.budget as unknown as Record<string, number>).triangles = 8),
      TypeError,
      'sealed',
    )
    assert.throws(() => (handle.budget = { triangles: 8 } as never), /does not exist/)
    assert.throws(
      () => (handle.budget = null as never),
      /^TypeError: physics\.budget must be an object/,
    )
    assert.deepEqual(world.ended, [0, 1], 'a refused write opens nothing')
    const camera = () => new Camera('perspective')
    const runtime = { invalidate() {}, explorer: null }
    const wrong = { bodies: '8' as unknown as number }
    assert.throws(
      () => createWorldPhysics(runtime, new Group(), camera, { budget: wrong }),
      /^TypeError: Physics budget "bodies" must be a number/,
      'as createWorld refuses it',
    )
  } finally {
    world.restore()
  }
})
