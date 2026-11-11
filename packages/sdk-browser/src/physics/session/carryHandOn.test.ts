// What a session hands on when the envelopes are written again before its world settled
// (`sessionCarry.ts`): the carry it took in, whole, until its worker's first step answers — an
// editor's slider writes the budget frame after frame —; one write a session's end hears (a pair
// left) opening no second session; the ended worker let go when the world turns off — a leave its
// end tells turning it off too —, or past a bound, said by name, but an answer queued behind a page
// that stood still taken; a body made at another scale since, soft or rigid, starting as made.
import test from 'node:test'
import assert from 'node:assert/strict'
import { NO_INDEX } from '../../../../math/src/constants.ts'
import { EVENT } from '../../../../sdk-core/src/physics/layout.ts'
import type { SoftBodyOptions } from '../../../../sdk-core/src/physics/soft/soft.ts'
import { box, plane } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { eventsAt, resultWords, type ToPhysics } from '../protocol.ts'
import { idleTick } from '../worker.fixture.ts'
import { heard, scene, typesOf, type World } from './budgetCarry.fixture.ts'
import { liveOptions } from './liveOptions.fixture.ts'

/** The carry messages worker `to` was sent. */
const carriesTo = (world: World, to: number) =>
  world.sent
    .filter((one) => one.to === to && one.message.type === 'carry')
    .map(({ message }) => message as Extract<ToPhysics, { type: 'carry' }>)

test('written again before its first step answered, a session hands on the carry it took in, whole', async () => {
  const world = await liveOptions({ budget: { bodies: 8 } })
  try {
    const { physics, sent, workers } = world
    scene(world)
    world.frame(1 / 60)
    physics.handle.budget.bodies = 16
    heard(world, 0)
    const words = Uint32Array.of(7, 8, 9)
    workers[0].onmessage({ data: { type: 'carried', words, character: null } })
    world.ready()
    // Frames that owe no step: the carry goes in, no step is sent, none answers.
    for (let n = 0; n < 3; n++) world.frame(0.001)
    assert.equal(carriesTo(world, 1).length, 1, 'taken in')
    assert.ok(!typesOf(sent.filter(({ to }) => to === 1)).includes('advance'), 'no step')
    physics.handle.budget.bodies = 32
    const asked = sent.filter(({ to, message }) => to === 1 && message.type === 'carryOut')
    assert.deepEqual(asked, [], 'its module holds things not made yet: not asked')
    assert.deepEqual(world.ended(), [0, 1])
    world.ready()
    world.frame(1 / 60)
    assert.deepEqual(
      carriesTo(world, 2).map((carry) => carry.words),
      [words],
    )
  } finally {
    world.restore()
  }
})

test('a session whose first step answered hands on its own world, asked of its worker', async () => {
  const world = await liveOptions({ budget: { bodies: 8 } })
  try {
    const { physics, sent, workers } = world
    scene(world)
    world.frame(1 / 60)
    physics.handle.budget.bodies = 16
    heard(world, 0)
    workers[0].onmessage({ data: { type: 'carried', words: Uint32Array.of(1), character: null } })
    world.ready()
    world.frame(1 / 60)
    workers[1].onmessage({ data: { ...idleTick, buffer: new ArrayBuffer(8), steps: 1 } })
    physics.handle.budget.bodies = 32
    const asked = sent.filter(({ to, message }) => to === 1 && message.type === 'carryOut')
    assert.equal(asked.length, 1)
  } finally {
    world.restore()
  }
})

test('a leave a session’s end tells that writes the envelopes opens no second session', async () => {
  const world = await liveOptions({ budget: { bodies: 8, contactEvents: 4 } })
  try {
    const { physics, workers } = world
    const [a, b] = [0, 2].map((x) => {
      const crate = new Mesh(box(1, 1, 1), new Material('meshStandard'))
      crate.physics = { type: 'static' }
      crate.position.set(x, 0, 0)
      world.scene.add(crate)
      return crate
    })
    a.physics!.on('enter', () => {})
    a.physics!.on('leave', () => void (physics.handle.budget.bodies = 64))
    world.frame(1 / 60)
    const session = physics.session()!
    const words = new Uint32Array(resultWords(physics.budget))
    words.set([EVENT.begin, session.engineIdOf(a), session.engineIdOf(b)], eventsAt(physics.budget))
    workers[0].onmessage({ data: { ...idleTick, buffer: words.buffer, events: 1 } })
    physics.handle.budget.bodies = 16
    assert.equal(workers.length, 2, 'one session opened')
    assert.deepEqual(world.ended(), [0])
    assert.equal(world.start(1).budget.bodies, 64, 'on the envelopes as the leave left them')
    assert.equal(physics.handle.budget.bodies, 64)
  } finally {
    world.restore()
  }
})

test('the ended worker is let go when the world turns off before it answers, and past a bound', async (t) => {
  const world = await liveOptions({ budget: { bodies: 8 } })
  t.mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const { physics, sent } = world
    scene(world)
    world.frame(1 / 60)
    physics.handle.budget.bodies = 16
    assert.deepEqual(world.ended(), [], 'waited for')
    physics.handle.enabled = false
    assert.deepEqual(world.ended(), [0, 1], 'let go with the session waiting for it')
    physics.handle.enabled = true
    await new Promise((done) => setImmediate(done))
    world.ready()
    world.frame(1 / 60)
    physics.handle.budget.bodies = 32
    assert.deepEqual(world.ended(), [0, 1], 'waited for')
    // A minute: past the bound (`CARRY_WAIT_MS`, 2 s).
    t.mock.timers.tick(60_000)
    assert.deepEqual(world.ended(), [0, 1, 2], 'let go past the bound')
    assert.match(physics.handle.error?.message ?? '', /did not hand its world on/)
    const from = sent.length
    world.ready()
    world.frame(1 / 60)
    const types = typesOf(sent.slice(from))
    assert.ok(!types.includes('carry') && types.includes('commands'), types.join())
  } finally {
    world.restore()
  }
})

test('a soft body made at another scale since is not carried: it starts in its new rest shape', async () => {
  const world = await liveOptions({ budget: { bodies: 8 } })
  try {
    const { physics, workers } = world
    const cloth = new Mesh(plane(1, 1, 3, 3), new Material('meshStandard'))
    cloth.physics = { type: 'cloth', pins: [0, 3] } as SoftBodyOptions
    world.scene.add(cloth)
    world.frame(1 / 60)
    // Scaled in the frame the envelopes are written, after: made at the new scale by the session
    // opened, from the scene; the ended one listed it at the old.
    physics.handle.budget.bodies = 16
    cloth.scale.setScalar(2)
    heard(world, 0)
    workers[0].onmessage({ data: { type: 'carried', words: Uint32Array.of(1), character: null } })
    world.ready()
    world.frame(1 / 60)
    assert.notEqual(physics.session()!.engineIdOf(cloth), -1, 'made here')
    assert.deepEqual(
      carriesTo(world, 1).map((carry) => carry.bodies),
      [Uint32Array.of(NO_INDEX)],
    )
  } finally {
    world.restore()
  }
})

test('a rigid body made at another scale since is not carried: it starts where the page has it', async () => {
  const world = await liveOptions({ budget: { bodies: 8 } })
  try {
    const { physics, workers } = world
    const crate = new Mesh(box(1, 1, 1), new Material('meshStandard'))
    crate.physics = { type: 'dynamic', gravityScale: 0 }
    world.scene.add(crate)
    world.frame(1 / 60)
    // Its shape and centre of mass are another's at the new scale: the carried state is not theirs.
    physics.handle.budget.bodies = 16
    crate.scale.setScalar(2)
    heard(world, 0)
    workers[0].onmessage({ data: { type: 'carried', words: Uint32Array.of(1), character: null } })
    world.ready()
    world.frame(1 / 60)
    assert.notEqual(physics.session()!.engineIdOf(crate), -1, 'made here')
    assert.deepEqual(
      carriesTo(world, 1).map((carry) => carry.bodies),
      [Uint32Array.of(NO_INDEX)],
    )
  } finally {
    world.restore()
  }
})

test('turned off by a leave a session’s end tells, the physics lets the ended worker go at once', async () => {
  const world = await liveOptions({ budget: { bodies: 8, contactEvents: 4 } })
  try {
    const { physics, workers } = world
    const [a, b] = [0, 2].map((x) => {
      const crate = new Mesh(box(1, 1, 1), new Material('meshStandard'))
      crate.physics = { type: 'dynamic', gravityScale: 0 }
      crate.position.set(x, 0, 0)
      world.scene.add(crate)
      return crate
    })
    a.physics!.on('enter', () => {})
    a.physics!.on('leave', () => void (physics.handle.enabled = false))
    world.frame(1 / 60)
    const session = physics.session()!
    const words = new Uint32Array(resultWords(physics.budget))
    words.set([EVENT.begin, session.engineIdOf(a), session.engineIdOf(b)], eventsAt(physics.budget))
    workers[0].onmessage({ data: { ...idleTick, buffer: words.buffer, events: 1 } })
    physics.handle.budget.bodies = 16
    assert.equal(physics.handle.enabled, false)
    assert.equal(workers.length, 1, 'none opened')
    assert.deepEqual(world.ended(), [0], 'no session takes its world: let go, not waited for')
  } finally {
    world.restore()
  }
})

/** Holds the page's thread `ms` milliseconds, as a long task does: the spins it took. */
function standStill(ms: number) {
  const until = performance.now() + ms
  let spins = 0
  while (performance.now() < until) spins++
  return spins
}

test(
  'an answer queued behind a page that stood still past the bound is taken, not let go',
  { timeout: 20_000 },
  async () => {
    const world = await liveOptions({ budget: { bodies: 8 } })
    try {
      const { physics, workers } = world
      scene(world)
      world.frame(1 / 60)
      physics.handle.budget.bodies = 16
      heard(world, 0)
      const words = Uint32Array.of(5)
      // The ended worker answers while the page's thread stands still: its reply waits behind the
      // bound (`CARRY_WAIT_MS`, 2 s), which runs first, late.
      const reply = () =>
        workers[0].onmessage({ data: { type: 'carried', words, character: null } })
      setTimeout(() => setImmediate(reply), 2001)
      assert.ok(standStill(2500) > 0)
      await new Promise((done) => setTimeout(done, 50))
      assert.equal(physics.handle.error, null, 'no failure said')
      assert.deepEqual(world.ended(), [0], 'answered: ended')
      world.ready()
      world.frame(1 / 60)
      assert.deepEqual(
        carriesTo(world, 1).map((carry) => carry.words),
        [words],
      )
    } finally {
      world.restore()
    }
  },
)
