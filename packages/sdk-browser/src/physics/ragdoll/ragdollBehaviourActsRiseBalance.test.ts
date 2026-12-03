// Up off all fours by its balance (`ragdollRise.cpp`, `ragdollActs.h` law 14; `standUp`,
// `ragdollReflexes.h` law 1): on its hands and knees, both its soles on the ground under them, its
// balance takes it from the pose it is in, and brings it up. Read on the humanoid of row
// `riseUnaided` on a person's feet (`withFeet`), its hands the row's own (`withPerson`) — the body
// that rise bears on, feet added and nothing else —, knocked down onto its face. On level ground,
// from the frame its balance takes it — told standing again after its fall —: on this body its
// hands leave the ground as it is taken, and its steps forward catch it (`stumbling`), never lost;
// standing upright at the end, its trunk up from all fours with a sole on the ground; its pelvis
// back up at a rise's pace; a sole on the ground at every frame till its pelvis is back up; at the
// end, each ankle no higher over the ground than it stood before its fall, but for the ground's
// gap (`body.touchGap`). Down a slope and across one, a sole over the lowest of its parts by more
// than that gap as it is taken — its hands down the slope, a foot lower across it —, its balance
// takes it off all fours, each sole read on the ground under it; what its steps do from there is no
// rule of this one. On feet, as that law speaks of its soles: a leg with no foot has none, and the
// footless test humanoid is never stood up from all fours (`ragdollBehaviourActsRise.test.ts`). Its
// head unguarded (`reflexes.protectHead` 0, set after its showing, which sets its row's): its
// head's guard holds its hands off the ground as its balance takes it, and a push up from hands
// held so is no rule of this one. On level ground its `roll.rise` at its most, a roll's pace, which
// no stance stood up from its pose reads. Lengths in metres, a frame one fixed step.
import test from 'node:test'
import assert from 'node:assert/strict'
import { maxOf, minOf } from '../../../../math/src/sequence/lists.ts'
import type { RagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import { ragdollBehaviour } from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { RAGDOLL_TUNING } from '../../../../sdk-core/src/physics/ragdoll/ragdollTuning.ts'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import { centreOf, G, lowestOf, made, once, tipOf, withPerson } from './ragdollBehaviour.fixture.ts'
import { DEG, frames, n, rankOf, seconds, trunkOf, tuned } from './ragdollBehaviourBody.fixture.ts'
import { slope } from './ragdollBehaviourGround.fixture.ts'
import { withFeet } from './ragdollFeet.fixture.ts'
import { staged } from './ragdollBehaviourStand.fixture.ts'
import { heard } from './ragdollReflexes.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** The most its trunk leans off up and stands upright, radians: a person standing. */
const UPRIGHT = 15 * DEG
/** The least its trunk leans off up on all fours, radians: past halfway to level. */
const LOW = 45 * DEG
/** The share of the height its pelvis stood at before its fall that it stands back up at. */
const HIPS_UP = 0.95
/** Up, which a slope's way is turned about. */
const UP = new Vector3(0, 1, 0)

/** The row's humanoid, its hands and a person's joints (`withPerson`), on a person's feet. */
const footed = (asset: RagdollAsset) => withFeet(withPerson(asset))

/** The ground under `ragdoll`: the lowest of its parts' lowest points. */
const groundOf = (ragdoll: Ragdoll) => minOf(ragdoll.parts.map((_, k) => lowestOf(ragdoll, k)))

/** One frame from its balance's taking it on: its pelvis's height over the ground it stood on, its
 *  trunk's cosine to up, and how far its lower sole's lowest point stands over that ground. */
interface Seen {
  readonly hips: number
  readonly upright: number
  readonly soles: number
}

/** How it stood as its balance took it, over the ground under it then — its lowest part's lowest
 *  point —: its pelvis's height, its trunk's lean off up, radians, and how far its higher sole's
 *  lowest point stood. */
interface Then {
  readonly hips: number
  readonly trunk: number
  readonly soles: number
}

/** The footed humanoid of row `riseUnaided` knocked down onto its face, its head unguarded and its
 *  `roll.rise` at its most, run once for its row's time: the frame it fell at, the frame its
 *  balance took it at — told standing again after its fall; -1: never — and how it stood then,
 *  the height its pelvis stood at first, each frame since — the first, the crouch it rises out of
 *  —, what it told since, each event at the frame it came, counted from that one; whether it
 *  stands at the end, its legs' length, the ground's gap a part on it stands within
 *  (`body.touchGap`), and its ankles' heights over the ground — its calves' far ends — before its
 *  fall and at the end. */
const stoodUp = once(async () => {
  const row = ragdollBehaviour('riseUnaided')
  const { world, ragdoll } = await staged(row, footed)
  const told = heard(ragdoll)
  ragdoll.show('riseUnaided', {}, { kind: 'shove', toward: 'front', speed: 2.9 })
  ragdoll.reflexes = { protectHead: 0 }
  ragdoll.tuning = { roll: { rise: RAGDOLL_TUNING.roll.rise.maximum } }
  const soles = [rankOf(ragdoll, 'foot', -1), rankOf(ragdoll, 'foot', 1)]
  const calves = [rankOf(ragdoll, 'calf', -1), rankOf(ragdoll, 'calf', 1)]
  const { leg } = ragdoll.measures
  const touch = ragdoll.tuning.body.touchGap * leg
  const seen: Seen[] = []
  const events: { readonly name: string; readonly at: number }[] = []
  let [fell, stood, heardTo, floor, stand] = [-1, -1, 0, 0, 0]
  let before: number[] = []
  let then: Then = { hips: NaN, trunk: NaN, soles: NaN }
  const ankles = () => calves.map((k) => tipOf(ragdoll, k).y - floor)
  for (let f = 0; f < frames(row.within); f++) {
    world.run(1)
    if (f === 0) {
      floor = groundOf(ragdoll)
      stand = centreOf(ragdoll, 0).y - floor
      before = ankles()
    }
    const hips = centreOf(ragdoll, 0).y - floor
    const upright = trunkOf(ragdoll).normalize().y
    if (fell < 0 && ragdoll.is('fallen')) fell = f
    if (fell >= 0 && stood < 0 && ragdoll.is('standing')) {
      stood = f
      heardTo = told.length
      const ground = groundOf(ragdoll)
      const pelvis = centreOf(ragdoll, 0).y - ground
      const higher = maxOf(soles.map((k) => lowestOf(ragdoll, k) - ground))
      then = { hips: pelvis, trunk: Math.acos(Math.min(upright, 1)), soles: higher }
    }
    if (stood < 0) continue
    for (const name of told.slice(heardTo)) events.push({ name, at: f - stood })
    heardTo = told.length
    seen.push({ hips, upright, soles: minOf(soles.map((k) => lowestOf(ragdoll, k) - floor)) })
  }
  const standing = fell >= 0 && ragdoll.is('standing')
  const after = ankles()
  return { fell, stood, then, stand, seen, events, standing, leg, touch, before, after }
})

type StoodUp = Awaited<ReturnType<typeof stoodUp>>

/** How `run` came up, for a message: when it fell, when its balance took it, what it told since. */
const toldOf = ({ fell, stood, events }: StoodUp) =>
  `fallen at ${n(seconds(fell))} s, its balance took it at ${n(seconds(stood))} s, told since ` +
  (events.map(({ name, at }) => `${name} ${n(seconds(at))} s on`).join(', ') || 'nothing')

/** Frame `f` counted from its balance's taking it, for a message: never with none. */
const when = (f: number) => (f < 0 ? 'never' : `${n(seconds(f))} s on`)

test('knocked down onto its face, its head unguarded, its balance stands it up off all fours, never lost', async () => {
  const run = await stoodUp()
  const { stood, stand, seen, events } = run
  assert.ok(stood >= 0, `its balance took it off all fours (${toldOf(run)})`)
  const lost = events.some(({ name }) => name === 'lostBalance')
  assert.ok(!lost, `never lost from there (${toldOf(run)})`)
  // Up at the end of its row's time: its pelvis back up, its trunk upright.
  const end = seen[seen.length - 1]
  const trunk = Math.acos(Math.min(end.upright, 1))
  const at =
    `its pelvis ${n(end.hips)} m up, ${n(stand)} before its fall, its trunk ` +
    `${n(trunk / DEG, 1)}° off up`
  const up = end.hips >= HIPS_UP * stand && trunk <= UPRIGHT
  assert.ok(up, `standing upright at the end (${at}; ${toldOf(run)})`)
})

test('knocked down onto its face, its head unguarded, its trunk comes up off all fours, its soles down', async () => {
  const run = await stoodUp()
  const { stood, then, stand, seen, leg, touch } = run
  assert.ok(stood >= 0, `its balance took it off all fours (${toldOf(run)})`)
  // As its balance took it: on all fours, its knees under it, both its soles on the ground.
  const hips = tuned('rise.hips') * leg
  const at =
    `its trunk ${n(then.trunk / DEG, 1)}° off up, its pelvis ${n(then.hips)} m up, its higher ` +
    `sole ${n(then.soles)} m (${toldOf(run)})`
  assert.ok(then.hips >= hips, `on its knees under it then, its pelvis ${n(hips)} m up: ${at}`)
  assert.ok(then.soles <= touch, `both its soles down then, within ${n(touch)} m: ${at}`)
  assert.ok(then.trunk >= LOW, `on its hands then, its trunk low: ${at}`)
  // Its trunk upright from there on the ground: its pelvis no higher than it stood, a sole down.
  const up = seen.findIndex(({ upright }) => upright >= Math.cos(UPRIGHT))
  assert.ok(up >= 0, `its trunk came upright from there: ${at}`)
  const { hips: pelvis, soles } = seen[up]
  const there =
    `upright ${n(seconds(up))} s on, its pelvis ${n(pelvis)} m up, ${n(stand)} standing, its ` +
    `lower sole ${n(soles)} m up`
  assert.ok(pelvis <= stand, `its pelvis no higher than it stood: ${there}; ${at}`)
  assert.ok(soles <= touch, `a sole on the ground, within ${n(touch)} m: ${there}; ${at}`)
})

test('knocked down onto its face, its head unguarded, its pelvis comes back up at a rise’s pace, not a roll’s', async () => {
  const run = await stoodUp()
  const { stood, stand, seen } = run
  assert.ok(stood >= 0, `its balance took it off all fours (${toldOf(run)})`)
  // Its rise's time by its law (`riseTime`): over `rise.pace` at least — never `roll.rise`, at its
  // most here —, no faster than its legs' whole push past its weight — `roll.brake` of that
  // weight, less it — lifts it out of the crouch its balance took it in.
  const depth = Math.max(0, stand - seen[0].hips)
  const push = (tuned('roll.brake') - 1) * G
  const rise = Math.max(tuned('rise.pace'), Math.sqrt((6 * depth) / push))
  // Its pelvis back up no later than its hands' longest hold (`rise.give`, `handsBear`), its rise
  // after it, and a period of its pelvis's hold (`muscle.hold`) bringing it where its stance
  // stands: at a roll's pace its stance alone stands lower then.
  const latest = tuned('rise.give') + rise + 1 / tuned('muscle.hold')
  const up = seen.findIndex(({ hips }) => hips >= HIPS_UP * stand)
  const took = seconds(up)
  const told =
    `its pelvis back up ${when(up)}, ${n(latest)} s at most; its rise ${n(rise)} s out of ` +
    `${n(depth)} m (${toldOf(run)})`
  assert.ok(up >= 0 && took <= latest, `at a rise's pace: ${told}`)
})

test('knocked down onto its face, its head unguarded, it never leaves the ground as its balance stands it up', async () => {
  const run = await stoodUp()
  const { stood, stand, seen, touch } = run
  assert.ok(stood >= 0, `its balance took it off all fours (${toldOf(run)})`)
  // From its balance's taking it till its pelvis is back up, a sole on the ground — within the
  // ground's gap (`body.touchGap`) — at every frame: what lifts it is what its soles and its hands
  // push.
  const up = seen.findIndex(({ hips }) => hips >= HIPS_UP * stand)
  const rising = up < 0 ? seen : seen.slice(0, up + 1)
  const aloft = rising.findIndex(({ soles }) => soles > touch)
  const off = aloft < 0 ? 0 : rising[aloft].soles
  const told = `both its soles off it ${when(aloft)}, the lower ${n(off)} m up, ${n(touch)} at most`
  assert.ok(aloft < 0, `a sole on the ground all the way up (${told}; ${toldOf(run)})`)
})

test('knocked down onto its face, its head unguarded, stood up off all fours, each foot stands flat', async () => {
  const { fell, standing, touch, before, after } = await stoodUp()
  // At the end, each ankle no higher over the ground than it stood before its fall, but for the
  // ground's gap (`body.touchGap`): a foot on its toes stands its ankle over them, its heel up.
  const high = maxOf(after.map((h, i) => h - before[i]))
  const told =
    `${fell >= 0 ? '' : 'never fallen, '}${standing ? 'standing' : 'not standing'} at the end, ` +
    `its ankles ${after.map((h) => n(h)).join(' and ')} m up, ` +
    `${before.map((h) => n(h)).join(' and ')} standing before its fall`
  assert.ok(standing, `knocked down, it stood up again (${told})`)
  assert.ok(high <= touch, `each foot flat: no ankle up more than ${n(touch)} m (${told})`)
})

/** How long the footed humanoid stands on a slope before it is knocked down, s: its stance
 *  settled on it. */
const SETTLE = 0.5

/** The slopes it is knocked down onto its face on, each rising `angle` radians toward its front
 *  turned `turn` about up: toward its back — down the slope, its hands lower than its soles on all
 *  fours —, and toward its left — across it, one sole lower than the other. */
const SLOPES = [
  { way: 'down', angle: 0.1, turn: Math.PI },
  { way: 'across', angle: 0.2, turn: Math.PI / 2 },
] as const

// Made on the slope, active and settled, then knocked down as the row knocks it down, its head
// unguarded: told standing again after its fall, on all fours as it is taken — its trunk low, its
// pelvis `rise.hips` over the lowest of its parts —, a sole over that part then by more than the
// ground's gap (`body.touchGap`): read against that part, not on the ground under it, that sole
// would stand off the ground, and its balance would never take it.
for (const { way, angle, turn } of SLOPES)
  test(`knocked down onto its face ${way} a slope, its head unguarded, its balance takes it off all fours`, async () => {
    const row = ragdollBehaviour('riseUnaided')
    const world = await ragdollWorld()
    const top = slope(world, angle, undefined, new Quaternion().setFromAxisAngle(UP, turn))
    const { ragdoll } = made(world, [0, top, 0], { asset: footed })
    ragdoll.mode = 'active'
    world.run(frames(SETTLE))
    ragdoll.show('riseUnaided', {}, { kind: 'shove', toward: 'front', speed: 2.9 })
    ragdoll.reflexes = { protectHead: 0 }
    const soles = [rankOf(ragdoll, 'foot', -1), rankOf(ragdoll, 'foot', 1)]
    let [fell, stood, trunk, pelvis] = [-1, -1, 0, 0]
    let over: number[] = []
    for (let f = 0; f < frames(row.within) && stood < 0; f++) {
      world.run(1)
      if (fell < 0 && ragdoll.is('fallen')) fell = f
      if (fell < 0 || !ragdoll.is('standing')) continue
      stood = f
      const ground = groundOf(ragdoll)
      trunk = Math.acos(Math.min(trunkOf(ragdoll).normalize().y, 1))
      pelvis = centreOf(ragdoll, 0).y - ground
      over = soles.map((k) => lowestOf(ragdoll, k) - ground)
    }
    const hips = tuned('rise.hips') * ragdoll.measures.leg
    const touch = ragdoll.tuning.body.touchGap * ragdoll.measures.leg
    const then =
      `at ${n(seconds(stood))} s, its trunk ${n(trunk / DEG, 1)}° off up, its pelvis ` +
      `${n(pelvis)} m over its lowest part, ${n(hips)} asked, its soles ` +
      `${over.map((h) => n(h)).join(' and ')} m over it`
    const told = `fallen at ${n(seconds(fell))} s, taken ${stood < 0 ? 'never' : then}`
    assert.ok(fell >= 0 && stood >= 0, `its balance took it off all fours (${told})`)
    assert.ok(trunk >= LOW && pelvis >= hips, `on all fours as it was taken (${told})`)
    assert.ok(maxOf(over) > touch, `a sole more than ${n(touch)} m over its lowest part (${told})`)
  })
