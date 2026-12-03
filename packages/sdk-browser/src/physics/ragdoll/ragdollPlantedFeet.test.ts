// Balancing with no step, a ragdoll pushed lightly sways at its hips over its feet: its pose moved
// to keep its centre over them, its planted legs reach their ankles from its hips as moved, and
// its feet stay where they stand. The light shove is the body's own: the strongest its hips take
// with no step, found by halving — what its hips reach depends on how its weight is shared
// between its trunk and its limbs, never one number for every body.
import test from 'node:test'
import assert from 'node:assert/strict'
import { sum } from '../../../../math/src/scalar/quantile.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import { G, tipOf, type World } from './ragdollBehaviour.fixture.ts'
import { n } from './ragdollBehaviourBody.fixture.ts'
import { partMasses } from './ragdollMeasures.ts'
import { massCentre, shove, standing } from './ragdollReflexes.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** Halvings of the search for the strongest shove its hips take: within a 64th of a leg's push. */
const HALVINGS = 6
/** How far apart along x the search's bodies stand, metres: none touches another. */
const APART = 3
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

/** The search's `k`th humanoid standing in `world`, a hit taking no hold away — the stance alone
 *  answers the push —, and every event it told. */
const stand = (world: World, k: number) =>
  standing({ world, at: [(k - HALVINGS / 2) * APART, 0, 0], reflexes: { stagger: 0 }, frames: 40 })

/** The push that carries `ragdoll`'s capture point a leg past its centre, N·s, far past what its
 *  hips take: its mass, as the module runs it (`partMasses`), times a leg times its pendulum's rate
 *  √(G / h), h its centre's height over the ground. */
function legPush(ragdoll: Ragdoll) {
  const mass = sum(partMasses(ragdoll.asset))
  return mass * ragdoll.measures.leg * Math.sqrt(G / massCentre(ragdoll).y)
}

/** Shoves `body` forward by `impulse` N·s and watches it 1.5 s: whether it stepped or lost its
 *  balance, how far its chest swayed from over its pelvis, how far a planted sole — a calf's tip —
 *  slid across the ground. */
function pushed({ world, ragdoll, told }: Awaited<ReturnType<typeof stand>>, impulse: number) {
  const soles = ragdoll.parts.filter(({ role }) => role === 'calf').map(({ index }) => index)
  const planted = soles.map((k) => tipOf(ragdoll, k))
  const upright = lean(ragdoll)
  shove(ragdoll, [0, 0, -1], impulse)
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
  const stepped = told.includes('stumbled') || told.includes('lostBalance')
  return { impulse, stepped, swayed, slid, told: told.join(', ') || 'nothing' }
}

test('pushed lightly, it sways at its hips and takes no step: its planted feet do not slide', async () => {
  // Halved between none and a leg's push: the strongest shove it took with no step.
  const world = await ragdollWorld()
  let [low, high] = [0, 0]
  let light: ReturnType<typeof pushed> | null = null
  for (let k = 0; k < HALVINGS; k++) {
    const body = await stand(world, k)
    if (k === 0) high = legPush(body.ragdoll)
    const tried = pushed(body, (low + high) / 2)
    if (tried.stepped) high = tried.impulse
    else [low, light] = [tried.impulse, tried]
  }
  assert.ok(light, `it took a step under every shove down to ${n(high)} N·s`)
  const shoved = `shoved ${n(light.impulse)} N·s, the strongest it took with no step (${n(high)} stepped; told ${light.told})`
  assert.ok(
    light.swayed > SWAY,
    `it swayed at its hips (its chest ${light.swayed.toFixed(3)} m from over its pelvis): ${shoved}`,
  )
  assert.ok(
    light.slid < SLIDE,
    `a planted sole slid ${light.slid.toFixed(4)} m, at most ${SLIDE}: ${shoved}`,
  )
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
