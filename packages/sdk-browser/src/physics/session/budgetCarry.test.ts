// The envelopes written on a live world open the session again with its world carried over
// (`sessionCarry.ts`): every dynamic body, soft body, ragdoll part and vehicle asked of the ended
// worker after the steps sent to it, by its ids there, the worker kept until it answers; taken in
// by the new one before anything else, by the ids it gives the same things — the new session sends
// nothing until then —; nothing when the ended worker fails first. A world that never opens its
// session again sends no carry.
import test from 'node:test'
import assert from 'node:assert/strict'
import { NO_INDEX } from '../../../../math/src/constants.ts'
import type { ToPhysics } from '../protocol.ts'
import { idleTick } from '../worker.fixture.ts'
import { heard, idsOf, scene, typesOf } from './budgetCarry.fixture.ts'
import { liveOptions } from './liveOptions.fixture.ts'

test('the ended worker is asked for every dynamic body and vehicle, by its ids, and kept until it answers; the new session takes it in first, by its own ids', async () => {
  const world = await liveOptions({ budget: { bodies: 8 } })
  try {
    const { physics, sent, workers } = world
    const { crate, cloth, cars } = scene(world)
    world.frame(1 / 60)
    const old = physics.session()!
    const nodes = [crate, cloth, cars[0].body, cars[1].body]
    const [bodiesWas, carWas] = [idsOf(old, nodes), cars[1]._id]
    const byId = new Map(nodes.map((node) => [old.engineIdOf(node) >>> 0, node]))
    const crateWas = bodiesWas.indexOf(old.engineIdOf(crate) >>> 0)
    // The crate and the first car leave before the write: their slots are another's after it.
    world.scene.remove(crate)
    physics.handle.remove(cars[0])
    physics.handle.budget.bodies = 16
    const asks = sent.filter(({ message }) => message.type === 'carryOut')
    assert.deepEqual(asks, [
      {
        to: 0,
        message: { type: 'carryOut', bodies: bodiesWas, vehicles: Uint32Array.of(carWas) },
      },
    ])
    assert.deepEqual(world.ended(), [], 'kept until it answers')
    // The results of the steps sent before the ask hand their buffers back: it reaches the ask.
    const back = heard(world, 0)
    const buffer = new ArrayBuffer(8)
    workers[0].onmessage({ data: { ...idleTick, buffer } })
    assert.deepEqual(back, [{ type: 'buffer', buffer }])
    const from = sent.length
    world.ready()
    world.frame(1 / 60)
    world.frame(1 / 60)
    assert.deepEqual(typesOf(sent.slice(from)), [], 'nothing sent before the world is in')
    const words = Uint32Array.of(7, 8, 9)
    workers[0].onmessage({ data: { type: 'carried', words, character: null } })
    assert.deepEqual(world.ended(), [0], 'answered: ended')
    world.frame(1 / 60)
    const opened = physics.session()!
    const after = sent.slice(from)
    const types = typesOf(after)
    assert.equal(types.filter((type) => type === 'carry').length, 1)
    assert.ok(types.indexOf('carry') < types.indexOf('commands'), types.join())
    assert.ok(types.indexOf('commands') < types.indexOf('advance'), types.join())
    // In the order the ended worker listed them: the crate gone, made nowhere here.
    const bodiesNow = Uint32Array.from(bodiesWas, (id) => opened.engineIdOf(byId.get(id)!))
    assert.equal(bodiesNow[crateWas], NO_INDEX)
    const carNow = cars[1]._id
    assert.notDeepEqual([...bodiesNow, carNow], [...bodiesWas, carWas], 'other ids here')
    const carry = after.find(({ message }) => message.type === 'carry')!
    assert.deepEqual(carry, {
      to: 1,
      message: {
        type: 'carry',
        words,
        bodies: bodiesNow,
        vehicles: Uint32Array.of(carNow),
        character: null,
      },
    })
  } finally {
    world.restore()
  }
})

test('an ended worker that fails before it answers carries nothing: the new session goes on without', async () => {
  const world = await liveOptions({ budget: { bodies: 8 } })
  try {
    const { physics, sent, workers } = world
    scene(world)
    world.frame(1 / 60)
    physics.handle.budget.bodies = 16
    heard(world, 0)
    const refused = { type: 'error', code: 'PHYSICS_FAILED', message: 'refused', fatal: false }
    workers[0].onmessage({ data: { ...refused, bodies: [] } })
    assert.deepEqual(world.ended(), [], 'a refusal is no failure of the worker')
    const from = sent.length
    world.ready()
    world.frame(1 / 60)
    assert.deepEqual(typesOf(sent.slice(from)), [])
    workers[0].onmessage({ data: { ...refused, fatal: true } })
    assert.deepEqual(world.ended(), [0])
    world.frame(1 / 60)
    const types = typesOf(sent.slice(from))
    assert.ok(!types.includes('carry') && types.includes('commands'), types.join())
    assert.equal(physics.handle.enabled, true)
  } finally {
    world.restore()
  }
})

test('a session opened again while it waits for its carry hands that one on whole, to the next', async () => {
  const world = await liveOptions({ budget: { bodies: 8 } })
  try {
    const { physics, sent, workers } = world
    const { cloth } = scene(world)
    world.frame(1 / 60)
    physics.handle.budget.bodies = 16
    world.ready()
    physics.handle.budget.bodies = 32
    assert.deepEqual(world.ended(), [1], 'the waiting one ended at once, asked nothing')
    assert.equal(typesOf(sent).filter((type) => type === 'carryOut').length, 1)
    heard(world, 0)
    const words = Uint32Array.of(5)
    workers[0].onmessage({ data: { type: 'carried', words, character: null } })
    const from = sent.length
    world.frame(1 / 60)
    assert.deepEqual(typesOf(sent.slice(from)), [], 'nothing sent before its worker is ready')
    world.ready()
    world.frame(1 / 60)
    const carry = sent.find(({ message }) => message.type === 'carry')!
    const message = carry.message as Extract<ToPhysics, { type: 'carry' }>
    assert.deepEqual([carry.to, message.words], [2, words])
    const clothNow = physics.session()!.engineIdOf(cloth) >>> 0
    assert.ok(message.bodies.includes(clothNow), 'the cloth by its id here')
  } finally {
    world.restore()
  }
})

test('a world that never opens its session again sends no carry; one of still bodies asks none and ends its worker at once', async () => {
  const world = await liveOptions({ budget: { bodies: 8 } })
  try {
    const { physics, sent, workers } = world
    const { crate, cloth, cars } = scene(world)
    for (let n = 0; n < 30; n++) {
      world.frame(1 / 60)
      workers[0].onmessage({ data: { ...idleTick, buffer: new ArrayBuffer(8), steps: 1 } })
    }
    const types = typesOf(sent)
    assert.ok(types.includes('advance'), 'it ran')
    assert.ok(!types.includes('carryOut') && !types.includes('carry'), types.join())
    world.scene.remove(cloth)
    for (const one of cars) {
      physics.handle.remove(one)
      world.scene.remove(one.body)
    }
    crate.physics = { type: 'static' }
    world.frame(1 / 60)
    assert.notEqual(physics.session()!.engineIdOf(crate), -1)
    physics.handle.budget.bodies = 16
    assert.deepEqual(world.ended(), [0])
    assert.ok(!typesOf(sent).includes('carryOut'))
    // A cloth now, the session opened again before its worker said it is ready: nothing stepped
    // there, nothing asked.
    scene(world)
    world.frame(1 / 60)
    physics.handle.budget.bodies = 32
    assert.deepEqual(world.ended(), [0, 1])
    assert.ok(!typesOf(sent).includes('carryOut'))
    world.ready()
    world.frame(1 / 60)
    assert.ok(typesOf(sent.filter(({ to }) => to === 2)).includes('commands'), 'ready at once')
  } finally {
    world.restore()
  }
})
