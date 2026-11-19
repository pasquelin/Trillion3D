// What the page reads lags the steps its hooks run at (`stepReads.ts`): each tick held while a hook
// is, read in order once the hooks reach its step, the oldest at once past the ring, all of them
// as the last hook goes; a body's physics reads the lagging state, drawn at the newest; the
// vehicles' records of each step follow their tick, in order, which the tyre marks are laid from,
// before its newest records are read.
import test from 'node:test'
import assert from 'node:assert/strict'
import { POSE_WORDS } from '../../../../sdk-core/src/physics/layout.ts'
import { ObjectPhysics, type PhysicsHost } from '../../../../sdk-core/src/physics/objectPhysics.ts'
import { box } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { Bodied } from '../bodies/bodied.ts'
import { createPhysicsPoses } from '../poses.ts'
import { createStepReads } from './stepReads.ts'

/** One pose record of the body in slot 0, generation 0, as a tick's: at `x`, unturned, falling at
 *  `vy` (`POSE_WORDS`). */
function record(x: number, vy = 0) {
  const words = new Uint32Array(POSE_WORDS)
  const floats = new Float32Array(words.buffer)
  ;[floats[1], floats[7], floats[9]] = [x, 1, vy]
  return words
}

test('held ticks are read in order as the hooks reach their step, the oldest at once past the ring, all as the last hook goes', () => {
  const [bodies, vehicles, lags]: [number[], number[], boolean[]] = [[], [], []]
  const reads = createStepReads({
    poses: { lag: (on) => lags.push(on), note: (_, floats) => bodies.push(floats[1]) },
    vehicles: { note: (words, _, length) => vehicles.push(length && words[0]), lay() {} },
    bodies: { generation: new Uint8Array(1) },
  })
  /** A tick of the page's `step`, its body record and its vehicle record naming it. */
  const tick = (step: number) =>
    reads.receive(record(step), 1, { words: Uint32Array.of(10 * step), befores: null }, step)
  tick(1)
  assert.deepEqual([bodies, vehicles], [[], [10]], 'keeping up: the vehicles read at once')
  reads.follow(true)
  for (const step of [2, 3, 4]) tick(step)
  assert.deepEqual([bodies, vehicles.slice(1)], [[], []], 'lagging: held')
  reads.reach(1)
  assert.deepEqual(bodies, [], 'none of a step reached yet')
  reads.reach(3)
  assert.deepEqual(
    [bodies, vehicles.slice(1)],
    [
      [2, 3],
      [20, 30],
    ],
  )
  // Twelve ticks of no step at 5 — the page's writes run in place, paused —: past the ten held,
  // the oldest are read at once, in order.
  for (let n = 0; n < 12; n++) tick(5)
  assert.deepEqual(bodies, [2, 3, 4, 5, 5])
  reads.follow(false)
  assert.equal(bodies.length, 15, 'the last hook gone, every tick held read')
  assert.deepEqual(lags, [true, false])
})

test('lagging, a body’s physics reads a tick’s velocity once the hooks reach its step, the newest once caught up', () => {
  const poses = createPhysicsPoses(4, new Group())
  const crate = new Mesh(box()) as Bodied
  crate.physics = new ObjectPhysics('dynamic')
  crate.physics._attach({} as PhysicsHost, 0, poses.state)
  const slot = { meshes: [crate], nested: new Map(), generation: new Uint8Array(4) }
  const posed = { ...slot, slots: { physicsAt: () => crate.physics }, retire() {} }
  const reads = createStepReads({ poses, vehicles: { note() {}, lay() {} }, bodies: slot })
  /** The tick of the page's `step`, the crate falling at `vy`, received as a session does. */
  const tick = (step: number, vy: number) => {
    const words = record(0, vy)
    poses.receive(words, 1, posed, 1)
    reads.receive(words, 1, null, step)
  }
  const vy = () => crate.physics.velocity.y
  tick(1, -1)
  assert.equal(vy(), -1, 'keeping up: the newest')
  reads.follow(true)
  tick(2, -2)
  tick(3, -3)
  assert.equal(vy(), -1, 'lagging: as it stood')
  reads.reach(2)
  assert.equal(vy(), -2, 'step 2 reached')
  // A body made asleep meanwhile, in slot 1, is told so where the reads lag (`bodies.ts` `hold`).
  poses.state.asleep[1] = 1
  reads.follow(false)
  assert.equal(vy(), -3, 'caught up: the newest')
  assert.equal(poses.state.asleep[1], 1, 'the body made meanwhile still told asleep')
})

test('each step’s vehicle records go with their tick, in order, kept up with or held', () => {
  const laid: number[][] = []
  const reads = createStepReads({
    poses: { lag() {}, note() {} },
    vehicles: { note() {}, lay: (words, _, length) => laid.push([...words.subarray(0, length)]) },
    bodies: { generation: new Uint8Array(1) },
  })
  /** A tick of the page's `step` whose two steps wrote `step·10 + 1` then `step·10 + 2`. */
  const tick = (step: number) =>
    reads.receive(
      record(step),
      1,
      {
        words: Uint32Array.of(10 * step + 2),
        befores: null,
        steps: Uint32Array.of(10 * step + 1, 10 * step + 2),
      },
      step,
    )
  tick(1)
  assert.deepEqual(laid, [[11, 12]], 'keeping up: laid at once, its steps in order')
  reads.follow(true)
  tick(2)
  tick(3)
  assert.equal(laid.length, 1, 'lagging: held')
  reads.reach(3)
  assert.deepEqual(
    laid.slice(1),
    [
      [21, 22],
      [31, 32],
    ],
    'read in order as the hooks reach them',
  )
})

test('a tick’s vehicle steps are laid before its newest records are read, kept up with or held', () => {
  const order: string[] = []
  const reads = createStepReads({
    poses: { lag() {}, note() {} },
    vehicles: { note: () => void order.push('note'), lay: () => void order.push('lay') },
    bodies: { generation: new Uint8Array(1) },
  })
  const tick = (step: number) =>
    reads.receive(
      record(step),
      1,
      { words: Uint32Array.of(step), befores: null, steps: Uint32Array.of(step) },
      step,
    )
  tick(1)
  assert.deepEqual(order, ['lay', 'note'], 'keeping up')
  reads.follow(true)
  tick(2)
  reads.reach(2)
  assert.deepEqual(order.slice(2), ['lay', 'note'], 'held')
})
