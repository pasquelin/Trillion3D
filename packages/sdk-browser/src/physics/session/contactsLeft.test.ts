// What a listening body's handlers hear of its pairs as its body leaves the simulation
// (`contacts.ts`): every event of its body told to the `physics` it was made with — the one that
// heard `enter` —, whatever its mesh holds since, `null` or another; its leaves told once the walk
// or the page's write that let it go is done — at the end of the frame, at the next tick —, so a
// handler that changes the scene or ends the session is safe; the tick that names it and the frame
// that lets it go end whole. Realism: an object picked up the moment it is touched — its body let
// go of in its own `enter` handler — is told it left what it touched, once.
import test from 'node:test'
import assert from 'node:assert/strict'
import { EVENT } from '../../../../sdk-core/src/physics/layout.ts'
import { ObjectPhysics } from '../../../../sdk-core/src/physics/objectPhysics.ts'
import { box } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { liveOptions } from './liveOptions.fixture.ts'

type World = Awaited<ReturnType<typeof liveOptions>>

/** A dynamic crate added to `world`'s scene, made by its next frame. */
function crate(world: World) {
  const mesh = new Mesh(box(1, 1, 1), new Material('meshStandard'))
  mesh.physics = { type: 'dynamic', gravityScale: 0 }
  world.scene.add(mesh)
  return mesh
}

/** A tick of the running session's worker telling `records` in order: each a contact's kind
 *  (`EVENT`) and its two bodies, named by their engine ids as they stand before the tick. */
function contacts(world: World, records: [number, Mesh, Mesh][]) {
  const session = world.physics.session()!
  const id = (mesh: Mesh) => session.engineIdOf(mesh)
  world.tick([], records.map(([kind, a, b]) => [kind, id(a), id(b)]))
}

/** A tick in which `a`'s body, as it stands, begins to touch `b`'s. */
const meet = (world: World, a: Mesh, b: Mesh) => contacts(world, [[EVENT.begin, a, b]])

test('a listening body whose physics is cleared or replaced while it touches: the physics that heard enter hears leave, and the frames go on', async () => {
  for (const replace of [false, true]) {
    const world = await liveOptions({ budget: { bodies: 8, contactEvents: 4 } })
    try {
      const [a, b] = [crate(world), crate(world)]
      const heard: string[] = []
      a.physics!.on('enter', () => heard.push('enter'))
      a.physics!.on('leave', ({ other }) => heard.push(`leave ${other === b}`))
      world.frame(1 / 60)
      meet(world, a, b)
      const replaced = replace ? new ObjectPhysics('dynamic') : null
      replaced?.on('leave', () => heard.push('leave told the new physics'))
      a.physics = replaced
      // A frame that throws stops the loop for good (`frameScheduler.ts`): these go on.
      world.frame(1 / 60)
      world.frame(1 / 60)
      const how = replace ? 'replaced' : 'cleared'
      assert.deepEqual(heard, ['enter', 'leave true'], how)
      assert.equal(world.physics.handle.error, null, how)
    } finally {
      world.restore()
    }
  }
})

test('a listening body whose own enter handler clears its physics: the tick ends whole — its contact told, its buffer handed back — and its leave comes at the next frame', async () => {
  const world = await liveOptions({ budget: { bodies: 8, contactEvents: 4 } })
  try {
    const [a, b] = [crate(world), crate(world)]
    const heard: string[] = []
    a.physics!.on('enter', () => {
      heard.push('enter')
      a.physics = null
    })
    a.physics!.on('contact', () => heard.push('contact'))
    a.physics!.on('leave', () => heard.push('leave'))
    world.frame(1 / 60)
    const before = world.handed()
    meet(world, a, b)
    assert.equal(world.handed(), before + 1, 'its tick’s buffer handed back')
    assert.deepEqual(heard, ['enter', 'contact'], 'the tick told whole')
    world.frame(1 / 60)
    assert.deepEqual(heard, ['enter', 'contact', 'leave'])
    assert.equal(world.physics.handle.error, null)
  } finally {
    world.restore()
  }
})

test('a handler that throws inside a tick hands that tick’s buffer back all the same, tick after tick: the worker, holding two, never waits for one lost, and the frames go on', async () => {
  const world = await liveOptions({ budget: { bodies: 8, contactEvents: 4 } })
  try {
    const [a, b] = [crate(world), crate(world)]
    a.physics!.on('enter', () => {
      throw new Error('the page’s own')
    })
    world.frame(1 / 60)
    for (let tick = 0; tick < 3; tick++) {
      const before = world.handed()
      assert.throws(() => meet(world, a, b), /the page’s own/, `tick ${tick}: the page hears it`)
      assert.equal(world.handed(), before + 1, `tick ${tick}: its buffer handed back`)
      contacts(world, [[EVENT.end, a, b]])
    }
    world.frame(1 / 60)
    assert.equal(world.physics.handle.error, null)
  } finally {
    world.restore()
  }
})

// Each record names its bodies afresh (`physicsOf`): the second of the tick is read after the
// first one's handlers ran, so it alone tells "the physics its body was made with" from "the
// mesh's physics now".
test('a tick of several records for a listening body whose first enter handler clears or replaces its physics: the physics its body was made with hears the rest of that tick and its leave, the new one nothing', async () => {
  for (const replace of [false, true]) {
    const world = await liveOptions({ budget: { bodies: 8, contactEvents: 4 } })
    try {
      const [a, b, c] = [crate(world), crate(world), crate(world)]
      const heard: string[] = []
      const named = (other: unknown) => (other === b ? 'b' : other === c ? 'c' : String(other))
      const replaced = replace ? new ObjectPhysics('dynamic') : null
      for (const name of ['enter', 'contact', 'leave'] as const) {
        a.physics!.on(name, ({ other }) => heard.push(`${name} ${named(other)}`))
        replaced?.on(name, () => heard.push(`${name} told the new physics`))
      }
      a.physics!.on('enter', () => void (a.physics = replaced))
      world.frame(1 / 60)
      const before = world.handed()
      // It meets b and c at once, and leaves b again, in one tick.
      contacts(world, [
        [EVENT.begin, a, b],
        [EVENT.begin, a, c],
        [EVENT.end, a, b],
      ])
      const how = replace ? 'replaced' : 'cleared'
      assert.equal(world.handed(), before + 1, `${how}: its tick’s buffer handed back`)
      const told = ['enter b', 'contact b', 'enter c', 'contact c', 'leave b']
      assert.deepEqual(heard, told, `${how}: the tick told whole`)
      world.frame(1 / 60)
      assert.deepEqual(heard, [...told, 'leave c'], `${how}: its leave`)
      assert.equal(world.physics.handle.error, null, how)
    } finally {
      world.restore()
    }
  }
})

test('a body the worker refuses after its mesh’s physics was cleared is retired by its slot, the refusal read whole', async () => {
  const world = await liveOptions({ budget: { bodies: 8 } })
  try {
    const a = crate(world)
    world.frame(1 / 60)
    const id = world.physics.session()!.engineIdOf(a)
    a.physics = null
    const refusal = { type: 'error', code: 'PHYSICS_FAILED', message: 'refused', fatal: false }
    world.workers[0].onmessage({ data: { ...refusal, bodies: [id] } })
    assert.equal(world.physics.handle.error?.code, 'PHYSICS_FAILED', 'told to the page')
    world.frame(1 / 60)
    assert.equal(world.physics.handle.stats.bodies, 0, 'its slot let go')
  } finally {
    world.restore()
  }
})

test('a leave told as its body goes, once the frame is done: a body its handler takes out or makes again, walked already, is brought in line at the next frame', async () => {
  const world = await liveOptions({ budget: { bodies: 8, contactEvents: 4 } })
  try {
    // `b` and `d` in the slots below `a`'s: the reconcile walks them before it.
    const [b, d, a] = [crate(world), crate(world), crate(world)]
    a.physics!.on('enter', () => {})
    a.physics!.on('leave', () => {
      world.scene.remove(b)
      d.physics!.mass = 3
    })
    world.frame(1 / 60)
    const session = world.physics.session()!
    const was = session.engineIdOf(d)
    meet(world, a, b)
    world.scene.remove(a)
    world.frame(1 / 60)
    world.frame(1 / 60)
    assert.equal(session.engineIdOf(b), -1, 'taken out')
    const now = session.engineIdOf(d)
    assert.ok(now !== -1 && now !== was, `made again for its mass: ${was} → ${now}`)
  } finally {
    world.restore()
  }
})

test('a leave handler that writes the budget — its session ends and opens again — leaves no body of that frame to the ended session', async () => {
  const world = await liveOptions({ budget: { bodies: 8, contactEvents: 4 } })
  try {
    const { physics } = world
    const [a, b] = [crate(world), crate(world)]
    a.physics!.on('enter', () => {})
    a.physics!.on('leave', () => void (physics.handle.budget.bodies = 16))
    world.frame(1 / 60)
    meet(world, a, b)
    world.scene.remove(a)
    // Come into the scene in the frame that lets `a` go.
    const c = crate(world)
    world.frame(1 / 60)
    world.ready()
    world.frame(1 / 60)
    const opened = physics.session()!
    assert.notEqual(opened.engineIdOf(c), -1, 'made by the session opened again')
    assert.notEqual(opened.engineIdOf(b), -1)
  } finally {
    world.restore()
  }
})

test('a leave told at a tick’s start whose handler ends the session — writes the budget, or turns the physics off —: told once, the tick ends whole, its buffer handed back, and the frames go on, the session opened again making every body', async () => {
  for (const end of ['budget', 'off'] as const) {
    const world = await liveOptions({ budget: { bodies: 8, contactEvents: 4 } })
    try {
      const { physics } = world
      const [a, b] = [crate(world), crate(world)]
      const heard: string[] = []
      a.physics!.on('enter', () => heard.push('enter'))
      a.physics!.on('leave', () => {
        heard.push('leave')
        if (end === 'budget') physics.handle.budget.bodies = 16
        else physics.handle.enabled = false
      })
      world.frame(1 / 60)
      meet(world, a, b)
      // Made again at its new scale inside the page's write: its leave waits for the next tick.
      a.scale.setScalar(2)
      const before = world.handed()
      world.tick([])
      assert.deepEqual(heard, ['enter', 'leave'], `${end}: told once, in the tick`)
      assert.equal(world.handed(), before + 1, `${end}: its buffer handed back`)
      world.frame(1 / 60)
      if (end === 'budget') world.ready()
      world.frame(1 / 60)
      assert.deepEqual(heard, ['enter', 'leave'], `${end}: nothing told again`)
      assert.equal(physics.handle.error, null, end)
      assert.equal(physics.handle.enabled, end === 'budget', end)
      const opened = physics.session()
      for (const body of end === 'budget' ? [a, b] : [])
        assert.notEqual(opened!.engineIdOf(body), -1, 'made by the session opened again')
    } finally {
      world.restore()
    }
  }
})

test('a listening body made again at a new scale while it touches hears its leave after the page’s write, never inside it: at the next tick before its events, or at the end of the next frame', async () => {
  for (const next of ['tick', 'frame']) {
    const world = await liveOptions({ budget: { bodies: 8, contactEvents: 4 } })
    try {
      const [a, b] = [crate(world), crate(world)]
      const heard: string[] = []
      a.physics!.on('enter', () => heard.push('enter'))
      a.physics!.on('leave', () => heard.push('leave'))
      world.frame(1 / 60)
      const was = world.physics.session()!.engineIdOf(a)
      meet(world, a, b)
      a.scale.setScalar(2)
      assert.notEqual(world.physics.session()!.engineIdOf(a), was, 'made again at its new scale')
      assert.deepEqual(heard, ['enter'], `${next}: nothing told inside the write`)
      // Its new body meets `b` again in the next tick, before any frame: its leave first.
      if (next === 'tick') meet(world, a, b)
      else world.frame(1 / 60)
      const told = next === 'tick' ? ['enter', 'leave', 'enter'] : ['enter', 'leave']
      assert.deepEqual(heard, told, next)
    } finally {
      world.restore()
    }
  }
})
