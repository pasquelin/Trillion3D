import { MIB } from '../../../math/src/constants.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { PHYSICS_STEP, DEFAULT_PHYSICS_BUDGET } from '../../../sdk-core/src/physics/options.ts'
import { ASLEEP_BIT, POSE_WORDS } from '../../../sdk-core/src/physics/layout.ts'
import { CommandWriter } from '../../../sdk-core/src/physics/commands.ts'
import type { PhysicsHost } from '../../../sdk-core/src/physics/objectPhysics.ts'
import { box } from '../../../sdk-core/src/world/geometry/basic.ts'
import { Camera } from '../../../sdk-core/src/world/camera/camera.ts'
import { Material } from '../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../sdk-core/src/world/object/mesh.ts'
import { Group } from '../../../sdk-core/src/world/object/object3d.ts'
import { createPhysicsBodies } from './bodies/bodies.ts'
import { createPhysicsPoses } from './poses.ts'
import { worldPhysicsAlone } from './worldPhysics.fixture.ts'
import { startModule, startThreaded, type Module } from './module.fixture.ts'
import { body } from './records.fixture.ts'
/** The session's code, fetched on the first use (`worldPhysics.ts`), has been loaded. */
const loaded = () =>
  import('./session/session.ts').then(() => new Promise((done) => setTimeout(done, 0)))
/** Drops a box on a floor, `seen` or behind the view; returns the step at which it sleeps. */
async function dropBox(jolt: Module, seen: boolean) {
  const writer = new CommandWriter()
  writer.gravity([0, -9.81, 0])
  if (!seen) writer.view([0, 3, 10], [0, 0, 1], 0.5, 100)
  writer.add(body(0, 0, -1, 1))
  writer.add(body(1, 2, 3, 0.5))
  jolt.step(writer.take(), 0)
  for (let step = 0; step < 600; step++) {
    const count = jolt.step(null, 1 / 60)
    const words = jolt.poses(count)
    // Seen or not, as Unreal writes every awake body's transform to its component (`report.cpp`).
    assert.equal(count, 1, `step ${step}: the falling box sends its pose`)
    if (words[0] & ASLEEP_BIT) {
      const y = new Float32Array(words.buffer, words.byteOffset, POSE_WORDS)[2]
      assert.ok(Math.abs(y - 0.5) < 0.05, `rests on the floor, y = ${y}`)
      assert.equal(jolt.step(null, 1 / 60), 0)
      assert.equal(jolt.active(), 0)
      return step
    }
  }
  return -1
}

test('the committed module drops a box on a floor, then sends no pose once it sleeps', async () => {
  const jolt = await startModule()
  assert.ok((await dropBox(jolt, true)) > 0, 'the box falls asleep')
})

test('the threaded module steps on its pool, and a body out of view sends its pose, asleep at last', async () => {
  const { jolt, threads, close } = await startThreaded(3)
  try {
    assert.equal(threads.length, 2, 'two pool threads beside the stepping one')
    assert.ok((await dropBox(jolt, false)) > 0, 'out of view, its poses come, then it sleeps')
  } finally {
    await close()
  }
})

test('a memory budget below the module’s own memory is refused', async () => {
  await assert.rejects(startModule({ memoryBytes: MIB }), { code: 'PHYSICS_BUDGET' })
})

test('a body past the bodies budget is refused with PHYSICS_BUDGET', () => {
  const scene = new Group()
  const host = {} as PhysicsHost
  const budget = { ...DEFAULT_PHYSICS_BUDGET, bodies: 1 }
  const state = createPhysicsPoses(1, scene).state
  const bodies = createPhysicsBodies(new CommandWriter(), budget, host, scene, state, {
    fixedStep: PHYSICS_STEP,
  })
  const crates = [0, 1].map(() => {
    const crate = new Mesh(box(), new Material('meshStandard'))
    crate.physics = 'dynamic'
    scene.add(crate)
    return crate
  })
  const refused: unknown[] = []
  bodies.reconcile(new Set(), (error) => refused.push(error))
  assert.equal(bodies.count.bodies, 1)
  assert.equal((refused[0] as { code: string }).code, 'PHYSICS_BUDGET')
  assert.ok(crates.some((crate) => crate.physics?._host === host))
})

test('an overlap is asked of `world.physics`, as its page reads it: refused while the physics is off', async () => {
  const runtime = { invalidate() {}, explorer: null }
  const physics = worldPhysicsAlone(runtime, new Group(), () => new Camera('perspective'))
  const box = { type: 'box', halfExtents: { x: 1, y: 1, z: 1 } } as const
  await assert.rejects(physics.handle.overlap(box, { at: { x: 0, y: 0, z: 0 } }), {
    code: 'PHYSICS_OFF',
  })
  physics.dispose()
})

test('a world without physics starts no worker; enabling it starts one', async () => {
  const started: unknown[] = []
  const saved = globalThis.Worker
  globalThis.Worker = class {
    constructor(url: URL) {
      started.push(url)
    }
    postMessage(message: { type: string }) {
      if (message.type === 'water') clocks.push(message)
    }
    terminate() {}
  } as unknown as typeof Worker
  const clocks: unknown[] = []
  const lake = { waves: [], level: 2 }
  try {
    const runtime = { invalidate() {}, explorer: null }
    const physics = worldPhysicsAlone(runtime, new Group(), () => new Camera('perspective'))
    assert.equal(physics.frame(), false)
    assert.equal(started.length, 0)
    // Water declared before the physics starts reaches the worker with it.
    physics.handle.water = lake
    physics.handle.enabled = true
    await loaded()
    assert.equal(started.length, 1)
    assert.deepEqual(clocks[0], { type: 'water', water: lake, at: 0 }, 'its waves at 0 s now')
    assert.equal(physics.handle.waterSurface?.height(5, -3), 2, 'still water drawn at its level')
    physics.handle.water = null
    assert.equal(physics.handle.waterSurface, null)
    assert.deepEqual(clocks.at(-1), { type: 'water', water: null, at: 0 })
    const steep = { direction: [1, 0], wavelength: 1, amplitude: 1, steepness: 2 } as const
    assert.throws(() => (physics.handle.water = { waves: [steep], level: 0 }), RangeError)
    // A time scale of 0 stands still: a frame then owes nothing and asks for no other.
    physics.handle.timeScale = 0
    physics.time(1)
    assert.equal(physics.frame(), false)
    assert.throws(() => (physics.handle.timeScale = -1), RangeError)
    physics.dispose()
  } finally {
    globalThis.Worker = saved
  }
})

test('a fatal worker error ends the session: physics off, the error kept, nothing more sent', async () => {
  const workers: { onmessage(event: { data: unknown }): void; sent: number; ended: boolean }[] = []
  const saved = globalThis.Worker,
    log = console.error
  globalThis.Worker = class {
    sent = 0
    ended = false
    onmessage = (_: { data: unknown }) => {}
    constructor() {
      workers.push(this)
    }
    postMessage() {
      this.sent++
    }
    terminate() {
      this.ended = true
    }
  } as unknown as typeof Worker
  console.error = () => {}
  try {
    const runtime = { invalidate() {}, explorer: null }
    const physics = worldPhysicsAlone(runtime, new Group(), () => new Camera('perspective'), true)
    await loaded()
    const [worker] = workers
    worker.onmessage({ data: { type: 'ready' } })
    const fatal = { type: 'error', code: 'PHYSICS_BUDGET', message: 'out of memory', fatal: true }
    worker.onmessage({ data: fatal })
    assert.equal(physics.handle.enabled, false)
    assert.equal(physics.handle.error?.code, 'PHYSICS_BUDGET')
    assert.ok(worker.ended, 'the worker is terminated')
    const sent = worker.sent
    physics.handle.gravity = 'moon'
    assert.equal(physics.frame(), false)
    assert.equal(worker.sent, sent, 'no command reaches the failed worker')
  } finally {
    globalThis.Worker = saved
    console.error = log
  }
})

test('a budget raised while the physics runs opens the session again, sized by it', async () => {
  const saved = globalThis.Worker,
    log = console.error
  globalThis.Worker = class {
    postMessage() {}
    terminate() {}
  } as unknown as typeof Worker
  console.error = () => {}
  try {
    const scene = new Group()
    const runtime = { invalidate() {}, explorer: null }
    const physics = worldPhysicsAlone(runtime, scene, () => new Camera('perspective'), {
      budget: { bodies: 1 },
    })
    await loaded()
    for (let i = 0; i < 2; i++) {
      const crate = new Mesh(box(), new Material('meshStandard'))
      crate.physics = 'dynamic'
      scene.add(crate)
    }
    physics.frame()
    assert.equal(physics.handle.stats.bodies, 1, 'the session holds what its budget holds')
    assert.equal(physics.handle.error?.code, 'PHYSICS_BUDGET')
    physics.budget.bodies = 4
    await loaded()
    physics.frame()
    assert.equal(physics.handle.stats.bodies, 2, 'opened again on it: both made')
    physics.dispose()
  } finally {
    globalThis.Worker = saved
    console.error = log
  }
})
