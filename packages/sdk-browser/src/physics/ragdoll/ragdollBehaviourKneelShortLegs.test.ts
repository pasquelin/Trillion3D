// Shot to its knees on short legs over long, thick feet (`ragdollReflexes.h` law 11,
// `ragdollShot.cpp` legDown, foldLegs, pushHips, kneel): its trunk near upright on its way down,
// a knee on the ground as it is told on its knees, both down there within the landing's settling,
// its hips over them, and it stays there its time on them — its trunk near upright, its pelvis
// never ahead of its knees —, then it goes limp there and falls on — no brace, no roll back over
// its toes, no tip on over its knees. Realism: a person dropped to the knees goes down upright and
// kneels on them, whatever the length of the feet, the hips over the knees or behind them; told
// on its knees, a knee bears on the ground, and it stops there.
import test from 'node:test'
import assert from 'node:assert/strict'
import { maxOf, minOf } from '../../../../math/src/sequence/lists.ts'
import type { RagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import { RAGDOLL_STATUS as S } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import type { XYZLike } from '../../../../sdk-core/src/world/math/likes.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import { dot, FRONT, made, STEP, tipOf } from './ragdollBehaviour.fixture.ts'
import {
  DEG,
  deg,
  frames,
  n,
  rankOf,
  reader,
  trunkOf,
  tuned,
} from './ragdollBehaviourBody.fixture.ts'
import { DOWN_BY, trunkTilt } from './ragdollBehaviourKneel.fixture.ts'
import {
  after,
  CHEST_FRONT,
  fire,
  FROM_FRONT,
  SHOT_SETTLE,
  shod,
  type StandingBody,
} from './ragdollBehaviourShot.fixture.ts'
import { humanoid } from './ragdollHumanoid.fixture.ts'
import { modelOf, treeOf } from './ragdollModel.fixture.ts'
import { heard, massCentre } from './ragdollReflexes.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/**
 * A body on short legs over long, thick feet, metres and radians: each thigh `length` from hip to
 * knee and each shin from knee to ankle, their capsules' radius, half length between the caps and
 * middle below their joint; its knee bending from 8° past straight to 135° — the humanoid's bends
 * the negative way about its plane axis —, 5° aside and 10° about itself; its ankle turning its
 * toes 15° up and 55° down; each foot a capsule lying ahead of its ankle at the ankle's height,
 * the ankle its radius over its sole.
 *
 * On its way down its knees hold its thighs and its hips its trunk on their way in the world, each
 * on the part under it as it stands; its shins, turned by nothing, go down about its toes as the
 * ground's push takes its hips over where its knees come down. Its feet are laid back along its
 * shins over the fold, from the animation's pose, and each shin goes as far past flat as its foot,
 * as it stands, asks: on its toes, each foot on its 15° stop, a knee bears once its shin is 37°
 * past flat, its ankle 0.34 m up and the knee 0.36 m ahead of its toes; its knee then at its 135°,
 * its thigh stands 8° back of upright — not `shot.kneelSit`'s 17° —, its hips 4 cm behind its
 * knees. Laid on their 55° stop, its shins come down to 12° past flat and its thighs lean back
 * 17°, its hips 9 cm behind its knees, where the ground's push draws them. On its knees its pose
 * is asked of its joints against each other, as wanted where its legs then stand — its shins as
 * far past flat as its feet ask, its thighs no further back than its knees fold —, the body above
 * its shins one piece on them.
 */
const THIGH = { length: 0.31, radius: 0.0957, halfHeight: 0.137, down: 0.148 }
const SHIN = { length: 0.34, radius: 0.1347, halfHeight: 0.136, down: 0.181 }
const KNEE = {
  planeHalfCone: 1.248,
  planeCentre: -1.107,
  normalHalfCone: 0.087,
  twistMin: -0.175,
  twistMax: 0.174,
}
const ANKLE = { planeHalfCone: 0.611, planeCentre: -0.355 }
const LONG_FOOT = { radius: 0.116, halfHeight: 0.127, ahead: 0.114 }
/** Its hips' bone's height, its hip joints 0.05 m under it as the humanoid's. */
const HIPS = 0.05 + THIGH.length + SHIN.length + LONG_FOOT.radius

/** Its bones as the humanoid's stand (`ragdollHumanoid.fixture.ts`: name, parent, place in its
 *  parent's frame, a T pose, every bone unturned, its front -z), its legs `THIGH` and `SHIN`
 *  long, its ankles `LONG_FOOT`'s radius over the model's place. */
const BONES: [string, string | null, [number, number, number]][] = [
  ['hips', null, [0, HIPS, 0]],
  ['spine', 'hips', [0, 0.15, 0]],
  ['chest', 'spine', [0, 0.2, 0]],
  ['head', 'chest', [0, 0.3, 0]],
  ['upperArmL', 'chest', [-0.18, 0.2, 0]],
  ['lowerArmL', 'upperArmL', [-0.28, 0, 0]],
  ['handL', 'lowerArmL', [-0.25, 0, 0]],
  ['upperArmR', 'chest', [0.18, 0.2, 0]],
  ['lowerArmR', 'upperArmR', [0.28, 0, 0]],
  ['handR', 'lowerArmR', [0.25, 0, 0]],
  ['thighL', 'hips', [-0.1, -0.05, 0]],
  ['calfL', 'thighL', [0, -THIGH.length, 0]],
  ['thighR', 'hips', [0.1, -0.05, 0]],
  ['calfR', 'thighR', [0, -THIGH.length, 0]],
  ['footL', 'calfL', [0, -SHIN.length, 0]],
  ['footR', 'calfR', [0, -SHIN.length, 0]],
]

/** A leg capsule of `THIGH`'s or `SHIN`'s, along its bone's way down. */
const capsule = ({ radius, halfHeight, down }: typeof THIGH) => ({
  radius,
  halfHeight,
  center: [0, -down, 0],
})

/** `asset` on short legs over long, thick feet: the humanoid's parts on feet (`shod`), its
 *  thighs and calves `THIGH` and `SHIN`, its knees `KNEE`, its feet `LONG_FOOT` on `ANKLE`. */
function shortLegs(asset: RagdollAsset): RagdollAsset {
  const parts = shod(asset).parts.map((part) => {
    if (part.role === 'thigh') return { ...part, ...capsule(THIGH) }
    if (part.role === 'calf') {
      const joint = { ...part.joint, ...KNEE }
      return { ...part, ...capsule(SHIN), joint }
    }
    if (part.role !== 'foot') return part
    const { radius, halfHeight, ahead } = LONG_FOOT
    const joint = { ...part.joint, ...ANKLE }
    return { ...part, radius, halfHeight, center: [0, 0, -ahead], joint }
  })
  return { parts }
}

/** The longest it is given to come down on its knees from the shot, seconds (`kneeling`'s). */
const KNEEL_WAIT = 3

/** The body of `BONES` and `shortLegs` made in a new test world, every reflex but its get-up at
 *  its default, stood on its balance `SHOT_SETTLE` frames, shot in the chest from in front with
 *  `knees` 1 and run until it kneels, `KNEEL_WAIT` at most: the body, whether it knelt, every
 *  event it told from the shot on (`heard`), and the most its trunk leaned off upright on its way
 *  down, radians (`trunkTilt`). `kneeling` runs the humanoid so, but on the humanoid's own
 *  bones — `shotBody` and `standingBody` place no other model —, tuned for the humanoid's measures
 *  and shot as soon as it stands: this body's bones and its measures would ask both of those
 *  fixtures anew. */
async function shotDown() {
  const world = await ragdollWorld()
  const { root, nodes } = treeOf(BONES)
  const of = modelOf('shortLegs', root, [...nodes.values()], shortLegs(humanoid().asset))
  const { ragdoll, model, id } = made(world, [0, 0, 0], { of })
  ragdoll.reflexes = { getUp: 0 }
  ragdoll.mode = 'active'
  const run = reader(world, id)
  run.run(SHOT_SETTLE)
  const body: StandingBody = { world, ragdoll, model, id, run, animate: undefined }
  fire(body, rankOf(ragdoll, 'chest'), CHEST_FRONT, FROM_FRONT, { knees: 1 })
  const told = heard(ragdoll)
  let tipped = 0
  for (let f = 0; f < frames(KNEEL_WAIT) && !run.rose.has(S.kneeling); f++) {
    after(body, 1)
    tipped = Math.max(tipped, trunkTilt(ragdoll))
  }
  return { body, knelt: run.rose.has(S.kneeling), told, tipped }
}

/** How far over its calf's thickness a knee may stand and be down on the ground, metres: the
 *  test's tolerance, as near as an eye tells a knee down on a floor — `body.touchGap` on legs
 *  of 0.93 m, 0.03 m —; the engine reads this shorter body's knee bearing within 0.025 m
 *  (`bears`: `body.touchGap` in its 0.766 m legs). */
const TOUCH = 0.03
const SIDES = [-1, 1] as const
/** Its front, as it was made and shot from in front with no spin asked. */
const FORWARD = { x: FRONT[0], y: FRONT[1], z: FRONT[2] }

/** How high the knee on `side` stands — its thigh's tip —, metres. */
const kneeAt = (ragdoll: Ragdoll, side: -1 | 1) => tipOf(ragdoll, rankOf(ragdoll, 'thigh', side)).y
/** How far over the ground the knee on `side` stands past its calf's thickness, metres: as the
 *  engine reads a knee bearing (`bears`). */
const kneeOver = (ragdoll: Ragdoll, side: -1 | 1) =>
  kneeAt(ragdoll, side) - ragdoll.asset.parts[rankOf(ragdoll, 'calf', side)].radius
/** The higher of its knees past its calf's thickness, metres (`kneeOver`). */
const higherKnee = (ragdoll: Ragdoll) => maxOf(SIDES.map((side) => kneeOver(ragdoll, side)))

/** How far `point` stands ahead of its knees' middle along its front, metres. */
function pastKnees(ragdoll: Ragdoll, point: XYZLike) {
  const knees = SIDES.map((side) => dot(tipOf(ragdoll, rankOf(ragdoll, 'thigh', side)), FORWARD))
  return dot(point, FORWARD) - (knees[0] + knees[1]) / 2
}

/** Its trunk's lean off upright, radians, + forward. */
const lean = (ragdoll: Ragdoll) => Math.sign(dot(trunkOf(ragdoll), FORWARD)) * trunkTilt(ragdoll)

/** `what` told with its pose now: its knees past their calves' thickness, its pelvis's height and
 *  how far ahead of its knees it and its centre of mass stand, its trunk's lean. */
function seen(ragdoll: Ragdoll, what: string) {
  const pelvis = ragdoll.parts[rankOf(ragdoll, 'pelvis')].position
  const pose = [
    `knees ${SIDES.map((side) => n(kneeOver(ragdoll, side))).join(' and ')} m over their calves`,
    `pelvis ${n(pelvis.y)} m up, ${n(pastKnees(ragdoll, pelvis))} m ahead of its knees`,
    `its centre of mass ${n(pastKnees(ragdoll, massCentre(ragdoll)))} m ahead of them`,
    `its trunk ${deg(lean(ragdoll))} off upright, + forward`,
  ]
  return `${what} (${pose.join(', ')})`
}

/** The landing's settling, seconds (`ragdollBehaviourKneelPush.test.ts`): a knee on the ground as
 *  it is told on its knees, both come down there within it. */
const SETTLING = 0.3

/** The most its trunk leans off upright on its way down and on its knees, radians: the most the
 *  kneel asks of it — its stoop sagged to max(2·`shot.kneelStoop`, `shot.kneelSag`) as its time
 *  there ends, 13.8° at the defaults — and the rock its landing gives it, as much as a kneeling
 *  body rocked by a light push is back within (`ragdollBehaviourKneelHold.test.ts`, 25°). A body
 *  that tips on over its knees passes it within a tenth of a second of their landing; a trunk held
 *  against its thighs, not in the world, is thrown back as its knees go forward. */
const UPRIGHT = 25 * DEG

/** Asserts `ragdoll` down on both its knees — each bearing on the ground, within `TOUCH` —, its
 *  pelvis over them, and staying there: its trunk within `UPRIGHT` of upright, its pelvis never
 *  ahead of its knees along its front — its hips over them or behind them, as its thighs lean
 *  back —; its centre of mass, which may pass their line by a little as it lands and hold, is told
 *  with its pose (`seen`). `when` it is read, for the message. */
function onItsKnees(ragdoll: Ragdoll, when: string) {
  const over = higherKnee(ragdoll)
  assert.ok(over <= TOUCH, seen(ragdoll, `${when}, a knee ${n(over)} m over its calf's thickness`))
  const pelvis = ragdoll.parts[rankOf(ragdoll, 'pelvis')].position
  const knee = maxOf(SIDES.map((side) => kneeAt(ragdoll, side)))
  const under = `${when}, its pelvis ${n(pelvis.y)} m up under a knee ${n(knee)} m up`
  assert.ok(pelvis.y > knee, seen(ragdoll, under))
  const tilt = trunkTilt(ragdoll)
  assert.ok(tilt <= UPRIGHT, seen(ragdoll, `${when}, its trunk ${deg(tilt)} off upright`))
  const ahead = pastKnees(ragdoll, pelvis)
  const past = `${when}, its pelvis ${n(ahead)} m ahead of its knees`
  assert.ok(ahead <= 0, seen(ragdoll, past))
}

test('short legs on long, thick feet, knees 1: down on both knees, then limp there', async () => {
  const { body, knelt, told, tipped } = await shotDown()
  const { ragdoll } = body
  assert.ok(knelt, seen(ragdoll, `it never knelt, told ${told.join(', ')}`))
  // On its way down its trunk stays near upright, its thighs coming over its knees under it.
  const way = `on its way down, its trunk ${deg(tipped)} off upright at the most`
  assert.ok(tipped <= UPRIGHT, seen(ragdoll, way))
  // As it is told on its knees, a knee bears on the ground already; both come down there within
  // the landing's settling.
  const lower = minOf(SIDES.map((side) => kneeOver(ragdoll, side)))
  const bore = `told on its knees, its lower knee ${n(lower)} m over its calf's thickness`
  assert.ok(lower <= TOUCH, seen(ragdoll, bore))
  let settled = 0
  for (; settled < frames(SETTLING) && higherKnee(ragdoll) > TOUCH; settled++) after(body, 1)
  onItsKnees(ragdoll, `on its knees ${n(settled * STEP, 2)} s`)
  assert.ok(told.includes('kneeled'), seen(ragdoll, `on its knees, told ${told.join(', ')}`))
  // Where its knees came down, and the most either rose over that from then on.
  const landed = SIDES.map((side) => kneeAt(ragdoll, side))
  let rose = 0
  const rise = () => {
    for (const [s, side] of SIDES.entries())
      rose = Math.max(rose, kneeAt(ragdoll, side) - landed[s])
  }
  // The rest of its time there (`shot.kneelTime` at knees 1) from its landing: on both knees
  // every frame, staying there.
  after(body, frames(tuned('shot.kneelTime')) - settled, (f) => {
    onItsKnees(ragdoll, `${n((settled + f) * STEP, 2)} s on its knees`)
    rise()
  })
  const left = seen(ragdoll, 'it left its knees before its time there was up')
  assert.ok(body.run.has(S.kneeling), left)
  // Limp there, its kneel over (`shot.kneelLate` on), it falls on from where it knelt.
  after(body, frames(tuned('shot.kneelLate') + DOWN_BY), rise)
  const [kneeled, fallen] = [told.indexOf('kneeled'), told.indexOf('fallen')]
  assert.ok(
    !told.includes('braced') && fallen > kneeled,
    seen(ragdoll, `gone limp on its knees, told ${told.join(', ')}`),
  )
  assert.ok(rose <= TOUCH, seen(ragdoll, `a knee rose ${n(rose)} m over where it landed`))
})
