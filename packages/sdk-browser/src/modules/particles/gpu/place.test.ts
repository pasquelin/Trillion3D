// An emitter that moves and turns (`handle.update({ origin, orientation })`) without a new pool:
// a world-space pool's births spread along the way and stay where they were born, a local-space
// pool's particles go with it, its frame drawn from the emitter's place and turn now.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ParticleEmitter,
  type ParticleEmitterSpec,
} from '../../../../../sdk-core/src/modules/particles/emitter.ts'
import { stepRun } from './stepRun.fixture.ts'
import { DRAW, DRAW_FLOATS, writeDrawWords, writeViewAxes } from '../drawWords.ts'
import { transformHomogeneousPoint } from '../../../../../math/src/vector/vector.ts'

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
const near = (a: number, b: number, tolerance = 1e-5) => Math.abs(a - b) <= tolerance
/** A quarter turn about the up axis: x goes to −z. */
const QUARTER = [0, Math.SQRT1_2, 0, Math.SQRT1_2] as const

const still = (spec: Partial<ParticleEmitterSpec>) =>
  new ParticleEmitter({ capacity: 8, speed: 0, acceleration: [0, 0, 0], ...spec })

test('a world-space emitter moved between two images spreads their births along the way, then leaves them', () => {
  const emitter = still({})
  const run = stepRun(emitter.pool)
  // The world's frame, then the page's hook moving the emitter.
  emitter.pool.advance(1 / 60)
  emitter.update({ origin: [4, 0, 0] })
  emitter.burst(4)
  run.step()
  // Born at a quarter, half, three quarters and the whole of the way from 0 to 4.
  assert.deepEqual(
    run.particles.slice(0, 4).map((p) => p.position[0]),
    [1, 2, 3, 4],
  )
  emitter.pool.advance(1 / 60)
  emitter.update({ origin: [100, 0, 0] })
  run.step()
  assert.deepEqual(
    run.particles.slice(0, 4).map((p) => p.position[0]),
    [1, 2, 3, 4],
    'left where born',
  )
})

test('the emitter’s turn turns its shape and its cone; a newborn inherits its share of the emitter’s velocity', () => {
  const emitter = still({
    shape: { kind: 'point', offset: [1, 0, 0] },
    direction: [1, 0, 0],
    speed: 2,
  })
  const run = stepRun(emitter.pool)
  emitter.update({ orientation: QUARTER })
  emitter.burst(1)
  run.step()
  const [p] = run.particles
  assert.ok(near(p.position[0], 0) && near(p.position[2], -1), `${p.position}`)
  assert.ok(near(p.velocity[0], 0) && near(p.velocity[2], -2), `${p.velocity}`)
  // Moved 0.5 m in a frame of 1/50 s: 25 m/s, of which a newborn takes a fifth.
  const moving = still({ inheritVelocity: 0.2 })
  const runMoving = stepRun(moving.pool)
  moving.pool.advance(1 / 50)
  moving.update({ origin: [0, 0.5, 0] })
  moving.burst(1)
  runMoving.step()
  assert.ok(near(runMoving.particles[0].velocity[1], 5, 1e-4), `${runMoving.particles[0].velocity}`)
})

test('a local-space pool keeps its particles in the emitter’s frame, and draws them from its place and turn now', () => {
  const emitter = still({ space: 'local', shape: { kind: 'point', offset: [1, 0, 0] } })
  const run = stepRun(emitter.pool)
  emitter.update({ origin: [10, 0, 0], orientation: QUARTER })
  emitter.burst(1)
  emitter.pool.advance(1 / 60)
  run.step()
  assert.deepEqual(
    run.particles[0].position.slice(0, 3),
    [1, 0, 0],
    'in the frame, unmoved and unturned',
  )
  const words = new Float32Array(DRAW_FLOATS)
  writeViewAxes(words, IDENTITY)
  writeDrawWords(words, emitter.pool, IDENTITY)
  // The frame's point (1, 0, 0) is drawn at the emitter's place, turned: (10, 0, −1).
  const clip = Array.from(words.slice(DRAW.at.clip, DRAW.at.clip + 16))
  const drawn = transformHomogeneousPoint(new Float64Array(4), clip, 1, 0, 0)
  assert.ok(near(drawn[0], 10) && near(drawn[2], -1), `${drawn}`)
  // The view's right, the world's x, is the frame's z turned back: the sprites face the view.
  const right = Array.from(words.slice(DRAW.at.right, DRAW.at.right + 3))
  assert.ok(near(right[0], 0) && near(right[2], 1), `${right}`)
  // Moved again: the same particle is drawn with it.
  emitter.update({ origin: [20, 0, 0] })
  writeDrawWords(words, emitter.pool, IDENTITY)
  const moved = transformHomogeneousPoint(
    new Float64Array(4),
    Array.from(words.slice(DRAW.at.clip, DRAW.at.clip + 16)),
    1,
    0,
    0,
  )
  assert.ok(near(moved[0], 20), `${moved}`)
})

test('a world-space pool is drawn from its anchor, ten kilometres out to the millimetre, wherever its emitter went', () => {
  const far = 1e4,
    emitter = still({ origin: [far, 0, far] }),
    words = new Float32Array(DRAW_FLOATS)
  emitter.update({ origin: [far + 50, 0, far] })
  const eye = [far + 0.001, 0, far],
    view = [...IDENTITY.slice(0, 12), -eye[0], -eye[1], -eye[2], 1]
  writeViewAxes(words, IDENTITY)
  writeDrawWords(words, emitter.pool, view)
  // From the anchor, not the emitter's place now: a particle born there is at its own place.
  assert.deepEqual([words[12], words[13], words[14]], [-0.001, 0, 0].map(Math.fround))
})
