// Balancing with no step, a ragdoll pushed lightly sways at its hips over its feet: its pose moved
// to keep its centre over them, its planted legs reach their ankles from its hips as moved, and
// its feet stay where they stand.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import { heard, shove } from './ragdollReflexes.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** A light shove on the trunk, N·s: its capture point goes past its padded feet into the hips'
 *  reach — the trunk bent its whole 0.5 rad —, short of a step. */
const LIGHT = 18
/** How far the chest must sway from over the pelvis, metres: the hips at work. */
const SWAY = 0.03
/** How far a planted sole may slide across the ground, metres. The pose moved some 0.15 m at a
 *  full bend, a planted leg left reaching its old ankle pulls its calf's top along and its sole
 *  some centimetres; a leg reaching anew leaves it where it stands. */
const SLIDE = 0.012

/** Where part `k`'s far end stands now: twice its capsule's centre along it, from its joint — a
 *  calf's, its sole. */
const tipOf = (ragdoll: Ragdoll, k: number) =>
  new Vector3(...ragdoll.asset.parts[k].center)
    .multiplyScalar(2)
    .applyQuaternion(ragdoll.parts[k].quaternion)
    .add(ragdoll.parts[k].position)

/** The chest's place over the pelvis's, across up. */
function lean(ragdoll: Ragdoll) {
  const chest = ragdoll.part('chest').position,
    pelvis = ragdoll.part('pelvis').position
  return [chest.x - pelvis.x, chest.z - pelvis.z]
}

test('pushed lightly, it sways at its hips and takes no step: its planted feet do not slide', async () => {
  const world = await ragdollWorld()
  const { ragdoll } = world.place()
  // A hit takes no hold away: the stance alone answers the push.
  ragdoll.reflexes = { stagger: 0 }
  const told = heard(ragdoll)
  world.run(2)
  ragdoll.mode = 'active'
  world.run(40)
  const soles = ragdoll.parts.filter(({ role }) => role === 'calf').map(({ index }) => index)
  const planted = soles.map((k) => tipOf(ragdoll, k))
  const upright = lean(ragdoll)
  shove(ragdoll, [0, 0, -1], LIGHT)
  let slid = 0,
    swayed = 0
  for (let f = 0; f < 90; f++) {
    world.run(1)
    soles.forEach((k, s) => {
      const sole = tipOf(ragdoll, k)
      slid = Math.max(slid, Math.hypot(sole.x - planted[s].x, sole.z - planted[s].z))
    })
    const [x, z] = lean(ragdoll)
    swayed = Math.max(swayed, Math.hypot(x - upright[0], z - upright[1]))
  }
  assert.ok(!told.includes('stumbled'), `it took no step (${told})`)
  assert.ok(
    swayed > SWAY,
    `it swayed at its hips (its chest ${swayed.toFixed(3)} m from over its pelvis)`,
  )
  assert.ok(slid < SLIDE, `a planted sole slid ${slid.toFixed(4)} m, at most ${SLIDE}`)
})

/** How far under the ground a model is set, metres: its soles on the ground — its animation holds
 *  them 5 cm over it —, and 8 cm in it, as a sole's capsule thicker than the foot it wraps stands. */
const ON = 0.05
const IN = 0.13

/** Made `low` under the ground and left to stand 3 s: its pelvis's height and what it told. */
async function stoodLow(low: number) {
  const world = await ragdollWorld()
  const { ragdoll, model } = world.place()
  model.position.y = -low
  const told = heard(ragdoll)
  world.run(2)
  ragdoll.mode = 'active'
  world.run(180)
  return { y: ragdoll.part('pelvis').position.y, told }
}

test('made with its soles 8 cm in the ground, it stands on it: lifted out, as high as one made with its soles on the ground, its balance kept', async () => {
  const on = await stoodLow(ON)
  const sunk = await stoodLow(IN)
  assert.ok(!sunk.told.includes('lostBalance'), `it kept its balance (${sunk.told})`)
  assert.ok(
    Math.abs(sunk.y - on.y) < 0.01,
    `its pelvis at ${sunk.y.toFixed(3)} m, ${on.y.toFixed(3)} m made on the ground`,
  )
})
