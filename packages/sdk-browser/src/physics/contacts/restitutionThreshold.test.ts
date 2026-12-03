// The restitution threshold (`WorldPhysicsOptions.restitutionThreshold`): a contact bounces only past
// it times the fixed step of approach, as Jolt's `mMinVelocityForRestitution`, which it reads at each
// step's contacts — so written live (`jolt_restitution`) it is the next step's, no body made again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { BODY_INDEX, POSE_WORDS } from '../../../../sdk-core/src/physics/layout.ts'
import { CommandWriter } from '../../../../sdk-core/src/physics/commands.ts'
import { PHYSICS_STEP } from '../../../../sdk-core/src/physics/options.ts'
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { startModule, type Module } from '../module.fixture.ts'
import { body, id } from '../records.fixture.ts'

/** m/s a box lands at: past the default threshold's speed (10 m/s² × 1/60 s), short of 2 m/s. */
const SPEED = 1
/** m/s² whose speed at 1/60 s is 2 m/s: no landing at `SPEED` bounces. */
const DEAD = 120

/** `jolt` holding a floor whose top is y = 0 and a box over it, both of restitution 1, without
 *  gravity, friction or damping: what lands the box (`land`). */
function rig(jolt: Module) {
  const writer = new CommandWriter()
  writer.gravity([0, 0, 0])
  writer.add({ ...body(id(0), 0, -0.5, 0.5), size: [20, 0.5, 20], restitution: 1 })
  const box = { ...body(id(1), 2, 1, 0.5), friction: 0, restitution: 1, damping: [0, 0] as const }
  writer.add({ ...box, mass: 10 })
  jolt.step(writer.take(), 0)
  /** The box put 0.5 mm into the floor, falling at `SPEED`, one step taken: its speed up after, to
   *  the centimetre a second. A dead landing leaves it a float's rounding from rest on either side,
   *  which rounds to 0 or -0: both read 0, a speed's sign meaning nothing at rest. */
  return () => {
    writer.teleport(1, [0, 0.4995, 0], [0, 0, 0, 1])
    writer.velocity(1, [0, -SPEED, 0])
    const count = jolt.step(writer.take(), PHYSICS_STEP)
    const words = jolt.poses(count),
      floats = new Float32Array(words.buffer, words.byteOffset, words.length)
    const at = Array.from({ length: count }, (_, r) => r * POSE_WORDS).find(
      (r) => (words[r] & BODY_INDEX) === 1,
    )
    assert.ok(at !== undefined, 'the box is posed')
    return Math.round(floats[at + 9] * 100) / 100 + 0
  }
}

test('a landing bounces past the threshold the module was started at, and lands dead under it', async () => {
  assert.equal(rig(await startModule())(), SPEED, 'the default: 0.17 m/s, it bounces whole')
  assert.equal(rig(await startModule({}, null, PHYSICS_STEP, DEAD))(), 0, 'past 2 m/s, it is dead')
})

test('the threshold written live is the next step’s, the bodies kept; one the module cannot take is refused, nothing changed', async () => {
  const jolt = await startModule({}, null, PHYSICS_STEP, DEAD)
  const land = rig(jolt)
  assert.equal(land(), 0)
  jolt.restitution(0)
  assert.equal(land(), SPEED, 'the same box bounces at the next step')
  for (const wrong of [-1, NaN, Infinity])
    assert.throws(
      () => jolt.restitution(wrong),
      (error: unknown) => error instanceof EngineError && error.code === 'PHYSICS_FAILED',
    )
  assert.equal(land(), SPEED, 'a refused one changes nothing')
  jolt.restitution(DEAD)
  assert.equal(land(), 0, 'and dead again')
})
