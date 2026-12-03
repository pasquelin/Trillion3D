// A step lands its foot over the ground found under it, as high over it as the animation stands
// its soles, not at the height the animation holds the ankle: on flat ground its sole comes down
// as high as it stood, and off a kerb as high over the road below. Toward a wall it goes level, to
// be stopped by it: no foot is lifted up the wall.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ragdollWorld } from './ragdoll.fixture.ts'
import { block, lowestOf } from './ragdollBehaviour.fixture.ts'
import { solesOf } from './ragdollBehaviourStand.fixture.ts'
import { shove, standing, STEPS_ONCE } from './ragdollReflexes.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'
import { maxOf, minOf } from '../../../../math/src/sequence/lists.ts'

/** A shove harder than the one that makes it step once (`STEPS_ONCE`), N·s: its step goes past a
 *  kerb's edge 0.1 m ahead of its ankles. */
const OFF = 70
/** The kerb: its height and its edge (`z`; the humanoid faces `-z`), metres. */
const KERB = 0.15
const EDGE = -0.1
/** How far from the height it stood at a sole may land, metres: the animation holds the
 *  humanoid's soles 0.05 m over its model's place, and a step lands its sole as high over the
 *  ground it finds — off the kerb, one landing at the animation's height stops 0.2 m over the
 *  road. */
const DOWN = 0.02
/** The wall's face (`z`), metres: nearer than the step the shove asks for, some 0.36 m; and its
 *  height, metres: over where a step up is looked for from (`teeter.drop`, 0.4 m), under its
 *  hips, which a higher wall stops before it steps. The most a foot rises over where it stood on
 *  a level step, metres: its lift, 0.08 of a leg — a landing looked for from inside the wall
 *  stood a step's height up it, 0.4 m. */
const FACE = -0.3
const WALL = 0.6
const LIFTED = 0.15

/** The heights of its soles' lowest points, its calves' with no foot. */
const soles = (ragdoll: Ragdoll) => solesOf(ragdoll).map((k) => lowestOf(ragdoll, k))

test('on flat ground, a step lands its sole as high over the ground as it stood', async () => {
  const { world, ragdoll, told } = await standing()
  const stood = maxOf(soles(ragdoll))
  shove(ragdoll, [0, 0, -1], STEPS_ONCE)
  for (let f = 0; f < 60 && !told.includes('stumbled'); f++) world.run(1)
  assert.ok(told.includes('stumbled'), `it stepped (${told})`)
  // Its steps over, it stands.
  world.run(120)
  const heights = soles(ragdoll)
  assert.ok(!told.includes('lostBalance'), `it kept its balance (${told})`)
  assert.ok(
    heights.every((h) => Math.abs(h - stood) < DOWN),
    `its soles stand ${heights.map((h) => h.toFixed(3))} m over the ground, ${stood.toFixed(3)} before its steps`,
  )
})

test('stepping off a kerb, the foot comes down as high over the road below as it stood on the kerb', async () => {
  const world = await ragdollWorld()
  block(world, [2, KERB, 1.6], [0, KERB / 2, EDGE + 0.8])
  const { ragdoll, told } = await standing({ world, at: [0, KERB, 0] })
  const stood = maxOf(soles(ragdoll)) - KERB
  shove(ragdoll, [0, 0, -1], OFF)
  // While it keeps its balance: a fall brings any foot down.
  let lowest = Infinity
  for (let f = 0; f < 50 && !told.includes('lostBalance'); f++) {
    world.run(1)
    lowest = Math.min(lowest, minOf(soles(ragdoll)))
  }
  assert.ok(told.includes('stumbled'), `it stepped (${told})`)
  assert.ok(
    lowest < stood + DOWN,
    `its lowest sole came ${lowest.toFixed(3)} m over the road at the least; it stood ${stood.toFixed(3)} m over the kerb`,
  )
})

test('pushed toward a wall too high to step on, its step goes level: no foot is lifted up the wall', async () => {
  const world = await ragdollWorld()
  block(world, [2, WALL, 0.4], [0, WALL / 2, FACE - 0.2])
  const { ragdoll, told } = await standing({ world })
  const stood = maxOf(soles(ragdoll))
  shove(ragdoll, [0, 0, -1], STEPS_ONCE)
  let highest = stood
  for (let f = 0; f < 90 && !told.includes('lostBalance'); f++) {
    world.run(1)
    highest = Math.max(highest, maxOf(soles(ragdoll)))
  }
  assert.ok(told.includes('stumbled'), `it stepped (${told})`)
  assert.ok(
    highest - stood < LIFTED,
    `a sole rose ${(highest - stood).toFixed(3)} m over where it stood, at most ${LIFTED}`,
  )
})
