// The acts by its hands (`ragdollActs.h` law 11) measured as a person's, on the test humanoid:
// hung from a bar a carrier moves, its grips go with the bar, it swings behind it as the carrier
// sets off and on as a pendulum of its own build does, and asked to dangle it stills that swing
// where the plain body swings on; its grips tire as a person's do — by one hand it lets go within
// seconds, by two after the time their endurance says, a light hold with its feet on the ground
// never tires and the same hold, its feet off the ground, tires as a fresh one does —; and a grip
// that feels its load holds what its body's strength leaves it: hurt, it lets go of what a healthy
// body holds. Each row's proof first (`HANG_PROOFS`). Lengths in metres, a frame one fixed step;
// its front -z, its right +x.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mean } from '../../../../math/src/scalar/quantile.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'
import { ragdollBehaviour } from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import type { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import {
  BAR,
  block,
  centreOf,
  G,
  made,
  once,
  STEP,
  withPerson,
  type World,
} from './ragdollBehaviour.fixture.ts'
import { frames, n, rankOf, tuned } from './ragdollBehaviourBody.fixture.ts'
import { barHolds, hang, lowerGround } from './ragdollBehaviourHang.fixture.ts'
import { prove } from './ragdollBehaviourProof.fixture.ts'
import { HANG_PROOFS } from './ragdollBehaviourProofsHang.fixture.ts'
import { staged } from './ragdollBehaviourStand.fixture.ts'
import { offBar } from './ragdollGrip.fixture.ts'
import { massCentre, partMasses } from './ragdollReflexes.fixture.ts'
import type { Ragdoll, RagdollGrabOptions } from './ragdollTypes.ts'
import { massOf } from './ragdollBehaviourObjects.fixture.ts'

prove(HANG_PROOFS)

/** The humanoid hung by both hands from a bar as the row `dangle`'s stands — a carrier's, the
 *  simulation's kinematic body, with `kinematic` —, each grip holding `grip` of its weight (0:
 *  the page sets none). */
async function hungFromBar(kinematic: boolean, grip = 0) {
  const world = await ragdollWorld()
  const { ragdoll } = made(world, [0, 0, 0], { asset: withPerson })
  ragdoll.mode = 'active'
  world.run(30)
  const holds = barHolds(ragdoll, ragdollBehaviour('dangle'))
  const middle = holds[0].clone().add(holds[1]).multiplyScalar(0.5)
  const bar = block(world, BAR, middle.toArray())
  if (kinematic) bar.physics = { type: 'kinematic' }
  world.run(1)
  const options: RagdollGrabOptions = { strength: grip * massOf(ragdoll) * G }
  hang(world, ragdoll, holds, kinematic ? { ...options, object: bar } : options)
  return { world, ragdoll, bar }
}

/** What `ragdoll` turning about `pivot` as one body takes, kg·m², its parts' centres weighed as
 *  the module runs them, and how far its centre of mass hangs from there: its pendulum's
 *  2π·√(I / (M·g·d)). */
function periodAbout(ragdoll: Ragdoll, pivot: Vector3) {
  const masses = partMasses(ragdoll.asset)
  const mass = masses.reduce((sum, m) => sum + m, 0)
  const inertia = masses.reduce(
    (sum, m, k) => sum + m * centreOf(ragdoll, k).distanceToSquared(pivot),
    0,
  )
  return 2 * Math.PI * Math.sqrt(inertia / (mass * G * massCentre(ragdoll).distanceTo(pivot)))
}

/** The bar carried along its front: from rest at `ACCEL` m/s² to `SPEED` m/s, then on at it. */
const ACCEL = 2.5,
  SPEED = 1

/** The humanoid hung from a carrier's bar, asked to dangle or not, its bar carried along its front
 *  for 5 s — or held still, not `carried` —: how far behind its bar its centre of mass stands
 *  frame by frame, how far its hands stood from the bar's line at most, and its pendulum's period
 *  as it set off. One run a process each. */
const swungOnCarrier = once(async (dangle: boolean, carried = true) => {
  const { world, ragdoll, bar } = await hungFromBar(true)
  if (dangle) ragdoll.act('dangle')
  const at = bar.position.clone()
  const period = periodAbout(ragdoll, at)
  const hands = [rankOf(ragdoll, 'hand', -1), rankOf(ragdoll, 'hand', 1)]
  const behind: number[] = []
  let off = 0
  // Each frame read as the last one left it, then the bar driven on for the next by its own
  // velocity, as a page drives a deck (`physics.velocity`): where it stands after that frame.
  world.run(frames(5), (f) => {
    if (f > 0) {
      behind.push(massCentre(ragdoll).z - at.z)
      off = Math.max(off, maxOf(hands.map((k) => offBar(ragdoll, k, at))))
    }
    const speed = carried ? Math.min(SPEED, ACCEL * (f + 1) * STEP) : 0
    bar.physics!.velocity.set(0, 0, -speed)
    at.z -= speed * STEP
  })
  return { ragdoll, behind, off, period }
})

/** The times its swing goes back through its middle the same way, seconds after the carrier is
 *  at its speed: the swing about its mean there. */
function crossings(behind: readonly number[]) {
  const steady = behind.slice(frames(SPEED / ACCEL))
  const middle = mean(steady)
  const times: number[] = []
  for (let f = 1; f < steady.length; f++)
    if (steady[f - 1] < middle && steady[f] >= middle) times.push(f * STEP)
  return { times, mean: middle, steady }
}

test('hung from a bar a carrier sets off with, its grips go with the bar, it swings behind it, and on as a pendulum of its own build', async () => {
  const { ragdoll, behind, off, period } = await swungOnCarrier(false)
  assert.ok(ragdoll.is('gripping') && ragdoll.is('hanging'), 'it hangs on by its grips')
  assert.ok(off <= 0.05, `its hands ${n(off)} m from the bar's line at most`)
  // Behind the same body under a bar held still — the swing its hanging began with taken out —:
  // a pendulum of some 1.1 m carried off at 2.5 m/s² for 0.4 s swings back some 0.27 rad, 0.3 m.
  const still = (await swungOnCarrier(false, false)).behind
  const lag = maxOf(behind.slice(0, frames(1.5)).map((b, f) => b - still[f]))
  assert.ok(lag >= 0.12, `it swung ${n(lag)} m behind its bar as the carrier set off`)
  const { times } = crossings(behind)
  assert.ok(times.length >= 2, `its swing went back through its middle ${times.length} times`)
  const swung = (times[times.length - 1] - times[0]) / (times.length - 1)
  assert.ok(
    Math.abs(swung - period) <= 0.25 * period,
    `its swing takes ${n(swung)} s, a pendulum of its build ${n(period)} s`,
  )
})

test('asked to dangle, its swing under the carrier gives up more each swing than the plain body’s', async () => {
  // Its legs' some 0.08 m drawn up on a pendulum of 1.1 m: each half swing gives up some
  // 3 × 0.08 / 1.1, a fifth of its energy at best — a person's swing stilled in a few swings.
  const widths = []
  for (const dangle of [false, true]) {
    const { behind } = await swungOnCarrier(dangle)
    const { steady, mean: middle } = crossings(behind)
    widths.push(maxOf(steady.slice(-frames(2.5)).map((b) => Math.abs(b - middle))))
  }
  const [plain, dangled] = widths
  assert.ok(plain >= 0.1, `the plain body swings on: ${n(plain)} m over its last 2.5 s`)
  assert.ok(dangled <= 0.75 * plain, `dangling, ${n(dangled)} m over its last 2.5 s`)
})

/** The seconds `ragdoll` goes on gripping, 30 s at most (Infinity: it never let go). */
function heldFor(world: World, ragdoll: Ragdoll) {
  for (let f = 0; f < frames(30); f++) {
    world.run(1)
    if (!ragdoll.is('gripping')) return f * STEP
  }
  return Infinity
}

/** A person's hands (`grip`'s doc): what a pull of its weight takes of a hand's hold, and the rate
 *  they tire at; the rate the tests tire them at. */
const LOAD = 0.9,
  PERSON = 0.03,
  TIRE = 0.15

/** The seconds the row `gripFatigue`'s body hangs, by both hands or by its right alone, before its
 *  grips let it go, its hands a person's tiring at `tire` (`heldFor`). */
async function tiredBy(hands: 1 | 2, tire: number) {
  const { world, ragdoll } = await staged(ragdollBehaviour('gripFatigue'))
  ragdoll.tuning = { grip: { load: LOAD, tire } }
  if (hands === 1) ragdoll.release(-1)
  world.run(frames(0.5))
  return heldFor(world, ragdoll)
}

/** The seconds the law gives a person's fresh grip bearing `share` of its weight, tiring at `tire`
 *  (`grip.light` f₀): f = share · `LOAD`, (1 − f)·(1 − f₀) / (tire·(f − f₀)). */
function lawFor(share: number, tire: number) {
  const f = share * LOAD,
    light = tuned('grip.light')
  return ((1 - f) * (1 - light)) / (tire * (f - light))
}

test('its grips tire: by both hands it hangs as long as their endurance gives, by one hand a share of it, and the law gives a person’s times', async () => {
  // A person hangs by both hands some 30 s to a minute, by one a few seconds.
  const [both, one] = [lawFor(0.5, PERSON), lawFor(1, PERSON)]
  assert.ok(both >= 30 && both <= 60, `fresh, by both hands ${n(both)} s`)
  assert.ok(one >= 1 && one <= 10, `fresh, by one hand ${n(one)} s`)
  const [byBoth, byOne] = [await tiredBy(2, TIRE), await tiredBy(1, TIRE)]
  const expected = lawFor(0.5, TIRE)
  assert.ok(
    Math.abs(byBoth - expected) <= 0.35 * expected,
    `by both hands it let go at ${n(byBoth)} s, ${n(expected)} s by the law`,
  )
  assert.ok(byOne <= byBoth / 4, `by one hand at ${n(byOne)} s, by both at ${n(byBoth)} s`)
})

test('a light hold never tires: its feet on the ground, it holds the bar over its head 15 s on, then its feet off the ground the same hold lets go when a fresh one does', async () => {
  const { world, ragdoll } = await staged(ragdollBehaviour('holdBar'))
  ragdoll.show('holdBar')
  world.run(frames(2))
  assert.ok(ragdoll.is('gripping'), 'it took hold of the bar')
  ragdoll.tuning = { grip: { load: LOAD, tire: TIRE } }
  world.run(frames(15))
  assert.ok(ragdoll.is('gripping') && ragdoll.is('standing'), 'it holds on, on its feet')
  // Hanging, each hand bears half its weight: as long as a fresh grip does, the light hold having
  // left its endurance whole — tired by it, sooner; untired by anything, never.
  lowerGround(world, ragdoll)
  const [held, law] = [heldFor(world, ragdoll), lawFor(0.5, TIRE)]
  assert.ok(
    Math.abs(held - law) <= 0.35 * law,
    `hanging, it let go at ${n(held)} s, ${n(law)} s by the law`,
  )
})

test('a person’s grip holds what its strength leaves it: two hands each holding ¾ of its weight hold it healthy, and let go once its health is down to a fifth', async () => {
  for (const hurt of [false, true]) {
    const { world, ragdoll } = await hungFromBar(false, 0.75)
    // A person's hands (`grip.load`): a grip that feels its load holds the page's strength as its
    // body's strength leaves it — as made, whole (`ragdollReflexes.h` law 10).
    ragdoll.tuning = { grip: { load: LOAD } }
    // A fifth of its health leaves its muscles and grips 1 − 0.8 × (1 − health.floor): 0.48, its
    // hands then holding 0.36 of its weight each where each bears half of it.
    if (hurt) ragdoll.act('health', { value: 0.2 })
    world.run(frames(2))
    assert.equal(
      ragdoll.is('gripping'),
      !hurt,
      `${hurt ? 'hurt' : 'healthy'}: it ${ragdoll.is('gripping') ? 'holds on' : 'let go'}`,
    )
  }
})
