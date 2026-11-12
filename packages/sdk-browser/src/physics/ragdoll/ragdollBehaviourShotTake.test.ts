// What a shot is taken on (`ragdollShot.cpp` takeShot, poseSnap, poseShot): a body let go in the
// very commands of the bullet takes it, one the level of detail let go of takes none; a hit on the
// pelvis jerks the trunk; on a body with no neck, a chest wound is looked at; a wound keeps its own
// clock — given back to the animation, with every reflex off, made anew. Realism: a body
// let go as it is shot is pushed by the bullet; a hit on the hips jerks the back; a person shot
// in the chest looks down at it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ragdollWorld } from './ragdoll.fixture.ts'
import {
  angleOf,
  centreOf,
  made,
  minus,
  pointOf,
  shoot,
  statusOf,
  STEP,
  tipOf,
  tune,
} from './ragdollBehaviour.fixture.ts'
import {
  at,
  DEG,
  deg,
  faceOf,
  frames,
  n,
  rankOf,
  reader,
  tuned,
  twitchOf,
} from './ragdollBehaviourBody.fixture.ts'
import {
  after,
  CHEST_FRONT,
  CHEST_RIGHT,
  DEFAULT_REACTIONS,
  even,
  fire,
  FROM_FRONT,
  shotBody,
} from './ragdollBehaviourShot.fixture.ts'
import { massCentre, NO_REFLEXES } from './ragdollReflexes.fixture.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'

/** The pelvis's front, in its bone's frame. */
const PELVIS_FRONT = [0, 0.075, -0.12]
const SNAP_ANGLE = tuned('shot.snapAngle')
const SNAP_TIME = tuned('shot.snapTime')
const REACTION = tuned('body.reaction')

/** Its soles' height, m, for the body let go in the air; frames it stands animated first. */
const ALOFT = 50
const SETTLE = 20
/** The bullet that strikes the body as it is let go, N·s along `z`. */
const LET_GO_BULLET = 30

/**
 * An animated humanoid of even parts held `ALOFT`, let go (`fall()`) and shot in the chest from in
 * front by `LET_GO_BULLET` with a snap of `snap`, the bullet written after the frame's drive — in
 * the same commands —, one step run: its world, its ragdoll and its centre before.
 */
async function letGoShot(snap: number) {
  const world = await ragdollWorld()
  const { ragdoll, id } = made(world, [0, ALOFT, 0], { asset: even })
  ragdoll.reflexes = { getUp: 0 }
  ragdoll.damping = { linear: 0, angular: 0 }
  world.run(SETTLE)
  const chest = rankOf(ragdoll, 'chest')
  const point = pointOf(ragdoll, chest, CHEST_FRONT)
  const before = massCentre(ragdoll)
  ragdoll.fall()
  world.frame()
  shoot(world, id, chest, { point, impulse: [0, 0, LET_GO_BULLET] }, { snap })
  world.step()
  world.receive()
  world.frame(0)
  return { world, ragdoll, before }
}

test("animated, let go and shot in the same commands: a step on its momentum gained the bullet's, ±10 %; its snap jerks its chest", async () => {
  const shot = await letGoShot(1)
  const mass = 5 * shot.ragdoll.parts.length
  const gained = minus(massCentre(shot.ragdoll), shot.before).multiplyScalar(mass / STEP)
  assert.ok(
    Math.abs(gained.z - LET_GO_BULLET) <= 0.1 * LET_GO_BULLET,
    `its momentum along the bullet gained ${n(gained.z, 2)} N·s, ${LET_GO_BULLET} ±10 % asked`,
  )
  const bare = await letGoShot(0)
  const chest = rankOf(shot.ragdoll, 'chest')
  let most = twitchOf(shot.ragdoll, bare.ragdoll, chest).length()
  for (let f = 1; f < Math.round((4 * SNAP_TIME) / STEP); f++) {
    shot.world.run(1)
    bare.world.run(1)
    most = Math.max(most, twitchOf(shot.ragdoll, bare.ragdoll, chest).length())
  }
  assert.ok(
    most >= 0.5 * SNAP_ANGLE,
    `its chest jerked ${n(most)} rad past the bare shot's at most, ${n(0.5 * SNAP_ANGLE)} asked`,
  )
})

/** Frames the far ragdoll is watched after the bullet; how far a part of it may move, metres. */
const WATCHED = 30
const STILL = 1e-4

test('a limp ragdoll the level of detail let go of (asleep) takes no shot: no part moves, no state of it written', async () => {
  const world = await ragdollWorld({ ragdolls: 1 })
  const near = made(world, [0, 0, 0]),
    far = made(world, [0, 0, -10])
  near.ragdoll.mode = 'active'
  far.ragdoll.fall()
  const run = reader(world, far.id)
  run.run(SETTLE)
  assert.ok(far.ragdoll.demoted, 'the far one is not let go of')
  const chest = rankOf(far.ragdoll, 'chest')
  const before = far.ragdoll.parts.map((part) => part.position.clone())
  const point = pointOf(far.ragdoll, chest, CHEST_FRONT)
  shoot(world, far.id, chest, { point, impulse: FROM_FRONT }, DEFAULT_REACTIONS, 'wound')
  let written = 0
  run.run(WATCHED, () => (written += statusOf(world, far.id) === null ? 0 : 1))
  const moved = far.ragdoll.parts.reduce(
    (m, part, k) => Math.max(m, part.position.distanceTo(before[k])),
    0,
  )
  assert.ok(moved <= STILL, `a part moved ${n(moved, 5)} m`)
  assert.equal(written, 0, `its state written ${written} times since the bullet`)
})

/** How far the trunk's first joint must jerk at the twitch's peak, rad, and how near the peak's
 *  time must be to `shot.snapTime`, s. */
const ROOT_SNAP = 0.1
const SNAP_SLACK = 0.05

test('snap, the pelvis struck: its trunk jerks on it, the spine past the bare shot by 0.1 rad at shot.snapTime', async () => {
  const [shot, bare] = [await shotBody(), await shotBody()]
  const [pelvis, spine] = [rankOf(shot.ragdoll, 'pelvis'), rankOf(shot.ragdoll, 'spine')]
  fire(shot, pelvis, PELVIS_FRONT, FROM_FRONT, { snap: 1 })
  fire(bare, pelvis, PELVIS_FRONT, FROM_FRONT, {})
  const jerks: number[] = []
  for (let f = 0; f < Math.round((6 * SNAP_TIME) / STEP); f++) {
    after(shot, 1)
    after(bare, 1)
    jerks.push(twitchOf(shot.ragdoll, bare.ragdoll, spine).length())
  }
  const peak = jerks.indexOf(maxOf(jerks))
  const told = `the spine's jerk peaks at ${n(jerks[peak])} rad at ${at(peak + 1)}`
  assert.ok(jerks[peak] >= ROOT_SNAP, `${told}, ${ROOT_SNAP} asked`)
  assert.ok(
    Math.abs((peak + 1) * STEP - SNAP_TIME) <= SNAP_SLACK,
    `${told}, at ${SNAP_TIME} ±${SNAP_SLACK} s asked`,
  )
})

/** How much nearer the wound its face turns looking than not, rad: the humanoid's head pitches
 *  45° at most, the wound some 65° below its face. */
const TURNED_DOWN = 20 * DEG

test('look, a body with no neck shot in the chest: its head turns down to the wound, 20° nearer it than with look 0 by shot.lookWound', async () => {
  const wound = tuned('shot.lookWound')
  const faces: number[] = []
  for (const look of [1, 0]) {
    const body = await shotBody()
    const { ragdoll } = body
    const [chest, head] = [rankOf(ragdoll, 'chest'), rankOf(ragdoll, 'head')]
    fire(body, chest, CHEST_RIGHT, FROM_FRONT, { look })
    after(body, Math.round((REACTION + wound) / STEP) - 1)
    const to = minus(pointOf(ragdoll, chest, CHEST_RIGHT), centreOf(ragdoll, head))
    faces.push(angleOf(faceOf(ragdoll), to))
  }
  assert.ok(
    faces[0] <= faces[1] - TURNED_DOWN,
    `its face ${deg(faces[0])} off the wound looking, ${deg(faces[1])} not`,
  )
})

/** A point on the right forearm's front, in its bone's frame; how much lower than the other the
 *  wounded forearm's tip hangs at least, m: a forearm held out, let go, drops its 0.25 m. */
const FOREARM_FRONT = [0.12, 0, -0.04]
const HANGS = 0.05

test('a wound keeps its own clock: its right forearm shot (`bullet.give` 1, `weak` 10 s), given back to the animation and taken from it again — its reflexes begun anew —, the forearm hangs still', async () => {
  const body = await shotBody({ forward: true })
  const { world, id, ragdoll } = body
  tune(world, id, { bullet: { give: 1, weak: 10 } })
  const lowers = [rankOf(ragdoll, 'lowerArm', -1), rankOf(ragdoll, 'lowerArm', 1)]
  fire(body, lowers[1], FOREARM_FRONT, FROM_FRONT, { snap: 1 })
  after(body, frames(0.5))
  ragdoll.mode = 'animated'
  after(body, 2)
  ragdoll.mode = 'active'
  after(body, frames(1))
  const [left, right] = lowers.map((k) => tipOf(ragdoll, k).y)
  assert.ok(right <= left - HANGS, `its wounded tip ${n(right)} m up, the other ${n(left)} m`)
})

test('a wound keeps its own clock with every reflex off: its right forearm shot (`bullet.give` 1, `weak` 10 s), the shot’s reactions over, the forearm still hangs — its plain drive does not take it back', async () => {
  const body = await shotBody({ forward: true, reflexes: NO_REFLEXES })
  const { world, id, ragdoll } = body
  tune(world, id, { bullet: { give: 1, weak: 10 } })
  const lowers = [rankOf(ragdoll, 'lowerArm', -1), rankOf(ragdoll, 'lowerArm', 1)]
  fire(body, lowers[1], FOREARM_FRONT, FROM_FRONT, { snap: 1 })
  // Its snap over a reaction and a little on, its wound is all its controller has left.
  after(body, frames(2))
  const [left, right] = lowers.map((k) => tipOf(ragdoll, k).y)
  assert.ok(right <= left - HANGS, `its wounded tip ${n(right)} m up, the other ${n(left)} m`)
})

test('a wound goes on across a remake: its right forearm shot (`bullet.give` 1, `weak` 10 s), its asset set again — its bodies made anew —, the forearm still hangs', async () => {
  const body = await shotBody({ forward: true })
  const { ragdoll } = body
  // The page's own tuning, written again to the bodies made anew.
  ragdoll.tuning = { bullet: { give: 1, weak: 10 } }
  after(body, 1)
  const lowers = [rankOf(ragdoll, 'lowerArm', -1), rankOf(ragdoll, 'lowerArm', 1)]
  fire(body, lowers[1], FOREARM_FRONT, FROM_FRONT, { snap: 1 })
  after(body, frames(0.5))
  ragdoll.setAsset(ragdoll.asset)
  after(body, frames(1))
  const [left, right] = lowers.map((k) => tipOf(ragdoll, k).y)
  assert.ok(right <= left - HANGS, `its wounded tip ${n(right)} m up, the other ${n(left)} m`)
})
