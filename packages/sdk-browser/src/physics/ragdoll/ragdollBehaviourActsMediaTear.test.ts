// A limb torn off (`ragdollTear.cpp`, `RAGDOLL_TUNING.tear`), measured on the test humanoid: a
// crash's blow on its hand past what a person's wrist stands tears the hand off — told once, by that
// very part —, a body of its own that falls away to the ground while the rest goes on with a hand
// less; asked to grab with that hand, it grips nothing; torn off by a slap it stands through, its
// other hand still grips; given back to the animation and taken from it again, the hand stays
// torn; a bullet that tears a hand off, its flesh then a person's, draws the forearm's stump in
// before its chest, where its other hand clutches it; a hand torn off meets the forearm it was
// jointed to. The row's proof first (`MEDIA_TEAR_PROOFS`). The calf, the head and the weightless
// body: ragdollBehaviourActsMediaTearLimbs.test.ts.
// Lengths in metres, a frame one fixed step; its front -z.
import test from 'node:test'
import assert from 'node:assert/strict'
import { BODY_INDEX } from '../../../../sdk-core/src/physics/layout.ts'
import { ragdollBehaviour } from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { finite } from './ragdoll.fixture.ts'
import { centreOf, lowestOf, pointOf, tipOf, until } from './ragdollBehaviour.fixture.ts'
import { frames, n, rankOf } from './ragdollBehaviourBody.fixture.ts'
import { prove } from './ragdollBehaviourProof.fixture.ts'
import { MEDIA_TEAR_PROOFS } from './ragdollBehaviourProofsMediaTear.fixture.ts'
import { staged } from './ragdollBehaviourStand.fixture.ts'
import { AFTER, DOWN, FLESH, SLAP, slappedOff } from './ragdollBehaviourActsMediaTear.fixture.ts'
import type { RagdollPartControl } from './ragdollTypes.ts'

prove(MEDIA_TEAR_PROOFS)

/** How far from its wrist a hand torn off has gone, at least, m. */
const GONE = 0.2

/** The humanoid staged as `breakable` shows it, shown, and run its time and `AFTER` more: the
 *  world, the ragdoll and the parts it told torn. */
async function torn() {
  const row = ragdollBehaviour('breakable')
  const { world, ragdoll } = await staged(row)
  const lost: RagdollPartControl[] = []
  ragdoll.on('torn', (part) => lost.push(part))
  ragdoll.show('breakable')
  world.run(frames(row.within + AFTER))
  return { world, ragdoll, lost }
}

test('breakable: the blow tears its right hand off — told once, by that very part —, a body of its own that falls to the ground, and the rest, flung by the blow, goes on with a hand less: asked to grab with it, it holds nothing', async () => {
  const { world, ragdoll, lost } = await torn()
  const hand = ragdoll.part('hand', 1)
  assert.ok(lost.length === 1 && lost[0] === hand, `told ${lost.length} torn, its right hand first`)
  assert.ok(hand.torn && ragdoll.is('torn'), 'its right hand is torn off')
  const whole = ragdoll.parts.filter((part) => part !== hand)
  assert.ok(
    whole.every((part) => !part.torn),
    'its forearm and all else are its own still',
  )
  const wrist = tipOf(ragdoll, rankOf(ragdoll, 'lowerArm', 1))
  const gone = centreOf(ragdoll, hand.index).distanceTo(wrist)
  assert.ok(gone >= GONE, `its hand ${n(gone)} m from its wrist`)
  const low = lowestOf(ragdoll, hand.index)
  assert.ok(low <= DOWN, `its hand fell to the ground: its lowest ${n(low)} m up`)
  assert.ok(finite(ragdoll), 'every part where a body can be')
  // A hand torn off grips nothing.
  const grab = ragdollBehaviour('grab')
  ragdoll.perform('grab', { hands: 1 })
  assert.ok(!until(world, () => ragdoll.is('gripping'), grab.within), 'no grip with a hand gone')
  assert.ok(finite(ragdoll), 'every part where a body can be')
})

test('its right hand torn off by a slap it stands through, asked to grab with its other hand, it grips', async () => {
  const { world, ragdoll } = await slappedOff()
  ragdoll.perform('grab', { hands: -1 })
  // The grab row's point, a fixed point of the world as its own scene has it (its `anchor`), read
  // on its left hand: the body's `gripping` rises for either hand.
  assert.ok(
    until(world, () => ragdoll.is('gripLeft'), ragdollBehaviour('grab').within),
    'its left hand grips',
  )
  assert.ok(finite(ragdoll), 'every part where a body can be')
})

test('its hand torn off, given back to the animation and taken from it again: the hand stays torn — drawn where it lies, its tear told once', async () => {
  const { world, ragdoll, lost } = await torn()
  const hand = ragdoll.part('hand', 1)
  ragdoll.mode = 'animated'
  world.run(frames(0.5))
  const wrist = tipOf(ragdoll, rankOf(ragdoll, 'lowerArm', 1))
  const gone = centreOf(ragdoll, hand.index).distanceTo(wrist)
  assert.ok(hand.torn, 'animated, its hand is torn still')
  assert.ok(gone >= GONE, `animated, its hand drawn ${n(gone)} m from its wrist: where it lies`)
  ragdoll.mode = 'active'
  world.run(frames(0.5))
  assert.ok(hand.torn, 'taken from the animation again, its hand is torn still')
  assert.ok(lost.length === 1, `its tear told ${lost.length} times`)
})

/** A shot that asks a hand on the wound alone; a person's flesh, MPa, which no arm of its own
 *  tears; the seconds its stump is read at once its hand is torn off — its arms in, its hand
 *  there —; how near its right wrist its left hand's middle lies, at most — a hand's length
 *  (`withHands`) —, and its left hand's tip, m. Held out where its T pose holds it, that wrist
 *  stood 0.89 m from its left shoulder (its shoulders 0.18 m either side of its middle, an arm of
 *  0.28 and 0.25 m), past the 0.68 m its left arm reaches to its hand's tip at the farthest a
 *  reflex poses it (`aim.farthest`, 0.95 of 0.53 m, and a hand of 0.18 m): its forearm's stump is
 *  drawn in to that hand (`ragdollShot.cpp` drawStumpIn). Left on flesh as weak as the one that
 *  tore its hand (`FLESH`), its arms' own clutch would tear them off too. */
const CLUTCH = { snap: 0, spin: 0, guts: 0, knees: 0, look: 0, arms: 'wound' } as const
const PERSON = 2
const CLUTCHED = 1.2
const HAND = 0.18
const AT_WRIST = 0.2

test('a bullet that tears its right hand off, its flesh then a person’s: its right forearm is drawn in, its wrist nearer its middle than its shoulder, and its left hand clutches that stump — its right wrist —, not the hand flying off', async () => {
  const { world, ragdoll } = await staged(ragdollBehaviour('breakable'))
  ragdoll.tuning = { tear: { strength: FLESH } }
  ragdoll.reflexes = { balance: 1 }
  const hand = ragdoll.part('hand', 1)
  ragdoll.shot(centreOf(ragdoll, hand.index), { x: 0, y: 0, z: SLAP }, CLUTCH, hand)
  assert.ok(
    until(world, () => hand.torn, 1),
    'its right hand torn off',
  )
  ragdoll.tuning = { tear: { strength: PERSON } }
  world.run(frames(CLUTCHED))
  const torn = ragdoll.parts.filter((part) => part.torn).map((p) => `${p.role} ${p.side}`)
  assert.deepEqual(torn, ['hand 1'], 'its right hand alone torn off')
  // Its shoulders' joints, its middle between them and its right across them.
  const [left, right] = ([-1, 1] as const).map((side) =>
    pointOf(ragdoll, rankOf(ragdoll, 'upperArm', side), [0, 0, 0]),
  )
  const middle = left.clone().add(right).multiplyScalar(0.5)
  const across = right.clone().sub(left).normalize()
  const wrist = tipOf(ragdoll, rankOf(ragdoll, 'lowerArm', 1))
  const aside = wrist.clone().sub(middle).dot(across)
  const half = right.distanceTo(middle)
  assert.ok(
    aside < half,
    `its right wrist ${n(aside)} m right of its middle, its right shoulder ${n(half)} m`,
  )
  const palm = centreOf(ragdoll, rankOf(ragdoll, 'hand', -1)).distanceTo(wrist)
  assert.ok(palm <= HAND, `its left hand's middle ${n(palm)} m from its right wrist`)
  const tip = tipOf(ragdoll, rankOf(ragdoll, 'hand', -1))
  const [near, off] = [tip.distanceTo(wrist), tip.distanceTo(centreOf(ragdoll, hand.index))]
  assert.ok(
    near <= AT_WRIST,
    `its left hand's tip ${n(near)} m from its right wrist, ${n(off)} m from the hand torn off`,
  )
  assert.ok(finite(ragdoll), 'every part where a body can be')
})

/** How fast a hand torn off is sent back at its forearm, m/s. */
const BACK = 2

test('a hand torn off meets the forearm it was jointed to as any other body does: sent back at it, weightless, it stops on it — never through it', async () => {
  const { world, ragdoll, hand } = await slappedOff()
  const forearm = rankOf(ragdoll, 'lowerArm', 1)
  // From where it lies, straight at its forearm's middle.
  const slot = hand._engine & BODY_INDEX
  const way = centreOf(ragdoll, forearm).sub(centreOf(ragdoll, hand.index)).normalize()
  world.writer.gravityScale(slot, 0)
  world.writer.velocity(slot, way.clone().multiplyScalar(BACK).toArray())
  // How far past its forearm's middle along its way it went, at most.
  let past = -Infinity
  for (let f = 0; f < frames(1); f++) {
    world.run(1)
    past = Math.max(past, centreOf(ragdoll, hand.index).sub(centreOf(ragdoll, forearm)).dot(way))
  }
  assert.ok(past < 0, `its hand ${n(past)} m past its forearm's middle`)
  assert.ok(finite(ragdoll), 'every part where a body can be')
})
