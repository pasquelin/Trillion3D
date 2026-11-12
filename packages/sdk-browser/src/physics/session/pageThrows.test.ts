// A page's handler that throws from inside the physics' own work — a tick's contacts, the leaves a
// frame tells, a joint's break — costs the engine nothing of its own (`tellEach`, `reportThrown`):
// what it threw is reported once, said on the console and handed to the platform's `reportError`
// as an uncaught error is; the body's other handlers, the tick's later records, its rest and its
// results, the worker's buffer, every other joint and the frame all go on. Realism: a `leave`
// handler reads the name of the crate it touched, taken out of the scene in the tick that brings
// the world to rest.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { ASLEEP_BIT, EVENT } from '../../../../sdk-core/src/physics/layout.ts'
import { joint } from '../../../../sdk-core/src/physics/joint/joint.ts'
import { box } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { poseRecord } from '../worker.fixture.ts'
import { liveOptions } from './liveOptions.fixture.ts'

type World = Awaited<ReturnType<typeof liveOptions>>

/** `count` crates added to `world`'s scene, made by its next frame; decorative debris if asked. */
function crates(world: World, count: number, decorative = false) {
  return Array.from({ length: count }, () => {
    const mesh = new Mesh(box(1, 1, 1), new Material('meshStandard'))
    mesh.physics = { type: 'dynamic', gravityScale: 0, decorative }
    world.scene.add(mesh)
    return mesh
  })
}

/** The engine ids `meshes`' bodies stand at now. */
const idsOf = (world: World, meshes: Mesh[]) =>
  meshes.map((mesh) => world.physics.session()!.engineIdOf(mesh))

/** The platform's `reportError` — Node has none — replaced for `t`'s life by a list of what it is
 *  handed; the engine's console line muted and counted (`said`). */
function reportsIn(t: TestContext) {
  const scope = globalThis as { reportError?: (error: unknown) => void }
  const saved = scope.reportError,
    reported: unknown[] = []
  scope.reportError = (error) => void reported.push(error)
  t.after(() => void (scope.reportError = saved))
  const said = t.mock.method(console, 'error', () => {})
  return { reported, said: () => said.mock.callCount() }
}

test('a leave handler that reads the name of a side gone throws in the tick that brings the world to rest: reported once, the body’s next handler and the tick’s later records told, and the world rests — a still view asks no frame', async (t) => {
  const report = reportsIn(t)
  const world = await liveOptions({ budget: { bodies: 8, contactEvents: 4 } })
  try {
    const [a, b, c, d] = crates(world, 4)
    const heard: string[] = []
    a.physics!.on('leave', ({ other }) => heard.push(`a leaves ${other!.name}`))
    a.physics!.on('leave', () => heard.push('a leaves'))
    c.physics!.on('enter', () => heard.push('c enters'))
    d.physics!.on('enter', () => heard.push('d enters'))
    world.frame(1 / 60)
    const [ia, ib, ic, id] = idsOf(world, [a, b, c, d])
    world.tick([], [[EVENT.begin, ia, ib]])
    // The crate taken: its body let go of by the next frame, its id naming nothing since.
    b.physics = null
    world.frame(1 / 60)
    // The tick that ran that remove: the module's own end of a↔b, c meeting d, the world at rest.
    world.tick(
      [],
      [
        [EVENT.end, ia, ib],
        [EVENT.begin, ic, id],
      ],
      true,
    )
    assert.equal(report.reported.length, 1, 'reported once')
    assert.ok(report.reported[0] instanceof TypeError, 'the page’s own: the side gone is null')
    assert.equal(report.said(), 1, 'said once')
    assert.deepEqual(heard, ['a leaves', 'c enters', 'd enters'], 'the rest of the tick told')
    assert.equal(world.frame(1 / 60), false, 'at rest: a still view asks no frame')
    assert.equal(world.physics.handle.error, null)
  } finally {
    world.restore()
  }
})

test('a handler that throws inside a tick, tick after tick: each throw reported, each tick’s buffer handed back — the worker, holding two, never waits for one lost —, and the frames go on', async (t) => {
  const report = reportsIn(t)
  const world = await liveOptions({ budget: { bodies: 8, contactEvents: 4 } })
  try {
    const [a, b] = crates(world, 2)
    a.physics!.on('enter', () => {
      throw new Error('the page’s own')
    })
    world.frame(1 / 60)
    const [ia, ib] = idsOf(world, [a, b])
    for (let tick = 0; tick < 3; tick++) {
      const before = world.handed()
      world.tick([], [[EVENT.begin, ia, ib]])
      assert.equal(report.reported.length, tick + 1, `tick ${tick}: reported`)
      assert.equal(world.handed(), before + 1, `tick ${tick}: its buffer handed back`)
      world.tick([], [[EVENT.end, ia, ib]])
    }
    world.frame(1 / 60)
    assert.equal(world.physics.handle.error, null)
  } finally {
    world.restore()
  }
})

test('a leave told at the end of a frame whose handler throws: reported, the leaves after it told in that frame, and the frame answers', async (t) => {
  const report = reportsIn(t)
  const world = await liveOptions({ budget: { bodies: 8, contactEvents: 4 } })
  try {
    const [a, b, c] = crates(world, 3)
    const heard: unknown[] = []
    a.physics!.on('leave', ({ other }) => {
      if (other === b) throw new Error('the page’s own')
      heard.push(other)
    })
    world.frame(1 / 60)
    const [ia, ib, ic] = idsOf(world, [a, b, c])
    world.tick(
      [],
      [
        [EVENT.begin, ia, ib],
        [EVENT.begin, ia, ic],
      ],
    )
    // Taken out of the scene: its two pairs' leaves told once the next frame's work is done.
    world.scene.remove(a)
    assert.doesNotThrow(() => world.frame(1 / 60), 'a frame that throws stops the loop for good')
    assert.equal(report.reported.length, 1)
    assert.deepEqual(heard, [c], 'the next leave told in that frame')
  } finally {
    world.restore()
  }
})

test('a break handler that throws — a joint the worker broke, or one on a body retired before it was made — is reported, and every other joint breaks and is told, the tick and the frame going on', async (t) => {
  const report = reportsIn(t)
  const world = await liveOptions({ budget: { bodies: 8 } })
  try {
    const [crate] = crates(world, 1),
      [debris] = crates(world, 1, true)
    const told: string[] = []
    const pinned = (body: Mesh, name: string, throws = false) => {
      const made = joint.hinge(body, null)
      made.on('break', () => {
        if (throws) throw new Error(`${name}: the page’s own`)
        told.push(name)
      })
      world.physics.handle.add(made)
      return made
    }
    const [first, second] = [pinned(crate, 'first', true), pinned(crate, 'second')]
    world.frame(1 / 60)
    world.workers.at(-1)!.onmessage({ data: { type: 'broken', joints: [first._id, second._id] } })
    assert.ok(first.broken && second.broken, 'the worker’s breaks read whole')
    assert.deepEqual(told, ['second'])
    // Retired asleep, decorative: a joint added on it after is broken by the frame, never made.
    const [held] = idsOf(world, [debris])
    world.tick([poseRecord(held | ASLEEP_BIT, [0, 0, 0, 0, 0, 0, 1])])
    const [late, later] = [pinned(debris, 'late', true), pinned(debris, 'later')]
    assert.doesNotThrow(() => world.frame(1 / 60), 'a frame that throws stops the loop for good')
    assert.ok(late.broken && later.broken, 'the frame’s breaks made whole')
    assert.deepEqual(told, ['second', 'later'])
    assert.equal(report.reported.length, 2, 'each throw reported once')
  } finally {
    world.restore()
  }
})
