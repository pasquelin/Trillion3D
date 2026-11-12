// Balancing with no step, a ragdoll pushed lightly sways at its hips over its feet: its pose moved
// to keep its centre over them, its planted legs reach their ankles from its hips as moved, and
// its feet stay where they stand.
import test from 'node:test'
import assert from 'node:assert/strict'
import { tipOf } from './ragdollBehaviour.fixture.ts'
import { shove, standing } from './ragdollReflexes.fixture.ts'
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

/** The chest's place over the pelvis's, across up. */
function lean(ragdoll: Ragdoll) {
  const chest = ragdoll.part('chest').position,
    pelvis = ragdoll.part('pelvis').position
  return [chest.x - pelvis.x, chest.z - pelvis.z]
}

test('pushed lightly, it sways at its hips and takes no step: its planted feet do not slide', async () => {
  // A hit takes no hold away: the stance alone answers the push.
  const { world, ragdoll, told } = await standing({ reflexes: { stagger: 0 }, frames: 40 })
  // A calf's tip, its sole.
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
  const { ragdoll, told } = await standing({ at: [0, -low, 0], frames: 180 })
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
