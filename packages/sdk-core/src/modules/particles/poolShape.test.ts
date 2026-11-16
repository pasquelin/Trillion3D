// A pool's shape changed while it lives (`poolShape.ts`, `ParticlePool.reshape`): checked whole
// before anything moves, births staged past a smaller count an image dropped, and a space switched
// leaving every particle where it stands, however many switches the renderer has not yet seen.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ParticleEmitter } from './emitter.ts'
import type { ParticlePool } from './particles.ts'
import {
  axisAngleQuaternion,
  rotateByQuaternion,
} from '../../../../math/src/quaternion/quaternion.ts'

/** Where a point `p` of `pool`'s frame stands in the world: from its anchor in world space, in its
 *  emitter's frame in local space. */
function worldOf(pool: ParticlePool, p: readonly number[]) {
  if (pool.space === 'world') return p.map((x, axis) => x + pool.anchor[axis])
  const turned = rotateByQuaternion(new Float64Array(3), pool.orientation, p[0], p[1], p[2])
  return [...turned].map((x, axis) => x + pool.origin[axis])
}

/** `p` moved by the pool's move still owed to the renderer (`ParticlePool.reframe`): `turn` alone
 *  for a velocity. */
function moved(pool: ParticlePool, p: readonly number[], velocity = false) {
  const { turn, shift } = pool.reframe
  const turned = rotateByQuaternion(new Float64Array(3), turn, p[0], p[1], p[2])
  return [...turned].map((x, axis) => x + (velocity ? 0 : shift[axis]))
}

const near = (a: readonly number[], b: readonly number[], what: string) =>
  a.forEach((x, axis) => assert.ok(Math.abs(x - b[axis]) < 1e-9, `${what}: ${a} against ${b}`))

test('a space switched leaves every particle where it stands, however many switches are owed', () => {
  const axis = [0.3, 1, -0.2].map((x) => x / Math.hypot(0.3, 1, -0.2))
  const turn = axisAngleQuaternion(new Float64Array(4), axis, 1.1)
  const emitter = new ParticleEmitter({ capacity: 8, origin: [3, 1, 2], orientation: [...turn] })
  const { pool } = emitter
  const point = [0.5, -2, 4],
    velocity = [1, 0, -1]
  const world = worldOf(pool, point)
  emitter.update({ origin: [7, -1, 0] })
  emitter.update({ space: 'local' })
  assert.deepEqual([pool.space, pool.reframes], ['local', 1])
  near(worldOf(pool, moved(pool, point)), world, 'in the emitter’s frame, where it stood')
  const [x, y, z] = moved(pool, velocity, true)
  near(
    [...rotateByQuaternion(new Float64Array(3), turn, x, y, z)],
    velocity,
    'its velocity turned alone',
  )
  const other = axisAngleQuaternion(new Float64Array(4), [0, 0, 1], -0.6)
  emitter.update({ origin: [-4, 2, 9], orientation: [...other] })
  // Carried with the emitter now: it stands where the emitter's move took it.
  const carried = worldOf(pool, moved(pool, point))
  emitter.update({ space: 'world' })
  assert.deepEqual([[...pool.anchor], pool.reframes], [[-4, 2, 9], 2], 'anchored where it stands')
  near(worldOf(pool, moved(pool, point)), carried, 'both switches owed at once, composed')
  emitter.update({ space: 'world' })
  assert.equal(pool.reframes, 2, 'the same space again: nothing to re-express')
})

test('a shape is checked whole before anything moves; births staged past a smaller count are dropped', () => {
  const emitter = new ParticleEmitter({ capacity: 64, rate: 5 })
  const { pool } = emitter
  pool.birth(40)
  emitter.update({ capacity: 32, emitPerFrame: 10 })
  assert.deepEqual(
    [pool.capacity, pool.emitPerFrame, pool.staged, pool.emitted, pool.dropped],
    [32, 10, 10, 10, 30],
  )
  for (const patch of [
    { capacity: 0 },
    { capacity: 1.5 },
    { emitPerFrame: 33 },
    { space: 'screen' as 'world' },
  ])
    assert.throws(
      () => emitter.update({ ...patch, rate: 99 }),
      /^Error: PARTICLE_(CAPACITY|EMISSION|SPACE)/,
    )
  assert.deepEqual(
    [pool.capacity, pool.emitPerFrame, pool.space, pool.spawn.rate, pool.revision, pool.reframes],
    [32, 10, 'world', 5, 0, 0],
    'a refused patch changes nothing',
  )
})
