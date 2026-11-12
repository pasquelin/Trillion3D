// A fall from a height taken as a trained person takes it (`ragdollReflexes.h` laws 15 and 16),
// measured as a person's on the test humanoid: from a drop its legs take, it lands on its feet, its
// knees and hips giving no deeper than `roll.absorb` and no harder than its legs push; past it, it
// rolls out over a shoulder — its head never on the ground — no faster than a person turns, and
// stands again; past what a roll takes, its hands meet the ground and it stays down; untrained,
// its roll's numbers change nothing, bit for bit, and standing it casts no more. Each row's proof
// first (`FALLS_PROOFS`). Lengths in metres, a frame one fixed step; its front -z, its right +x.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ragdollBehaviour,
  type RagdollBehaviourId,
  type RagdollNeed,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { angleOf, centreOf, G, HUMANOID, STEP, tune } from './ragdollBehaviour.fixture.ts'
import { n, rankOf, stepCasts, trunkOf, tuned } from './ragdollBehaviourBody.fixture.ts'
import { prove } from './ragdollBehaviourProof.fixture.ts'
import { FALLS_PROOFS } from './ragdollBehaviourProofsFalls.fixture.ts'
import { motionOf, solesHeight, staged } from './ragdollBehaviourStand.fixture.ts'
import { FNV_SEED, foldPoses, heard } from './ragdollReflexes.fixture.ts'
import type { RagdollPerformParams } from './ragdollTypes.ts'

prove(FALLS_PROOFS)

/** How high over the ground the head's centre stays through a roll, m: its radius and a margin —
 *  it never touches. How near the ground an upper arm's centre comes as its shoulder takes the
 *  roll, m: its radius and a margin. */
const HEAD_CLEAR = 0.12
const SHOULDER_DOWN = 0.15
/** The fastest a person's trunk turns rolling out of a landing, rad/s: some two turns a second. */
const ROLL_FASTEST = 4 * Math.PI

/**
 * Row `id` shown with `params` in its own scene but for its drop, `drop`, for its row's time: what
 * it told, how low its head's centre and its upper arms' came, how far under its standing height
 * its pelvis came, the most its centre of mass was borne up, m/s² — its rise's change over a frame
 * past gravity's —, the fastest its trunk turned, rad/s, and rose, m/s, and whether it stands and
 * has fallen at the end.
 */
async function dropped(
  id: RagdollBehaviourId,
  drop: RagdollNeed,
  params: RagdollPerformParams = {},
) {
  const row = ragdollBehaviour(id)
  const { world, ragdoll } = await staged({ ...row, needs: [{ kind: 'floor' }, drop] })
  const told = heard(ragdoll)
  const [pelvis, head] = [rankOf(ragdoll, 'pelvis'), rankOf(ragdoll, 'head')]
  const arms = [rankOf(ragdoll, 'upperArm', -1), rankOf(ragdoll, 'upperArm', 1)]
  const stood = centreOf(ragdoll, pelvis).y - solesHeight(ragdoll)
  const trunk = () => trunkOf(ragdoll)
  const motion = motionOf(ragdoll)
  ragdoll.show(id, params)
  let [headLow, armLow, pelvisLow] = [Infinity, Infinity, Infinity]
  let [borne, turned, rising] = [0, 0, 0]
  let before = trunk()
  for (let f = 0; f < row.within / STEP; f++) {
    world.run(1)
    const was = motion.velocity.y
    motion.read()
    borne = Math.max(borne, (motion.velocity.y - was) / STEP + G)
    rising = Math.max(rising, motion.velocity.y)
    headLow = Math.min(headLow, centreOf(ragdoll, head).y)
    armLow = Math.min(armLow, centreOf(ragdoll, arms[0]).y, centreOf(ragdoll, arms[1]).y)
    pelvisLow = Math.min(pelvisLow, centreOf(ragdoll, pelvis).y)
    const now = trunk()
    turned = Math.max(turned, angleOf(now, before) / STEP)
    before = now
  }
  const [standing, fallen] = [ragdoll.is('standing'), ragdoll.is('fallen')]
  const depth = stood - pelvisLow
  return { told, headLow, armLow, depth, borne, turned, rising, standing, fallen }
}

test('from half a height the trained body lands on its feet and stays on them: its knees and hips give, no deeper than roll.absorb, its centre borne no harder than its legs push', async () => {
  const feet = await dropped('landRoll', { kind: 'drop', height: 0.5 })
  const told = `told ${feet.told.join(', ')}; its pelvis ${n(feet.depth)} m down, borne up at ${n(feet.borne)} m/s²`
  assert.ok(feet.standing, `on its feet at the end (${told})`)
  // From 0.9 m it lands at 4.2 m/s: its legs stop it within 0.36 m at 3.5 times its weight.
  assert.ok(feet.depth > 0.1, `its knees and hips gave (${told})`)
  const absorb = tuned('roll.absorb') * HUMANOID.leg
  assert.ok(feet.depth <= absorb + 0.05, `no deeper than roll.absorb (${told})`)
  assert.ok(feet.borne <= 2 * tuned('roll.brake') * G, `within twice its legs' push (${told})`)
  assert.ok(feet.armLow > 0.3, `on its feet alone, no shoulder down (${told})`)
})

test('dropped a height moving on, it rolls over a shoulder, never over its head, no faster than a person turns, and stands again', async () => {
  const rolled = await dropped('landRoll', ragdollBehaviour('landRoll').needs[1])
  const told = `told ${rolled.told.join(', ')}; head down to ${n(rolled.headLow)} m, a shoulder to ${n(rolled.armLow)} m, ${n(rolled.turned)} rad/s at most`
  assert.ok(rolled.armLow < SHOULDER_DOWN, `a shoulder took the roll (${told})`)
  assert.ok(rolled.headLow > HEAD_CLEAR, `its head never met the ground (${told})`)
  assert.ok(rolled.turned <= ROLL_FASTEST, `its trunk turned at a person's rate (${told})`)
  assert.ok(rolled.standing && rolled.rising > 0.3, `it came up and stands (${told})`)
})

test('past what a roll takes — four heights —, the trained body meets the ground with its hands and legs together, its chin tucked, its head kept higher than the untrained body’s, and stays down; from one and a half it stands again', async () => {
  const four: RagdollNeed = { kind: 'drop', height: 4, run: 1 }
  const [high, plain] = [
    await dropped('smartFall', four),
    await dropped('smartFall', four, { skill: 0 }),
  ]
  const told = `told ${high.told.join(', ')}; its head down to ${n(high.headLow)} m, untrained ${n(plain.headLow)} m`
  assert.ok(high.told.includes('braced'), `its hands met the ground (${told})`)
  assert.ok(high.fallen && !high.standing, `down at the end (${told})`)
  assert.ok(
    high.headLow > plain.headLow,
    `spread, its chin tucked, its head came less low (${told})`,
  )
  const lower = await dropped('smartFall', { kind: 'drop', height: 1.5, run: 1 })
  assert.ok(lower.standing, `from 1.5 heights, up again (told ${lower.told.join(', ')})`)
  assert.ok(lower.headLow > HEAD_CLEAR, `its head never met the ground: ${n(lower.headLow)} m`)
})

/** The landing row's fall shown with `params`: the digest of its poses frame by frame. */
async function digestOf(params: RagdollPerformParams) {
  const row = ragdollBehaviour('landRoll')
  const { world, ragdoll } = await staged(row)
  ragdoll.show('landRoll', params)
  let hash = FNV_SEED
  for (let f = 0; f < row.within / STEP; f++) {
    world.run(1)
    hash = foldPoses([ragdoll], hash)
  }
  return hash
}

test('untrained, its roll numbers change nothing of a fall, bit for bit; standing still, a trained body casts no more than an untrained one', async () => {
  const [low, high] = [
    { skill: 0, absorb: 0.2, up: 2 },
    { skill: 0, absorb: 0.7, up: 20 },
  ]
  assert.equal(await digestOf(low), await digestOf(high))
  const casts: number[] = []
  for (const skill of [0, 1])
    casts.push((await stepCasts((_, world, id) => tune(world, id, { roll: { skill } }), 0)).casts)
  assert.equal(casts[1], casts[0], `standing, ${casts[1]} casts trained, ${casts[0]} untrained`)
})
