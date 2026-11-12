// A part's own pose (`RagdollPartControl.pose`, the row `jointPose`, `ragdollJointPose.cpp`): its
// joint turned over its animation, reached at a limb's speed while the body stands, given back,
// kept over a remake; never past its joint's limits; written to the module only when it changes,
// and never for a ragdoll that asks none. Measured on the test humanoid's right elbow, which bends
// forward from straight (`ragdollPerson.fixture.ts`: 0 to 2.4 rad about its plane axis, up).
import test from 'node:test'
import assert from 'node:assert/strict'
import { minOf } from '../../../../math/src/sequence/lists.ts'
import { OP } from '../../../../sdk-core/src/physics/layout.ts'
import { ragdollBehaviour } from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { ragdollPage } from './ragdoll.fixture.ts'
import { STEP, type World } from './ragdollBehaviour.fixture.ts'
import { elbowTurn, forward, frames, n } from './ragdollBehaviourBody.fixture.ts'
import { staged } from './ragdollBehaviourStand.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'
import { madeIn, ofOp, taken } from './ragdollWords.fixture.ts'

/** The row's elbow pose: its default, 1 rad. */
const ASKED = 1
/** How near the asked bend the elbow comes, radians: some 6°. */
const NEAR = 0.1

/** The right elbow's bend now, radians, forward positive (`forward`). */
const elbowOf = (ragdoll: Ragdoll) => forward(elbowTurn(ragdoll))

/** Runs `world` `seconds`, reading the elbow each frame: each bend, where it ends, and the fastest
 *  it turned over three frames, rad/s. */
function watchElbow(world: World, ragdoll: Ragdoll, seconds: number) {
  const bends: number[] = []
  for (let f = 0; f < seconds / STEP; f++) {
    world.run(1)
    bends.push(elbowOf(ragdoll))
  }
  let fastest = 0
  for (let f = 3; f < bends.length; f++)
    fastest = Math.max(fastest, Math.abs(bends[f] - bends[f - 3]) / (3 * STEP))
  return { bends, ends: bends[bends.length - 1], fastest }
}

test('a part posed turns its joint as far as asked at a limb’s speed, the body on its feet; kept over a remake; let go of, it is the animation’s again', async () => {
  const { world, ragdoll } = await staged(ragdollBehaviour('jointPose'))
  const straight = elbowOf(ragdoll)
  ragdoll.show('jointPose')
  const posed = watchElbow(world, ragdoll, 2)
  const speed = ragdoll.tuning.pose.speed
  assert.ok(Math.abs(straight) < NEAR, `straight first: ${n(straight)} rad`)
  assert.ok(Math.abs(posed.ends - ASKED) < NEAR, `bent ${n(posed.ends)} rad, ${ASKED} asked`)
  // Its target turns at `pose.speed`: the forearm follows it, never thrown past it.
  assert.ok(
    posed.fastest < 2 * speed,
    `it turned ${n(posed.fastest)} rad/s at most, ${speed} asked`,
  )
  assert.ok(posed.bends[frames(0.1)] < 0.1 * speed + NEAR, 'it took its time')
  assert.ok(ragdoll.is('standing'), 'it kept its balance')
  ragdoll.setAsset(ragdoll.asset)
  const remade = watchElbow(world, ragdoll, 1.5)
  assert.ok(Math.abs(remade.ends - ASKED) < NEAR, `made again, bent ${n(remade.ends)} rad`)
  ragdoll.part('lowerArm', 1).pose = null
  const given = watchElbow(world, ragdoll, 1.5)
  assert.ok(Math.abs(given.ends - straight) < NEAR, `given back: ${n(given.ends)} rad`)
  assert.ok(ragdoll.is('standing'), 'still on its feet')
})

test('a pose past its joint’s limit stops at the limit: an elbow asked to bend backward stays straight', async () => {
  const { world, ragdoll } = await staged(ragdollBehaviour('jointPose'))
  ragdoll.show('jointPose', { plane: -ASKED })
  const back = minOf(watchElbow(world, ragdoll, 2).bends)
  // A person's elbow passes straight by 3° at most (`anatomy.rs`): Jolt's limit as stiff.
  assert.ok(back > -0.06, `it bent ${n(back)} rad backward`)
  assert.ok(ragdoll.is('standing'))
})

test('a pose is written once, again when it changes, anew when the ragdoll is made again; one asked none writes none; a pose it cannot take is refused, nothing kept (no module)', () => {
  const page = ragdollPage()
  const { ragdoll } = page.place()
  madeIn(page)
  /** The poses the next frame writes: each one's part and three turns. */
  const written = () => {
    page.frame(0)
    return ofOp(taken(page.writer), OP.ragdollJointPose).map(({ words, floats }) => [
      words[2],
      ...floats.subarray(3, 6),
    ])
  }
  const elbow = ragdoll.part('lowerArm', 1)
  written()
  elbow.pose = null
  elbow.pose = {}
  assert.deepEqual(written(), [], 'none asked of one that holds none')
  assert.equal(elbow.pose, null)
  elbow.pose = { plane: 0.5 }
  assert.deepEqual(written(), [[elbow.index, 0.5, 0, 0]])
  elbow.pose = { plane: 0.5, twist: 0 }
  assert.deepEqual(written(), [], 'asked again as it stands')
  elbow.pose = { plane: 0.5, twist: 0.25 }
  assert.deepEqual(written(), [[elbow.index, 0.5, 0, 0.25]], 'changed')
  ragdoll.setAsset(ragdoll.asset)
  page.frame()
  assert.deepEqual(written(), [[elbow.index, 0.5, 0, 0.25]], 'made again')
  const refused: (() => void)[] = [
    () => (ragdoll.part(0).pose = { plane: 0.5 }),
    () => (elbow.pose = { plane: 4 }),
    () => (elbow.pose = { normal: Number.NaN }),
    () => (elbow.pose = { bend: 1 } as never),
    () => ragdoll.perform('jointPose', { role: 'pelvis' }),
  ]
  for (const ask of refused) assert.throws(ask, RangeError, String(ask))
  assert.equal(elbow.pose?.twist, 0.25, 'nothing kept of a refusal')
  assert.deepEqual(written(), [], 'nor written')
  elbow.pose = null
  assert.deepEqual(written(), [[elbow.index, 0, 0, 0]], 'let go of')
})
