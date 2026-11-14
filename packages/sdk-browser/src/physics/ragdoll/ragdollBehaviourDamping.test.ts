// A ragdoll's damping (`RAGDOLL_DAMPING`, `ragdollPassive.cpp`): each body's linear and angular
// damping as Jolt's (Unreal's body instance damping), and the whole body's tumble damped past a
// spin. Realism: a thrown body slows as air drag slows it, a
// cartwheel is braked without the body being slowed along its flight, and the defaults change
// nothing of a ragdoll as it was.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ragdollWorld } from './ragdoll.fixture.ts'
import { centreOf, made, minus, STEP, type World } from './ragdollBehaviour.fixture.ts'
import { setMotion } from './ragdollBehaviourBody.fixture.ts'
import { even } from './ragdollBehaviourShot.fixture.ts'
import { massCentre, NO_REFLEXES, plainActiveDigest } from './ragdollReflexes.fixture.ts'
import type { Ragdoll, RagdollDamping } from './ragdollTypes.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'

/** A limp humanoid of even parts (`even`, its own joints: the centre the page measures is the
 *  module's) in no gravity, every reflex off, thrown
 *  at `drift` m/s and spun at `spin` rad/s (world axes) about its centre, rigidly. */
async function thrown(drift: readonly number[], spin: readonly number[]) {
  const world = await ragdollWorld()
  world.writer.gravity([0, 0, 0])
  const { ragdoll } = made(world, [0, 2, 0], { asset: (a) => even(a, (own) => own) })
  ragdoll.reflexes = NO_REFLEXES
  ragdoll.fall()
  world.run(2)
  setMotion(world, ragdoll, drift, spin)
  return { world, ragdoll }
}

/** Runs `world` `frames` frames; the velocity of `ragdoll`'s centre over the last, and its spin
 *  about `x` then, rad/s: its parts' angular momentum about the centre, each a point, over their
 *  inertia about the axis. */
function after(world: World, ragdoll: Ragdoll, frames: number) {
  world.run(frames - 1)
  const before = ragdoll.parts.map((_, k) => centreOf(ragdoll, k)),
    c0 = massCentre(ragdoll)
  world.run(1)
  const c1 = massCentre(ragdoll)
  let [momentum, inertia] = [0, 0]
  ragdoll.parts.forEach((_, k) => {
    const now = centreOf(ragdoll, k),
      v = minus(now, before[k]).multiplyScalar(1 / STEP),
      arm = minus(now, c1)
    momentum += arm.y * v.z - arm.z * v.y
    inertia += arm.y * arm.y + arm.z * arm.z
  })
  return { velocity: minus(c1, c0).multiplyScalar(1 / STEP), spin: momentum / inertia }
}

test("a thrown limp body's linear damping slows it as Jolt's: v·e^(−c·t) within 5 % after 1 s", async () => {
  const { world, ragdoll } = await thrown([0, 0, -2], [0, 0, 0])
  // Its angular damping set apart from its linear: what one sets is not the other.
  ragdoll.damping = { linear: 1, angular: 0.2, tumble: 0, tumbleAbove: 0 }
  const speed = after(world, ragdoll, 60).velocity.length()
  const expected = 2 * Math.exp(-1)
  const off = Math.abs(speed / expected - 1)
  assert.ok(
    off < 0.05,
    `${speed.toFixed(4)} m/s after 1 s, ${expected.toFixed(4)} expected (${(off * 100).toFixed(2)} %)`,
  )
})

test('a tumble damped past 1 rad/s: spun at 6 rad/s, it turns below 2 rad/s within 1 s, its flight kept within 1 %', async () => {
  const spun = (tumble: number) => async () => {
    const { world, ragdoll } = await thrown([0, 0, -1], [6, 0, 0])
    ragdoll.damping = { linear: 0, angular: 0, tumble, tumbleAbove: 1 }
    return after(world, ragdoll, 60)
  }
  // Undamped it slows too, its limbs flung out (its inertia about the axis up from 3.1 to 4.4
  // kg·m²), but stays far above the bound.
  const free = await spun(0)()
  assert.ok(free.spin > 3, `undamped, it still turns (${free.spin.toFixed(2)} rad/s)`)
  const damped = await spun(5)()
  assert.ok(damped.spin < 2, `damped, it turns at ${damped.spin.toFixed(2)} rad/s after 1 s`)
  const kept = minus(damped.velocity, new Vector3(0, 0, -1)).length()
  assert.ok(
    kept < 0.01,
    `its centre flies on at ${damped.velocity.z.toFixed(4)} m/s (${(kept * 100).toFixed(2)} % off)`,
  )
})

/** `ragdollReflexCost.test.ts`'s scene — two active ragdolls, every reflex off, hit, one let go
 *  limp —, `damping` written to both when given: its digest (`plainActiveDigest`). */
async function plainDigest(damping?: RagdollDamping) {
  const world = await ragdollWorld()
  const a = world.place(0, 0).ragdoll,
    b = world.place(2, 0).ragdoll
  for (const r of [a, b]) {
    r.reflexes = NO_REFLEXES
    if (damping) r.damping = damping
  }
  return plainActiveDigest(world, a, b)
}

test("the defaults written (0.05, 0.05, 0, 0) drive a ragdoll bit for bit as before its damping was the page's", async () => {
  // The ragdoll left as made: the plain active drive, whose digest `ragdollReflexCost.test.ts`
  // records (`PLAIN_ACTIVE`) as the module before RAGDOLL_DAMPING drew it.
  const written = await plainDigest({ linear: 0.05, angular: 0.05, tumble: 0, tumbleAbove: 0 })
  assert.equal(written, await plainDigest())
})
