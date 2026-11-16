// An effect culled as Niagara culls a system (`poolCull.ts`): past its distance at once, out of the
// view after its time out of it, then cleared, put to sleep or paused as its reaction says, and
// woken when it passes again.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ParticleEmitter,
  type ParticleEmitterSpec,
} from '../../../../../sdk-core/src/modules/particles/emitter.ts'
import { perspectiveProjection } from '../../../../../math/src/projection/camera.ts'
import { cullPool, cullView, seeView } from './poolCull.ts'
import { ringOf } from './poolStep.ts'

/** A camera at the origin looking down −z (field 50, ratio 1.3, near 0.5): the engine's own
 *  projection, its view the identity. */
const VIEW_PROJ = perspectiveProjection(new Float64Array(16), 50, 1.3, 0.5, 1)

/** An emitter at `origin`, its ring, and a cull of it from the eye `eye` at the world's `time`. */
function culling(spec: Partial<ParticleEmitterSpec>) {
  const emitter = new ParticleEmitter({ capacity: 64, rate: 10, ...spec }),
    { pool } = emitter,
    ring = ringOf(pool),
    view = cullView()
  const at = (time: number, eye: number[] = [0, 0, 0]) => {
    seeView(view, { viewProj: VIEW_PROJ, eye, time })
    cullPool(pool, ring, view)
    return pool.culled
  }
  return { emitter, pool, ring, at }
}

test('past its distance an effect is culled at once and cleared, and started again, warm-up included, back within it', () => {
  const { pool, ring, at } = culling({ origin: [0, 0, -50], warmup: 2, cull: { distance: 20 } })
  pool.ahead = 0
  assert.equal(at(0), true)
  assert.deepEqual(
    [pool.restarts, pool.ahead, pool.moving, ring.share],
    [1, 0, false, 0],
    'emptied, nothing asked ahead, its rate spawning nothing',
  )
  assert.equal(at(1, [0, 0, -40]), false, 'the eye 10 m away')
  assert.deepEqual([pool.restarts, pool.ahead, pool.moving, ring.share], [2, 2, true, 1])
})

test('out of the view an effect is culled once its time out of it is over; its sphere seen keeps it', () => {
  const { at, emitter } = culling({ origin: [0, 0, -10], cull: { radius: 1, outsideView: 1 } })
  assert.equal(at(0), false, 'in the view')
  emitter.update({ origin: [0, 0, 10] })
  assert.equal(at(0.5), false, 'behind the eye since 0: within its second')
  assert.equal(at(1.5, [0, 0, 0]), true, 'out of the view past its second')
  emitter.update({ origin: [6.8, 0, -10] })
  assert.equal(at(1.6), false, 'its centre out of the view, its sphere reaching into it')
  emitter.update({ origin: [12, 0, -10] })
  assert.equal(at(3), true, 'its sphere out too, past its second')
  const made = culling({ origin: [0, 0, 10], cull: { radius: 1 } })
  assert.equal(made.at(0), true, 'made out of the view: culled at once, as Niagara’s')
  const seen = culling({ origin: [0, 0, -10], cull: { radius: 1 } })
  seen.at(0)
  seen.emitter.update({ origin: [0, 0, 10] })
  assert.deepEqual(
    [seen.at(0.9), seen.at(1.1)],
    [false, true],
    'a second out of the view by default',
  )
})

test('culled to pause it holds as it stands, drawn; culled asleep its particles live out, nothing born', () => {
  const paused = culling({
    origin: [0, 0, -50],
    lifetime: 2,
    cull: { distance: 20, reaction: 'pause' },
  })
  paused.emitter.burst(3)
  paused.at(0)
  assert.deepEqual(
    [paused.pool.stands, paused.pool.moving, paused.pool.liveFor > 0, paused.pool.restarts],
    [true, false, true, 0],
  )
  paused.pool.advance(0.1)
  assert.equal(paused.pool.pending, 0, 'its clock stands')
  paused.at(1, [0, 0, -50])
  assert.deepEqual([paused.pool.stands, paused.pool.moving], [false, true], 'awake, it moves on')
  const asleep = culling({
    origin: [0, 0, -50],
    lifetime: 2,
    cull: { distance: 20, reaction: 'asleep' },
  })
  asleep.emitter.burst(3)
  asleep.at(0)
  assert.deepEqual(
    [asleep.pool.moving, asleep.ring.share, asleep.pool.restarts],
    [true, 0, 0],
    'its particles step on, its rate spawns nothing',
  )
  asleep.pool.liveFor = asleep.pool.staged = 0
  assert.equal(asleep.pool.moving, false, 'they are gone: it no longer moves')
})
