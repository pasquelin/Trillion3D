// The forces and torques a page applies: kept until a frame sends them, as the impulses they give
// over the simulated time of that frame.
import test from 'node:test'
import assert from 'node:assert/strict'
import { CommandWriter } from '../../../../sdk-core/src/physics/commands.ts'
import { OP } from '../../../../sdk-core/src/physics/layout.ts'
import { ObjectPhysics, type PhysicsHost } from '../../../../sdk-core/src/physics/objectPhysics.ts'
import { box } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { fakePhysicsWorld } from '../worker.fixture.ts'
import { createPendingPushes } from './sessionPushes.ts'

/** A body simulated in slot `index`. */
function simulated(index: number) {
  const body = new ObjectPhysics('dynamic')
  body._host = {} as PhysicsHost
  body._index = index
  return body
}

/** Each command of `words`: its opcode, its slot, then its numbers. */
function commands(words: Uint32Array) {
  const floats = new Float32Array(words.buffer, words.byteOffset, words.length)
  const sizes: Record<number, number> = {
    [OP.impulse]: 5,
    [OP.angularImpulse]: 5,
    [OP.impulseAt]: 8,
  }
  const out: number[][] = []
  for (let at = 0; at < words.length; at += sizes[words[at]])
    out.push([words[at], words[at + 1], ...floats.subarray(at + 2, at + sizes[words[at]])])
  return out
}

test('a force, a force at a point and a torque become the impulses they give over the seconds', () => {
  const pushes = createPendingPushes(),
    writer = new CommandWriter()
  const [a, b] = [simulated(3), simulated(5)]
  const force = { x: 60, y: 0, z: -30 }
  pushes.force(a, force, null)
  pushes.force(b, force, { x: 1, y: 2, z: 3 })
  pushes.torque(a, { x: 0, y: 6, z: 0 })
  // The page writes its vectors again: what was kept is the numbers of the call.
  force.x = 999
  pushes.write(writer, 0.5)
  assert.deepEqual(commands(writer.take()), [
    [OP.impulse, 3, 30, 0, -15],
    [OP.impulseAt, 5, 30, 0, -15, 1, 2, 3],
    [OP.angularImpulse, 3, 0, 3, 0],
  ])
  pushes.write(writer, 0.5)
  assert.equal(writer.length, 0, 'sent once')
})

test('a push over no time, or of a body out of the simulation, sends nothing and is not kept', () => {
  const pushes = createPendingPushes(),
    writer = new CommandWriter()
  const [kept, gone] = [simulated(1), simulated(2)]
  pushes.force(kept, { x: 1, y: 0, z: 0 }, null)
  pushes.write(writer, 0)
  assert.equal(writer.length, 0, 'a paused clock: no impulse')
  pushes.write(writer, 1)
  assert.equal(writer.length, 0, 'dropped with its frame')
  pushes.torque(gone, { x: 1, y: 0, z: 0 })
  pushes.force(kept, { x: 2, y: 0, z: 0 }, null)
  gone._host = null
  pushes.write(writer, 1)
  assert.deepEqual(commands(writer.take()), [[OP.impulse, 1, 2, 0, 0]])
})

test('a page force reaches the worker as force × the seconds its frame moved the clock by', async () => {
  const { scene, physics, worker, restore } = await fakePhysicsWorld()
  try {
    const crate = new Mesh(box(1, 1, 1), new Material('meshStandard'))
    crate.physics = 'dynamic'
    scene.add(crate)
    physics.time(1 / 60)
    physics.frame()
    const pushed = () => {
      const words = worker.words.at(-1)!
      const at = words.indexOf(OP.impulse)
      return at < 0
        ? null
        : [...new Float32Array(words.buffer, words.byteOffset).subarray(at + 2, at + 5)]
    }
    const sent = worker.words.length
    physics.time(1 / 30)
    crate.physics!.applyForce({ x: 300, y: 0, z: 0 })
    physics.frame()
    assert.deepEqual(pushed(), [10, 0, 0], 'two steps of the frame')
    physics.handle.timeScale = 0.5
    physics.time(1 / 30)
    crate.physics!.applyForce({ x: 300, y: 0, z: 0 })
    physics.frame()
    assert.deepEqual(pushed(), [5, 0, 0], 'half the simulated time')
    physics.handle.paused = true
    physics.time(1 / 30)
    crate.physics!.applyForce({ x: 300, y: 0, z: 0 })
    physics.frame()
    assert.equal(worker.words.length, sent + 2, 'paused, the force acts over no time')
  } finally {
    physics.dispose()
    restore()
  }
})
