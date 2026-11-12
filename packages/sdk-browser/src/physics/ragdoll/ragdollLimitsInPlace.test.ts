// A role's joints' limits and every joint's soft limit set by a behaviour (`perform('limits')`,
// `'softLimits'`) are set in place on the made ragdoll's joints (RAGDOLL_LIMITS), on a live
// character: its bodies, their motion and the hits asked are kept,
// and a joint bent past a narrower limit comes back within it. And a joint forced into its limits
// harder than `tuning.fracture.strength` stands breaks: it turns `fracture.give` past them, tells
// so, fells a body standing on it, and is whole again once the strength is 0.
import test from 'node:test'
import assert from 'node:assert/strict'
import { BODY_INDEX, OP } from '../../../../sdk-core/src/physics/layout.ts'
import { ragdollBehaviour } from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import {
  RAGDOLL_LIMITS_PART_WORDS,
  RAGDOLL_LIMITS_WORDS,
  RAGDOLL_PART_AT,
  RAGDOLL_PART_WORDS,
  RAGDOLL_WORDS,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { ragdollPage, ragdollWorld } from './ragdoll.fixture.ts'
import type { RagdollHandle } from './ragdoll.ts'
import { angleOf, STEP, wayOf } from './ragdollBehaviour.fixture.ts'
import { staged } from './ragdollBehaviourStand.fixture.ts'
import { heard, NO_REFLEXES } from './ragdollReflexes.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'
import { ofOp, taken } from './ragdollWords.fixture.ts'

/** The humanoid's half cones and twist range (`ragdoll.fixture.ts`), rad. */
const CONE = Math.PI / 4,
  TWIST = 0.4
/** m/s² of the world's pull. */
const G = 9.81

/** Part `k`'s four limits and soft limit in a RAGDOLL_LIMITS' floats. */
const limitsOf = (floats: Float32Array, k: number) => {
  const at = RAGDOLL_LIMITS_WORDS + k * RAGDOLL_LIMITS_PART_WORDS
  return [...floats.subarray(at, at + RAGDOLL_LIMITS_PART_WORDS)]
}
/** `values` as the floats a command holds them. */
const floated = (values: readonly number[]) => values.map(Math.fround)

test("'limits' and 'softLimits' on a made ragdoll write RAGDOLL_LIMITS, never RAGDOLL: a hit asked in the same frame is kept (no module)", () => {
  const page = ragdollPage()
  const { ragdoll } = page.place()
  page.frame()
  taken(page.writer)
  const calf = ragdoll.part('calf', -1).index,
    thigh = ragdoll.part('thigh', -1).index
  ragdoll.hit(ragdoll.part('chest').position, { x: 0, y: 0, z: 5 })
  ragdoll.perform('limits', { role: 'calf', scale: 0.5 })
  page.frame()
  const written = taken(page.writer)
  assert.deepEqual(ofOp(written, OP.ragdoll), [], 'not made again')
  assert.equal(ofOp(written, OP.impulseAt).length, 1, 'the hit asked kept')
  const limits = ofOp(written, OP.ragdollLimits)
  assert.equal(limits.length, 1, 'one RAGDOLL_LIMITS')
  const [{ floats }] = limits
  const halved = floated([CONE / 2, CONE / 2, -TWIST / 2, TWIST / 2, 0, 0, 0])
  assert.deepEqual(limitsOf(floats, calf), halved, "the calf's halved")
  assert.deepEqual(limitsOf(floats, thigh), floated([CONE, CONE, -TWIST, TWIST, 0, 0, 0]))
  ragdoll.perform('softLimits', { margin: 0.1, frequency: 4, damping: 1 })
  page.frame()
  const soft = taken(page.writer)
  assert.deepEqual(ofOp(soft, OP.ragdoll), [], 'not made again')
  const [{ floats: springs }] = ofOp(soft, OP.ragdollLimits)
  assert.deepEqual(limitsOf(springs, calf).slice(4), floated([0.1, 4, 1]), 'its soft limit')
  page.frame()
  assert.deepEqual(ofOp(taken(page.writer), OP.ragdollLimits), [], 'nothing changed: none')
  // With no margin, each joint's own soft limit again: the humanoid's asset gives none.
  ragdoll.perform('softLimits', { margin: 0 })
  page.frame()
  const [{ floats: own }] = ofOp(taken(page.writer), OP.ragdollLimits)
  assert.deepEqual(limitsOf(own, calf).slice(4), [0, 0, 0], "the asset's own: none")
  assert.equal(ragdoll.asset.parts[calf].joint.soft, undefined)
  ragdoll.perform('softLimits', { margin: 0 })
  page.frame()
  assert.deepEqual(ofOp(taken(page.writer), OP.ragdollLimits), [], 'asked again: none')
})

test("'limits' on a ragdoll not made yet writes no RAGDOLL_LIMITS: its make holds them (no module)", () => {
  const page = ragdollPage()
  const { ragdoll } = page.place()
  ragdoll.perform('limits', { role: 'calf', scale: 0.5 })
  assert.ok((ragdoll as RagdollHandle)._framer, 'framed on its animation to find the body')
  page.frame()
  const written = taken(page.writer)
  assert.deepEqual(ofOp(written, OP.ragdollLimits), [])
  const [made] = ofOp(written, OP.ragdoll)
  const calf = ragdoll.part('calf', -1).index
  const at = RAGDOLL_WORDS + calf * RAGDOLL_PART_WORDS + RAGDOLL_PART_AT.limits
  assert.deepEqual([...made.floats.subarray(at, at + 2)], floated([CONE / 2, CONE / 2]))
  assert.equal((ragdoll as RagdollHandle)._framer, null, 'its bodies made, its framer let go of')
})

test("'limits' and 'softLimits' asked again as the joints stand write nothing: a page may ask them each frame (no module)", () => {
  const page = ragdollPage()
  const { ragdoll } = page.place()
  page.frame()
  taken(page.writer)
  const calves = { role: 'calf', scale: 0.5 },
    springs = { margin: 0.1, frequency: 4, damping: 1 }
  const asks = [
    ['the calves halved', 'limits', calves, 1],
    ['the calves halved again', 'limits', calves, 0],
    ['springs', 'softLimits', springs, 1],
    ['the springs again', 'softLimits', springs, 0],
    ['the calves halved again, springs on', 'limits', calves, 0],
    ['the calves as the asset gives them', 'limits', { role: 'calf', scale: 1 }, 1],
  ] as const
  const written = asks.map(([name, id, params]) => {
    ragdoll.perform(id, params)
    page.frame()
    return `${name}: ${ofOp(taken(page.writer), OP.ragdollLimits).length}`
  })
  assert.deepEqual(
    written,
    asks.map(([name, , , count]) => `${name}: ${count}`),
  )
})

/** A limp humanoid with no reflexes, its soles dropped from `height` m, `frames` frames into its
 *  fall. */
async function falling(height: number, frames: number) {
  const world = await ragdollWorld()
  const { ragdoll, model } = world.place()
  model.position.y = height
  ragdoll.reflexes = NO_REFLEXES
  world.run(2)
  ragdoll.fall()
  world.run(frames)
  return { world, ragdoll }
}

test("'limits' 0.3 s into a fall from 3 m leaves the fall as it was: the pelvis falls on, a frame on, as before", async () => {
  const { world, ragdoll } = await falling(3, 17)
  const pelvis = () => ragdoll.parts[0].position.y
  const before = pelvis()
  world.run(1)
  const at = pelvis(),
    was = (at - before) / STEP
  assert.ok(was < -2.5, `falling at ${was.toFixed(3)} m/s`)
  ragdoll.perform('limits', { role: 'calf', scale: 0.5 })
  world.run(1)
  const now = (pelvis() - at) / STEP,
    free = was - G * STEP
  assert.ok(
    Math.abs(now - free) <= 0.05 * Math.abs(was),
    `falling at ${now.toFixed(3)} m/s a frame on, ${free.toFixed(3)} in free fall`,
  )
})

/** The left knee's swing, rad: its calf's long axis off its thigh's. */
function kneeOf(ragdoll: Ragdoll) {
  const down = [0, -1, 0]
  return angleOf(
    wayOf(ragdoll, ragdoll.part('thigh', -1).index, down),
    wayOf(ragdoll, ragdoll.part('calf', -1).index, down),
  )
}

test('a knee bent past a narrower limit set as it falls comes back within it', async () => {
  const { world, ragdoll } = await falling(6, 2)
  const calf = ragdoll.part('calf', -1)._engine & BODY_INDEX
  // Its left calf swung about the knee's bending axis until the knee is bent well past half its
  // cone, then left to fall.
  for (let f = 0; f < 20 && kneeOf(ragdoll) < 0.6; f++) {
    world.writer.angularVelocity(calf, [-10, 0, 0])
    world.run(1)
  }
  world.run(5)
  const bent = kneeOf(ragdoll)
  assert.ok(bent > CONE / 2 + 0.15, `bent ${bent.toFixed(3)} rad, past ${(CONE / 2).toFixed(3)}`)
  ragdoll.perform('limits', { role: 'calf', scale: 0.5 })
  world.run(15)
  const knee = kneeOf(ragdoll)
  assert.ok(
    knee <= CONE / 2 + 0.02,
    `bent ${bent.toFixed(3)} rad, the knee at ${knee.toFixed(3)} rad, its limit ${(CONE / 2).toFixed(3)}`,
  )
})

/** Swings `ragdoll`'s left calf about its knee's bending axis at `spin` rad/s for six frames, into
 *  the knee's limit, then lets it go for 20: the knee's widest swing, rad. */
function swung(world: Awaited<ReturnType<typeof ragdollWorld>>, ragdoll: Ragdoll, spin: number) {
  const calf = ragdoll.part('calf', -1)._engine & BODY_INDEX
  let most = 0
  for (let f = 0; f < 26; f++) {
    if (f < 6) world.writer.angularVelocity(calf, [-spin, 0, 0])
    world.run(1)
    most = Math.max(most, kneeOf(ragdoll))
  }
  return most
}
const brokenOf = (ragdoll: Ragdoll) =>
  ragdoll.parts.filter((part) => part.broken).map((part) => `${part.role} ${part.side}`)

test('a knee swung into its limit harder than its bone stands breaks: it turns a radian past its cone, alone, and is whole again with no strength; four times as strong, it holds', async () => {
  // From 15 m, it falls on all the while.
  const strong = await falling(15, 2)
  strong.ragdoll.tuning = { fracture: { strength: 0.8 } }
  const held = swung(strong.world, strong.ragdoll, 20)
  assert.ok(held <= CONE + 0.08, `held at ${held.toFixed(3)} rad, its cone ${CONE.toFixed(3)}`)
  assert.deepEqual(brokenOf(strong.ragdoll), [], 'none broken')
  assert.ok(!strong.ragdoll.is('broken'))
  const { world, ragdoll } = await falling(15, 2)
  ragdoll.tuning = { fracture: { strength: 0.2 } }
  const most = swung(world, ragdoll, 20)
  // Its limits opened by `fracture.give`, 1 rad: it swings to them.
  assert.ok(most > CONE + 0.9 && most <= CONE + 1.08, `swung to ${most.toFixed(3)} rad`)
  assert.deepEqual(brokenOf(ragdoll), ['calf -1'], 'its left knee alone')
  assert.ok(ragdoll.is('broken'), 'told broken')
  // Open by its `give` as it now stands: narrowed, the knee swung again goes no farther.
  ragdoll.tuning = { fracture: { give: 0.3 } }
  world.run(40)
  const given = swung(world, ragdoll, 20)
  assert.ok(given <= CONE + 0.38, `open by 0.3 rad, swung to ${given.toFixed(3)} rad`)
  ragdoll.tuning = { fracture: { strength: 0 } }
  world.run(40)
  // Still swinging as it falls, it is held where a whole knee is.
  const knee = kneeOf(ragdoll)
  assert.ok(knee <= CONE + 0.08, `whole again, the knee back at ${knee.toFixed(3)} rad`)
  assert.deepEqual(brokenOf(ragdoll), [])
  assert.ok(!ragdoll.is('broken'), 'told whole')
})

test('a knee broken under a body on its feet, its balance is lost at once; whole, the same swing leaves it standing', async () => {
  const shown = async (strength: number) => {
    const world = await ragdollWorld()
    const { ragdoll } = world.place()
    ragdoll.mode = 'active'
    ragdoll.reflexes = { getUp: 0 }
    world.run(60)
    const told = heard(ragdoll)
    ragdoll.tuning = { fracture: { strength } }
    swung(world, ragdoll, 40)
    return { ragdoll, told }
  }
  const whole = await shown(0)
  assert.deepEqual([brokenOf(whole.ragdoll), whole.told], [[], []], 'nothing broken, nothing told')
  assert.ok(whole.ragdoll.is('standing'), 'on its feet')
  const { ragdoll, told } = await shown(0.2)
  assert.ok(ragdoll.part('calf', -1).broken, `its left knee broken (${brokenOf(ragdoll)})`)
  assert.equal(told[0], 'lostBalance', `its balance lost (${told})`)
  assert.ok(!ragdoll.is('standing'), 'off its feet')
})

test("struck on a hand as its row says, its elbow breaks alone and it stands on, its forearm hanging loose; whole again, its arm is its muscles' again", async () => {
  const { world, ragdoll } = await staged(ragdollBehaviour('fracture'))
  const hand = ragdoll.part('hand', 1),
    up = hand.position.y
  ragdoll.show('fracture')
  world.run(60)
  assert.deepEqual(brokenOf(ragdoll), ['lowerArm 1'], 'its right elbow alone')
  const hung = up - hand.position.y
  assert.ok(hung > 0.25, `its hand hangs ${hung.toFixed(3)} m under where its arm held it`)
  assert.ok(ragdoll.is('standing'), 'on its feet')
  ragdoll.tuning = { fracture: { strength: 0 } }
  world.run(90)
  const back = Math.abs(up - hand.position.y)
  assert.ok(back < 0.05, `whole again, its hand ${back.toFixed(3)} m from where its arm holds it`)
})
