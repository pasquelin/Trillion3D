// A ragdoll's damping (`RAGDOLL_DAMPING`, `ragdollPassive.cpp`): each body's linear and angular
// damping as Jolt's (Unreal's body instance damping), and the whole body's tumble damped past a
// spin (Euphoria's character damping). Realism: a thrown body slows as air drag slows it, a
// cartwheel is braked without the body being slowed along its flight, and the defaults change
// nothing of a ragdoll as it was.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ragdollWorld } from './ragdoll.fixture.ts'
import { centreOf, made, minus, STEP, type World } from './ragdollBehaviour.fixture.ts'
import { foldPoses, NO_REFLEXES } from './ragdollReflexes.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'
import { BODY_INDEX } from '../../../../sdk-core/src/physics/layout.ts'
import type { RagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'

/** Every part 5 kg: Jolt's evening of a chain's masses (`Stabilize`) leaves them, and the centre
 *  the page measures is the module's. */
const even = (asset: RagdollAsset): RagdollAsset => ({
  parts: asset.parts.map((part) => ({ ...part, mass: 5 })),
})

/** The centre of mass of `ragdoll`'s even parts now. */
function centre(ragdoll: Ragdoll) {
  const sum = new Vector3()
  ragdoll.parts.forEach((_, k) => sum.add(centreOf(ragdoll, k)))
  return sum.multiplyScalar(1 / ragdoll.parts.length)
}

/** A limp, even humanoid in no gravity, every reflex off, thrown at `drift` m/s and spun at `spin`
 *  rad/s (world axes) about its centre, rigidly. */
async function thrown(drift: readonly number[], spin: readonly number[]) {
  const world = await ragdollWorld()
  world.writer.gravity([0, 0, 0])
  const { ragdoll } = made(world, [0, 2, 0], { asset: even })
  ragdoll.reflexes = NO_REFLEXES
  ragdoll.fall()
  world.run(2)
  const c = centre(ragdoll),
    w = new Vector3(spin[0], spin[1], spin[2])
  ragdoll.parts.forEach((part, k) => {
    const arm = minus(centreOf(ragdoll, k), c)
    const turning = new Vector3(
      w.y * arm.z - w.z * arm.y,
      w.z * arm.x - w.x * arm.z,
      w.x * arm.y - w.y * arm.x,
    )
    world.writer.velocity(part._engine & BODY_INDEX, [
      drift[0] + turning.x,
      drift[1] + turning.y,
      drift[2] + turning.z,
    ])
    world.writer.angularVelocity(part._engine & BODY_INDEX, spin)
  })
  return { world, ragdoll }
}

/** Runs `world` `frames` frames; the velocity of `ragdoll`'s centre over the last, and its spin
 *  about `x` then, rad/s: its parts' angular momentum about the centre, each a point, over their
 *  inertia about the axis. */
function after(world: World, ragdoll: Ragdoll, frames: number) {
  world.run(frames - 1)
  const before = ragdoll.parts.map((_, k) => centreOf(ragdoll, k)),
    c0 = centre(ragdoll)
  world.run(1)
  const c1 = centre(ragdoll)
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

test("the defaults written (0.05, 0.05, 0, 0) drive a ragdoll bit for bit as before its damping was the page's", async () => {
  // `ragdollReflexCost.test.ts`'s scene and its digest, recorded before RAGDOLL_DAMPING.
  const world = await ragdollWorld()
  const a = world.place(0, 0).ragdoll,
    b = world.place(2, 0).ragdoll
  for (const r of [a, b]) {
    r.reflexes = NO_REFLEXES
    r.damping = { linear: 0.05, angular: 0.05, tumble: 0, tumbleAbove: 0 }
  }
  world.run(2)
  a.mode = b.mode = 'active'
  b.hold = 0.5
  world.run(30)
  a.hit(a.part('lowerArm', -1).position, { x: 0, y: 0, z: -20 })
  b.hit(b.part('chest').position, { x: 30, y: 0, z: 0 })
  let hash = 2166136261
  for (let f = 0; f < 200; f++) {
    world.run(1)
    if (f === 100) b.fall()
    hash = foldPoses([a, b], hash)
  }
  assert.equal(hash.toString(16), 'ea1c6066')
})
