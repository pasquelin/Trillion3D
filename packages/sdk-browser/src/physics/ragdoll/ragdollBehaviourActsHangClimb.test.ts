// Up a ledge and up a ladder by its hands (`ragdollActs.h` law 11), measured as a person's on the
// test humanoid: hanging from a ledge it pulls its chest up to its hands in a pull-up's time, its
// elbows deep in their bend, and stands up on the top, letting go; a body too weak for its weight
// pulls, rises short, gives up and hangs on. Up a ladder it climbs a limb at a time — three on the rungs all but a few frames, its
// hips close to them, at a person's pace — and stops at the top, its balance never lost; asked
// down it comes back to the ground and stands; a rung broken under its foot, it hangs on by its
// hands and its feet find another; let go of, asked about another ladder, or a calf torn off, it
// lets go of the rungs at once; a page's grab let go of before, its rungs hold as the ladder's
// own. Lengths in metres, a frame one fixed step; its front -z, its
// right +x.
import test from 'node:test'
import assert from 'node:assert/strict'
import { maxOf, minOf } from '../../../../math/src/sequence/lists.ts'
import type { RagdollRole } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import { ragdollBehaviour } from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { RAGDOLL_STATUS } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { RAGDOLL_STAGING } from '../../../../sdk-core/src/physics/ragdoll/ragdollStaging.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import type { RagdollHandle } from './ragdoll.ts'
import {
  angleOf,
  centreOf,
  lowestOf,
  minus,
  STEP,
  tipOf,
  under,
} from './ragdollBehaviour.fixture.ts'
import { frames, jointOf, n, rankOf } from './ragdollBehaviourBody.fixture.ts'
import { RUNG, rungsOf } from './ragdollBehaviourHang.fixture.ts'
import { needOf, solesHeight, solesOf, staged } from './ragdollBehaviourStand.fixture.ts'
import { heard } from './ragdollReflexes.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** The row `ledgeHang`'s body hanging from its platform's edge, and the height of that edge: its
 *  row's height over the stand the hanging start stood on (`hangStand`), taken away under it. */
async function onLedge() {
  const row = ragdollBehaviour('ledgeHang')
  const { world, ragdoll } = await staged(row)
  const { height } = needOf(row, 'platform'),
    stand = RAGDOLL_STAGING.start.hangDrop.default
  return { world, ragdoll, top: (stand + height) * ragdoll.measures.height, told: heard(ragdoll) }
}

/** How far each arm's elbow is bent now, radians from straight (left, right). */
function elbows(ragdoll: Ragdoll) {
  return ([-1, 1] as const).map((side) => {
    const at = (role: RagdollRole) => jointOf(ragdoll, rankOf(ragdoll, role, side))
    const [shoulder, elbow, wrist] = [at('upperArm'), at('lowerArm'), at('hand')]
    return angleOf(minus(elbow, shoulder), minus(wrist, elbow))
  })
}
/** The middle of its shoulders' height now. */
function shoulders(ragdoll: Ragdoll) {
  const at = (side: -1 | 1) => jointOf(ragdoll, rankOf(ragdoll, 'upperArm', side)).y
  return (at(-1) + at(1)) / 2
}

test('hanging from a ledge, it pulls its chest up to its hands in a pull-up’s time, its elbows deep in their bend, then stands up on the top, letting go', async () => {
  const { world, ragdoll, top, told } = await onLedge()
  ragdoll.perform('ledgeHang')
  let [up, bent] = [-1, 0]
  for (let f = 0; f < frames(8); f++) {
    world.run(1)
    if (up < 0) bent = Math.max(bent, maxOf(elbows(ragdoll)))
    if (up < 0 && top - shoulders(ragdoll) <= 0.3 * ragdoll.measures.arm) up = f
  }
  // A pull-up takes a person 1 to 2 s; its elbows bent past 70° at the top.
  const pulled = up * STEP
  assert.ok(
    up >= 0 && pulled >= 0.6 && pulled <= 2.5,
    `its chest up to its hands at ${n(pulled)} s`,
  )
  assert.ok(bent >= 1.2, `its elbows bent ${n(bent)} rad at most as it pulled`)
  assert.ok(ragdoll.is('standing') && told.includes('released'), `stood up on the top (${told})`)
  const soles = solesHeight(ragdoll)
  assert.ok(soles >= top - 0.05, `its soles ${n(soles)} m high, the top ${n(top)} m`)
  const hips = ragdoll.parts[0].position.y - top
  assert.ok(hips >= 0.5 * ragdoll.measures.leg, `its pelvis ${n(hips)} m over the top`)
})

/** How far its shoulders must come up to have pulled, m: a few centimetres of a pull-up. */
const PULLED = 0.03

test('a body too weak for its weight pulls, rises short, gives up and hangs on: no mantle', async () => {
  const { world, ragdoll, top } = await onLedge()
  // The row's arms, a person's (`grab.hang` 12: its elbows lift 1.3 of its weight), at 0.6 of its
  // muscle lift 0.8 of it: each elbow bends as far as its torque holds, some 50°, a few
  // centimetres of a pull-up.
  ragdoll.strength = 0.6
  const from = shoulders(ragdoll)
  ragdoll.perform('ledgeHang')
  const heights: number[] = []
  for (let f = 0; f < frames(8); f++) {
    world.run(1)
    heights.push(shoulders(ragdoll))
  }
  const [best, last] = [maxOf(heights), heights[heights.length - 1]]
  assert.ok(best - from >= PULLED, `its shoulders rose ${n(best - from)} m as it pulled`)
  // Short of its chest at its hands, where a mantle goes on to press.
  const short = top - 0.3 * ragdoll.measures.arm
  assert.ok(
    best < short,
    `its shoulders ${n(best)} m at most, its chest at its hands from ${n(short)}`,
  )
  assert.ok(
    best - last >= 0.5 * (best - from),
    `given up, its shoulders came back ${n(best - last)} m`,
  )
  assert.ok(!ragdoll.is('standing') && ragdoll.is('gripping'), 'it hangs on by its hands')
})

/** The world a row is staged in (`staged`). */
type Stage = Awaited<ReturnType<typeof staged>>['world']

/** The row `ladder`'s body at its ladder's foot — `first` done to it, given —, shown climbing it:
 *  the ladder's foot it was asked about, its rungs, their tops' heights and their line along z, and
 *  what it tells. */
async function climbing(first?: (ragdoll: Ragdoll, world: Stage) => void) {
  const { world, ragdoll } = await staged(ragdollBehaviour('ladder'))
  first?.(ragdoll, world)
  const rungs = rungsOf(world)
  const { at } = under(ragdoll)
  const foot = new Vector3(at.x, at.y, rungs[0].position.z)
  const told = heard(ragdoll)
  ragdoll.show('ladder', { at: foot })
  const tops = rungs.map((rung) => rung.position.y + RUNG / 2)
  return { world, ragdoll, foot, rungs, tops, line: rungs[0].position.z, told }
}

/** How far from the ground's or a rung's top a sole's lowest point still stands on it, metres. */
const ON = 0.04
/** How many of its hands and feet hold the ladder now: a hand gripping, a sole on a rung of
 *  `tops` — within `ON` over its top, within a rung and a half of its line — or on the ground. */
function holding(ragdoll: Ragdoll, tops: readonly number[], line: number) {
  const status = (ragdoll as RagdollHandle)._status
  let held = 0
  for (const bit of [RAGDOLL_STATUS.leftGripping, RAGDOLL_STATUS.rightGripping])
    if (status & bit) held++
  for (const k of solesOf(ragdoll)) {
    const low = lowestOf(ragdoll, k),
      near = Math.abs(centreOf(ragdoll, k).z - line) <= 3 * RUNG
    const onRung = near && tops.some((top) => low - top > -ON && low - top < ON)
    if (onRung || low < ON) held++
  }
  return held
}

test('up a ladder it climbs a limb at a time, three on the rungs, its hips close to them, at a person’s pace, and stops at the top', async () => {
  const { world, ragdoll, tops, line, told } = await climbing()
  const from = ragdoll.parts[0].position.y
  const heights: number[] = []
  let [on, few, far] = [0, 0, 0]
  for (let f = 0; f < frames(10); f++) {
    world.run(1)
    const hips = ragdoll.parts[0].position
    heights.push(hips.y - from)
    // On the ladder once it left its balance for it.
    if (!ragdoll.is('hanging')) continue
    on++
    if (holding(ragdoll, tops, line) < 3) few++
    far = Math.max(far, Math.abs(hips.z - line))
  }
  const rose = maxOf(heights)
  assert.ok(rose >= 0.5, `its pelvis rose ${n(rose)} m`)
  assert.ok(on > 0 && few <= 0.1 * on, `under three holds ${few} frames of ${on} on it`)
  assert.ok(far <= 0.5, `its hips ${n(far)} m from the rungs at most`)
  // A person climbs some 0.2 to 0.5 m a second: here from a tenth of its rise to nine tenths.
  const [begin, end] = [0.1, 0.9].map((share) => heights.findIndex((y) => y >= share * rose))
  const speed = (0.8 * rose) / ((end - begin) * STEP)
  assert.ok(speed >= 0.1 && speed <= 0.6, `it climbed at ${n(speed)} m/s`)
  assert.ok(ragdoll.is('gripping') && !told.includes('lostBalance'), `on the ladder (${told})`)
  const hands = ([-1, 1] as const).map((side) => tipOf(ragdoll, rankOf(ragdoll, 'hand', side)).y)
  const [hand, last] = [maxOf(hands), tops[tops.length - 1]]
  assert.ok(Math.abs(hand - last) <= 0.2, `its higher hand ${n(hand)} m, its top rung ${n(last)}`)
  const still = heights.slice(-frames(1))
  assert.ok(maxOf(still) - minOf(still) <= 0.05, 'stopped at the top in its last second')
})

test('asked down from the top, it climbs back to the ground, lets go and stands', async () => {
  const { world, ragdoll, foot, told } = await climbing()
  world.run(frames(8))
  assert.ok(ragdoll.is('gripping') && ragdoll.is('hanging'), 'up the ladder first')
  ragdoll.act('ladder', { at: foot, value: -1 })
  world.run(frames(12))
  assert.ok(ragdoll.is('standing') && !ragdoll.is('gripping'), `back on its feet (${told})`)
  assert.ok(told.includes('released') && !told.includes('lostBalance'), `let go (${told})`)
  const low = solesHeight(ragdoll)
  assert.ok(low <= 0.05, `its soles ${n(low)} m over the ground`)
})

test('a rung broken under its foot, it hangs on by its hands and its feet find another, never falling', async () => {
  const { world, ragdoll, rungs, tops, line, told } = await climbing()
  // On the ladder, a foot on a rung: that rung goes at once.
  const rungUnder = (low: number) => tops.findIndex((top) => low - top > -ON && low - top < ON)
  let broken = -1
  for (let f = 0; f < frames(4) && broken < 0; f++) {
    world.run(1)
    if (!ragdoll.is('hanging')) continue
    broken = maxOf(solesOf(ragdoll).map((k) => rungUnder(lowestOf(ragdoll, k))))
  }
  assert.ok(broken >= 0, 'a foot stood on a rung')
  world.scene.remove(rungs[broken])
  world.touch()
  // The foot that stood there holds again once all four do: no other limb moves before it.
  const left = tops.filter((_, k) => k !== broken)
  let found = -1
  for (let f = 0; f < frames(5); f++) {
    world.run(1)
    if (found < 0 && f >= frames(0.3) && holding(ragdoll, left, line) === 4) found = f
  }
  assert.ok(ragdoll.is('gripping') && !told.includes('fallen'), `it hung on (${told})`)
  assert.ok(found >= 0, 'its foot found a rung again within 5 s')
})

/** The row `ladder`'s body climbing its ladder, three seconds up it. */
async function upTheLadder() {
  const climb = await climbing()
  climb.world.run(frames(3))
  assert.ok(climb.ragdoll.is('gripping') && climb.ragdoll.is('hanging'), 'up the ladder first')
  return climb
}

test('let go of, it lets go of the rungs at once, not once the act has eased out', async () => {
  const { world, ragdoll } = await upTheLadder()
  ragdoll.act('ladder', null)
  // The act eases out over `body.ease`, a quarter of a second.
  world.run(2)
  assert.ok(!ragdoll.is('gripping'), 'it let go of the rungs')
})

test('asked about another ladder as it climbs, it leaves this one: the rungs it found are this one’s', async () => {
  const { world, ragdoll, foot } = await upTheLadder()
  ragdoll.act('ladder', { at: foot.clone().add(new Vector3(3, 0, 0)) })
  world.run(2)
  assert.ok(!ragdoll.is('gripping'), 'it let go of these rungs')
})

/** A page's grab strength, N: far under what a hand bears on the ladder. */
const WEAK = 50

test('a page’s weak grab let go of before it, the ladder’s grips are its own: up the ladder they hold, no page strength left on them', async () => {
  const { world, ragdoll } = await climbing((body, stage) => {
    body.grab(centreOf(body, rankOf(body, 'chest')).add(new Vector3(0, 0, -0.3)), {
      strength: WEAK,
    })
    stage.run(2)
    body.release()
    stage.run(2)
  })
  world.run(frames(4))
  assert.ok(ragdoll.is('gripping') && ragdoll.is('hanging'), 'up the ladder, its rungs held')
})

/** A kick across its right shin, N·s, and the flesh it is asked to stand, MPa: its knee tears
 *  (`ragdollBehaviourActsMediaTear.test.ts`'s, measured there: 45 N·s tears nothing). */
const KICK = 90
const FLESH = 0.05

test('a calf torn off on the ladder, it has no two legs to climb by: it lets go of the rungs, every part where a body can be', async () => {
  const { world, ragdoll } = await upTheLadder()
  const calf = ragdoll.part('calf', 1)
  ragdoll.tuning = { tear: { strength: FLESH } }
  ragdoll.hit(centreOf(ragdoll, calf.index), { x: -KICK, y: 0, z: 0 }, calf)
  for (let f = 0; f < frames(1) && !calf.torn; f++) world.run(1)
  // Torn, no more: its hands hold what they did.
  ragdoll.tuning = { tear: { strength: 0 } }
  assert.ok(calf.torn, 'its calf torn off')
  world.run(frames(0.5))
  assert.ok(!ragdoll.is('gripping'), 'it let go of the rungs')
  const finite = ragdoll.parts.every(({ position: p }) => [p.x, p.y, p.z].every(Number.isFinite))
  assert.ok(finite, 'every part where a body can be')
})
