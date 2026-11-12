// The envelopes written on a live world open the session again at once (`reopen`), the world
// carried over as Unreal's never-recreated scene keeps it: the steps asked of a paused world, the
// water's time, the bodies taken out, every contact pair left before the new session finds it
// again; a query asked meanwhile answered by the new session; a session that cannot open fails
// the physics by name. A value past its bounds is refused at the write, nothing opened.
import test from 'node:test'
import assert from 'node:assert/strict'
import { MIB } from '../../../../math/src/constants.ts'
import { CAST_WORDS, EVENT } from '../../../../sdk-core/src/physics/layout.ts'
import { box } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { eventsAt, resultWords } from '../protocol.ts'
import { idleTick } from '../worker.fixture.ts'
import { liveOptions } from './liveOptions.fixture.ts'

/** A dynamic crate added to `world`'s scene, made by its next frame. */
function crate(world: Awaited<ReturnType<typeof liveOptions>>) {
  const mesh = new Mesh(box(1, 1, 1), new Material('meshStandard'))
  mesh.physics = { type: 'dynamic', gravityScale: 0 }
  world.scene.add(mesh)
  return mesh
}

test('a session opened again on new envelopes takes on the steps asked of the paused world and the water’s time', async () => {
  const world = await liveOptions({ budget: { bodies: 8 } })
  try {
    const { physics } = world
    physics.handle.water = { waves: [], level: 0 }
    for (let n = 0; n < 3; n++) world.frame(1 / 60)
    physics.handle.step(3)
    assert.equal(physics.session()!.asked(), 3)
    physics.handle.budget.bodies = 16
    const opened = physics.session()!
    assert.equal(opened.asked(), 3, 'the steps asked, not taken yet, handed on')
    assert.deepEqual(world.sent.filter(({ message }) => message.type === 'water').at(-1), {
      to: 1,
      message: { type: 'water', water: { waves: [], level: 0 }, at: -3 },
    })
    world.ready()
    world.frame(1 / 60)
    assert.ok(Math.abs(opened.waterTime() - 2 / 60) < 1e-12, 'drawn where the last frame drew')
  } finally {
    world.restore()
  }
})

test('every contact pair a listener heard open is told leave before its session ends, once; the new session’s enter opens it again', async () => {
  const world = await liveOptions({ budget: { bodies: 8, contactEvents: 4 } })
  try {
    const { physics } = world
    const [a, b] = [crate(world), crate(world)]
    const heard: string[] = []
    a.physics!.on('enter', ({ other }) => heard.push(`enter ${other === b}`))
    a.physics!.on('leave', ({ other, impulse }) => heard.push(`leave ${other === b} ${impulse}`))
    world.frame(1 / 60)
    const session = physics.session()!
    const words = new Uint32Array(resultWords(physics.budget))
    const at = eventsAt(physics.budget)
    words.set([EVENT.begin, session.engineIdOf(a), session.engineIdOf(b)], at)
    const tick = { ...idleTick, buffer: words.buffer, events: 1 }
    world.workers[0].onmessage({ data: tick })
    assert.deepEqual(heard, ['enter true'])
    physics.handle.budget.bodies = 16
    assert.deepEqual(heard, ['enter true', 'leave true 0'], 'left before the session ended')
    physics.handle.enabled = false
    assert.equal(heard.length, 2, 'a pair left is told no more')
  } finally {
    world.restore()
  }
})

test('a listening body taken out while it touches is told leave of each pair as its body goes, none at the session’s end; put back and met again, enter once', async () => {
  const world = await liveOptions({ budget: { bodies: 8, contactEvents: 4 } })
  try {
    const { physics } = world
    const [a, b] = [crate(world), crate(world)]
    const heard: string[] = []
    a.physics!.on('enter', ({ other }) => heard.push(`enter ${other === b}`))
    a.physics!.on('leave', ({ other, impulse }) => heard.push(`leave ${other === b} ${impulse}`))
    world.frame(1 / 60)
    const session = physics.session()!
    /** A tick in which `a`'s body, as it stands, begins to touch `b`'s. */
    const meet = () => {
      const words = new Uint32Array(resultWords(physics.budget))
      const pair = [EVENT.begin, session.engineIdOf(a), session.engineIdOf(b)]
      words.set(pair, eventsAt(physics.budget))
      world.workers[0].onmessage({ data: { ...idleTick, buffer: words.buffer, events: 1 } })
    }
    meet()
    world.scene.remove(a)
    world.frame(1 / 60)
    assert.equal(session.engineIdOf(a), -1, 'its body left')
    assert.deepEqual(heard, ['enter true', 'leave true 0'], 'its pair left with its body')
    world.scene.add(a)
    world.frame(1 / 60)
    meet()
    assert.deepEqual(heard.slice(2), ['enter true'], 'put back and met again: enter once')
    physics.handle.enabled = false
    assert.deepEqual(heard.slice(3), ['leave true 0'], 'the session’s end leaves the pair open now')
  } finally {
    world.restore()
  }
})

test('a listening body taken out while the character’s capsule touches it is told leave of that pair naming the camera, as its enter did', async () => {
  const world = await liveOptions({ budget: { bodies: 8, contactEvents: 4 } })
  try {
    const { physics } = world
    const a = crate(world)
    const heard: string[] = []
    const named = (other: unknown) => (other instanceof Camera ? 'camera' : String(other))
    a.physics!.on('enter', ({ other }) => heard.push(`enter ${named(other)}`))
    a.physics!.on('leave', ({ other }) => heard.push(`leave ${named(other)}`))
    world.frame(1 / 60)
    const session = physics.session()!
    const words = new Uint32Array(resultWords(physics.budget))
    // The character's inner capsule is the slot past the page's bodies (`SessionParts.touched`).
    words.set([EVENT.begin, session.engineIdOf(a), physics.budget.bodies], eventsAt(physics.budget))
    world.workers[0].onmessage({ data: { ...idleTick, buffer: words.buffer, events: 1 } })
    world.scene.remove(a)
    world.frame(1 / 60)
    assert.deepEqual(heard, ['enter camera', 'leave camera'])
  } finally {
    world.restore()
  }
})

test('a body taken out stays out of the session opened again', async () => {
  const world = await liveOptions({ budget: { bodies: 8 } })
  try {
    const { physics } = world
    const out = crate(world)
    world.frame(1 / 60)
    const id = physics.session()!.engineIdOf(out)
    const refusal = { type: 'error', code: 'PHYSICS_FAILED', message: 'refused', fatal: false }
    world.workers[0].onmessage({ data: { ...refusal, bodies: [id] } })
    assert.equal(physics.session()!.engineIdOf(out), -1, 'taken out')
    physics.handle.budget.bodies = 16
    world.ready()
    world.frame(1 / 60)
    assert.equal(physics.session()!.engineIdOf(out), -1, 'kept out')
    out.physics = { type: 'dynamic', gravityScale: 0 }
    world.frame(1 / 60)
    assert.notEqual(physics.session()!.engineIdOf(out), -1, 'its physics set again: back in')
  } finally {
    world.restore()
  }
})

test('the session is opened again at once: a query asked right after the write waits for it and is answered there', async () => {
  const world = await liveOptions({ budget: { bodies: 8 } })
  try {
    const { physics } = world
    physics.handle.budget.bodies = 16
    assert.equal(physics.handle.enabled, true)
    const asked = physics.session()!.cast(new Uint32Array(CAST_WORDS))
    world.ready()
    await new Promise((done) => setImmediate(done))
    const { to, message } = world.sent.find((one) => one.message.type === 'cast')!
    assert.equal(to, 1, 'asked of the session opened again')
    const hits = new Uint32Array(CAST_WORDS)
    world.workers[1].onmessage({ data: { type: 'cast', id: (message as { id: number }).id, hits } })
    assert.equal(await asked, hits)
  } finally {
    world.restore()
  }
})

test('envelopes past their bounds are refused at the write, by member and whole, nothing opened; a session that cannot open fails the physics by name', async () => {
  const world = await liveOptions({ budget: { bodies: 8 } })
  try {
    const { handle } = world.physics
    const wrongs = [
      ...[
        ['bodies', -1],
        ['bodies', 0],
        ['bodies', 1.5],
        ['bodies', NaN],
        ['bodies', 2 ** 24],
      ],
      ...[
        ['threads', 0],
        ['memoryBytes', -1],
        // Under the module's own bytes: refused here, not by the session it would open.
        ['memoryBytes', 16 * MIB],
        ['memoryBytes', 2 ** 32 + 1],
        ['decorative', -1],
      ],
      ...[
        ['softVertices', 0.5],
        ['contactEvents', Infinity],
        ['ragdolls', -2],
      ],
    ] as const
    for (const [key, wrong] of wrongs) {
      const what = `${key} ${wrong}`
      const refused = new RegExp(`^RangeError: Physics budget "${key}" must be a whole number`)
      assert.throws(() => (handle.budget[key] = wrong), refused, what)
      assert.throws(() => (handle.budget = { [key]: wrong }), refused, what)
    }
    assert.deepEqual([world.workers.length, world.ended()], [1, []], 'nothing opened')
    handle.budget.decorative = 0
    assert.equal(world.workers.length, 2, 'none of a kind is a budget')
    // The worker cannot start: the physics fails by name, off, never left on with no session.
    const saved = globalThis.Worker
    globalThis.Worker = class {
      constructor() {
        throw new Error('no worker here')
      }
    } as unknown as typeof Worker
    try {
      handle.budget.bodies = 32
    } finally {
      globalThis.Worker = saved
    }
    assert.deepEqual([handle.enabled, handle.error?.code], [false, 'PHYSICS_FAILED'])
    assert.match(handle.error!.message, /no worker here/)
    assert.equal(world.physics.session(), null)
  } finally {
    world.restore()
  }
})
