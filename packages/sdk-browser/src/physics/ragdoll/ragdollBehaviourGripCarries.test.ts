// What a grip holds fast and what it hangs from (`ragdollGrab.cpp` holdsFast, gripGives,
// meetsElsewhere; `ragdollReflexes.h` law 10; `ragdollActs.h` law 12): a page's grab as made — a
// free body no heavier than the body held fast, a heavier one hung from; its strength whole
// whatever the body's state; a limp body's grips felt by none —; what a hand holds fast meets its
// chest; an act ended lets go of what its hands still reached for; out of reach, an arm of an act
// that bears what it takes keeps its stance's while its way to its place would come onto the
// crate elsewhere — a crate wider than its shoulders, taken at its sides under its top, square
// with it or turned. Realism: a person gripping a heavy crate on a ledge hangs from it; a hurt or
// knocked-out body hanging by grips that hold its weight goes on hanging; a box drawn to the chest
// rests against it, never in it; stopped before its hands close, a person keeps them open and
// stands back up on its soles; one coming down to a wide crate's sides, out of its reach, never
// presses its hands on its top. Lengths in metres, a frame one fixed step; its front -z.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ragdollBehaviour } from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { RAGDOLL_STATUS as S } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { centreOf, lineOf, UP, withPerson } from './ragdollBehaviour.fixture.ts'
import {
  at,
  type BodyPose,
  DEG,
  frames,
  n,
  rankOf,
  reader,
} from './ragdollBehaviourBody.fixture.ts'
import { contactsOf, tellContacts } from './ragdollContacts.fixture.ts'
import { BOX, boxOnTable, GRIP_BAR, GRIP_WAIT, offEnd, underBar } from './ragdollGrip.fixture.ts'
import { crateBetweenHands } from './ragdollBehaviourObjects.fixture.ts'
import { heard } from './ragdollReflexes.fixture.ts'
import { needOf, staged } from './ragdollBehaviourStand.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** Frames its hands reach for the bar; how long it hangs once the ground is gone, s. */
const REACH = 60
const HANG = 2

/** The middle of the top of the box on the table (`boxOnTable`), 0.46 m from the right shoulder,
 *  down and ahead; a box heavier than the body's 68 kg. */
const BOX_TOP = new Vector3(BOX.at[0], BOX.at[1] + BOX.side / 2, BOX.at[2])
const HEAVY = 200

// As made, a page's grab holds fast what is no heavier than the body; a heavier free body holds it
// in place — the hand hangs from it, a point it turns about, no load it carries.
test('its right hand gripping a 200 kg box on a ledge, the ground taken away: it hangs from it, its grip kept', async () => {
  const { world, ragdoll, run, box } = await boxOnTable(HEAVY)
  ragdoll.grab(BOX_TOP, { object: box, hands: 1 })
  run.until(() => run.has(S.gripping), GRIP_WAIT)
  assert.ok(run.has(S.gripping), 'it never gripped the box')
  world.scene.remove(world.ground)
  world.touch()
  run.run(frames(HANG))
  assert.ok(run.rose.has(S.hanging), 'off its feet, it never hung from the box')
  assert.ok(!run.fell.has(S.gripping), `it let go at ${at(run.fell.get(S.gripping))}`)
  assert.ok(run.has(S.hanging), `it hangs no more from ${at(run.fell.get(S.hanging))}`)
})

/** The page's strength of each hand on the bar (`underBar`), N: its 670 N on two hands, 335 N each,
 *  under it — but over the 175 N a body of no health keeps of it (`health.floor` 0.35), and over
 *  the none a knocked-out one keeps. */
const STRENGTH = 500

/** The humanoid hanging from the bar by both hands at `STRENGTH`, the ground gone, `weaken` asked of
 *  it 0.5 s into its hang: its status's rises and falls over the `HANG` s after. */
async function hanging(weaken: (ragdoll: Ragdoll) => void) {
  const { world, ragdoll, run } = await underBar()
  ragdoll.grab(GRIP_BAR, { strength: STRENGTH })
  run.run(REACH)
  assert.ok(run.has(S.gripping), 'it never gripped the bar')
  world.scene.remove(world.ground)
  world.touch()
  run.run(frames(0.5))
  assert.ok(run.has(S.gripping), `its grips of ${STRENGTH} N let it go before it was weakened`)
  weaken(ragdoll)
  run.run(frames(HANG))
  return run
}

// As made (`grip.load` 0) the page's strength is the hand's whole, whatever is left of the body:
// what it holds there it holds hurt too.
test('hanging by two grips of 500 N, its health gone: they hold its 670 N on, as made', async () => {
  const run = await hanging((ragdoll) => ragdoll.act('health', { value: 0 }))
  assert.ok(!run.fell.has(S.gripping), `hurt, it let go at ${at(run.fell.get(S.gripping))}`)
})

// A limp body's grips are felt only by a hand that feels its load (`grip.load`): as made, knocked
// out, it hangs on as it hung.
test('hanging by two grips of 500 N, knocked out at once: limp, it goes on hanging, as made', async () => {
  const run = await hanging((ragdoll) => ragdoll.act('giveWay', { value: 0 }))
  assert.ok(!run.fell.has(S.gripping), `knocked out, it let go at ${at(run.fell.get(S.gripping))}`)
})

/** How far the middle of what it holds may come nearer its chest's surface than half its side,
 *  metres: a face resting on it, pressed in by the contacts' own give. */
const PRESSED = 0.02

// What a hand holds fast meets the body but its gripping end: drawn in, it rests against its chest.
test('a 2 kg box between its hands drawn in at pull 1, its stand gone: it rests against its chest, never in it', async () => {
  const { ragdoll, run, animate, side, unstand } = await crateBetweenHands(2, { pull: 1 })
  assert.ok(run.has(S.gripping), 'it never gripped the box')
  unstand()
  const chest = rankOf(ragdoll, 'chest')
  let nearest = Infinity
  const each = () => (nearest = Math.min(nearest, offEnd(ragdoll, chest, run.poses[0].position)))
  run.run(frames(1.5), each, animate)
  assert.ok(
    nearest >= side / 2 - PRESSED,
    `the box's middle came ${n(nearest)} m off its chest, its side ${n(side)} m`,
  )
})

// An act's grab ends with it: a hand still reaching for what the act was about opens with it, as
// one that had closed on it does. The bow it came down in is given back at its legs' pace
// (`ragdollReflexes.h` paceCrouch): it stands back up on its soles. Let up at once as its act
// ended, it was thrown up off its feet and fell.
test('asked to carry its crate and stopped as its hands reach for it: once the act is over, no hand grips it, and it stands back up, never thrown up off its feet nor losing its balance', async () => {
  const { world, ragdoll, object, id } = await staged(ragdollBehaviour('carryTwoHands'))
  assert.ok(object, 'its scene holds a crate')
  const run = reader(world, id)
  // Where its pelvis stood, and its touch gap over it: as far as a sole stands and still touches.
  const stood = ragdoll.parts[0].position.y
  const over = ragdoll.tuning.body.touchGap * ragdoll.measures.leg
  ragdoll.act('carry', { object })
  run.until(() => run.has(S.reaching), 3)
  assert.ok(run.has(S.reaching) && !run.has(S.gripping), 'its hands never reached for the crate')
  ragdoll.act('carry', null)
  let rose = -Infinity
  const each = () => (rose = Math.max(rose, ragdoll.parts[0].position.y - stood))
  run.run(frames(HANG), each)
  assert.ok(
    !run.has(S.gripping),
    `stopped, it grips the crate from ${at(run.rose.get(S.gripping))}`,
  )
  assert.ok(rose <= over, `stopped, its pelvis rose ${n(rose)} m over where it stood`)
  const under = stood - ragdoll.parts[0].position.y
  assert.ok(under <= over, `stopped, its pelvis ends ${n(under)} m under where it stood`)
  assert.ok(!run.rose.has(S.lost), `stopped, it lost its balance at ${at(run.rose.get(S.lost))}`)
})

/** How far over the top of a crate a hand's lowest point still rests on it, m: the contacts' own
 *  margin. */
const ON = 0.01
/** How far over where it stood its pelvis may come before both hands grip, m: a body its own
 *  hands press on a crate's top is thrown up off its feet. */
const RISE = 0.05

/** Whether the end of part `k` rests on the top of the cube of half side `half` standing at
 *  `pose`, turned about up alone, or presses into it from there: its capsule's lower end over the
 *  top's face, its lowest point `ON` over it at most. */
function onTop(ragdoll: Ragdoll, k: number, pose: BodyPose, half: number) {
  const { halfHeight, radius } = ragdoll.asset.parts[k]
  const [c, axis] = [centreOf(ragdoll, k), lineOf(ragdoll, k)]
  const ends = [1, -1].map((w) => c.clone().addScaledVector(axis, w * halfHeight))
  const low = (ends[0].y < ends[1].y ? ends[0] : ends[1]).sub(pose.position)
  const local = low.applyQuaternion(pose.quaternion.clone().invert())
  return Math.abs(local.x) < half && Math.abs(local.z) < half && local.y - radius <= half + ON
}

/**
 * The carry row shown on the test body (`carryTwoHands`: a crate before it wider than its
 * shoulders, taken at its sides under its top, its places out of reach as it starts), the crate
 * first turned `turn` radians about up where it stands — or, `together`, the body staged so
 * turned, its crate staged square with it —; each step's contacts told as a session tells them,
 * read frame by frame till both hands grip it, the row's time at most: the frame they did (-1:
 * never), what it told till then, the first frame a hand rested on the crate's top while no hand's
 * place stood within its reach (-1: never; `RAGDOLL_STATUS.reaching`), and how far over where it
 * stood its pelvis came till then.
 */
async function carried(turn: number, together = false) {
  const row = ragdollBehaviour('carryTwoHands')
  const { world, ragdoll, object, id } = await staged(row, withPerson, together ? turn : 0)
  assert.ok(object, 'its scene holds a crate')
  const run = reader(world, id, [object])
  run.run(1)
  const turned = new Quaternion().setFromAxisAngle(UP, together ? 0 : turn)
  turned.multiply(run.poses[0].quaternion)
  world.writer.teleport(object.physics!._index, run.poses[0].position.toArray(), turned.toArray())
  run.run(1)
  const half = (needOf(row, 'crate').size * ragdoll.measures.height) / 2
  const hands = ([-1, 1] as const).map((side) => rankOf(ragdoll, 'hand', side))
  const stood = ragdoll.parts[0].position.y
  const told = heard(ragdoll)
  const contacts = contactsOf(world)
  ragdoll.show('carryTwoHands', { object })
  let [both, top, rose] = [-1, -1, 0]
  const each = (f: number) => {
    tellContacts(world, contacts)
    rose = Math.max(rose, ragdoll.parts[0].position.y - stood)
    const resting = hands.some((k) => onTop(ragdoll, k, run.poses[0], half))
    if (top < 0 && !run.has(S.reaching) && resting) top = f
    if (run.has(S.leftGripping) && run.has(S.rightGripping)) both = f
  }
  for (let f = 0; f < frames(row.within) && both < 0; f++) run.run(1, each)
  return { both, top, rose, told: told.slice() }
}

/** `carried`'s run as the carry asks: no hand on the top out of reach, no blow nor stumble told,
 *  its pelvis never up off its feet, both hands closed on the crate. */
function asCarried({ both, top, rose, told }: Awaited<ReturnType<typeof carried>>) {
  const gripped = at(both < 0 ? undefined : both)
  const said = `told ${told.join(',') || 'nothing'} till both gripped (${gripped})`
  assert.ok(top < 0, `out of reach, a hand rests on its top from ${at(top)}: ${said}`)
  assert.ok(!told.includes('struck'), `struck: ${said}`)
  assert.ok(!told.includes('stumbled'), `it stumbled: ${said}`)
  assert.ok(rose <= RISE, `its pelvis rose ${n(rose)} m over where it stood: ${said}`)
  assert.ok(both >= 0, `both hands never gripped it within the row's time: ${said}`)
}

// A carry's arm out of reach keeps its stance's while its way to its place would come onto the
// crate elsewhere (`meetsElsewhere`): its shoulders narrower than the crate, the way to a place on
// its side under its top goes in by the top, where a hand stretched along it comes down. The crate
// turned one degree, both ways still go in by its top; turned three, at least one misses the
// crate and the thick hand strikes its edge all the same; body and crate turned together, the way
// passes the crate by, and the hand's cap, swept along it, meets its edge.
test('asked to carry its crate, wider than its shoulders, while its places stand out of reach: no hand touches its top before it is within reach, it is never struck nor stumbles, and both hands grip it', async () => {
  asCarried(await carried(0))
})

test('asked to carry its crate, wider than its shoulders, turned 1° about up, while its places stand out of reach: no hand touches its top before it is within reach, it is never struck nor stumbles, and both hands grip it', async () => {
  asCarried(await carried(DEG))
})

test('asked to carry its crate, wider than its shoulders, turned 3° about up, while its places stand out of reach: no hand touches its top before it is within reach, it is never struck nor stumbles, and both hands grip it', async () => {
  asCarried(await carried(3 * DEG))
})

test('asked to carry its crate, wider than its shoulders, it and its crate turned 3° about up together, while its places stand out of reach: no hand touches its top before it is within reach, it is never struck nor stumbles, and both hands grip it', async () => {
  asCarried(await carried(3 * DEG, true))
})
