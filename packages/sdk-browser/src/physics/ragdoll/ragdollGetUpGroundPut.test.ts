// What an arm alone, laid along the ground as a hand lies, sent set on its ground
// (`RAGDOLL_GROUNDED`, `ragdollGrounded.cpp`) and its targets written raw, stands on once its
// targets are carried past its `body.teleport` in one pose — a page moving its model in its
// get-up —, at the module's own level (`ragdoll.cpp` pose, placeAll): put there at once, still,
// set on its ground read where it is put — out of a block its forearm is put into, onto its top;
// on a flat floor, raised by none; out of a block lighter than it, by none —, then, its targets
// held, its ground read no more: no cast. On the committed module.
import test from 'node:test'
import assert from 'node:assert/strict'
import { writeRagdollPose } from '../../../../sdk-core/src/physics/ragdoll/ragdollCommands.ts'
import { PART_POSE_WORDS } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { block, lowestOf } from './ragdollBehaviour.fixture.ts'
import { massOf } from './ragdollBehaviourObjects.fixture.ts'
import { groundedArm, HAND, runOn, underMiddle } from './ragdollGetUpGroundArm.fixture.ts'
import {
  assertSetOn,
  bearingDepth,
  capsulesOf,
  castsOf,
  mm,
  SINK,
  surfaceOf,
} from './ragdollGetUpGround.fixture.ts'

/** How far its targets are carried in one pose, m, along z, across the arm: past its
 *  `body.teleport`, a metre for a body of a person's size. */
const CARRIED = 2
/** How far the block where its targets are carried to reaches up into its forearm there, m: 3 cm
 *  over its lowest point — past the slop a body at rest sinks into what it lies on. */
const REACH = 0.03

/** What lies where the arm's targets are carried to: nothing, a static block, or a block a quarter
 *  of the arm's weight. */
type There = 'nothing' | 'block' | 'light block'

/** The arm set on its ground (`groundedArm`), `there` under the middle of where its forearm is
 *  carried to (`underMiddle`) reaching `REACH` into it, its targets carried `CARRIED` across it in
 *  one pose: how far its root stood over its target after the step that took that pose, m, how
 *  deep the part bearing it stood in the block then (`bearingDepth`), and its module's casts over
 *  the ten frames after, its targets held. */
async function carriedOver(there: There) {
  const { world, ragdoll, arm, pose, bodies } = await groundedArm()
  const { size, at } = underMiddle(ragdoll, bodies, HAND, lowestOf(ragdoll, HAND) + REACH)
  const centre = [at[0], at[1], at[2] + CARRIED]
  const light = there === 'light block'
  if (there !== 'nothing') block(world, size, centre, light ? massOf(ragdoll) / 4 : 0)
  runOn(world, 2, bodies)
  const targets = pose.slice()
  for (let o = 2; o < targets.length; o += PART_POSE_WORDS) targets[o] += CARRIED
  writeRagdollPose(world.writer, arm.id, 1, targets)
  const put = runOn(world, 1)
  assert.ok(put, `${there} there: its bodies are written, put where its targets were carried`)
  const bears = bearingDepth(capsulesOf(ragdoll, put), [surfaceOf('block', size, centre)])
  const casts = castsOf(world)
  const before = casts()
  runOn(world, 10, put)
  return { raised: put[1] - targets[1], bears, held: casts() - before }
}

test('its targets carried past its teleport onto a block its forearm is put 3 cm into: put there at once, raised by the forearm’s need and set on the block’s top — then, its targets held, no cast', async () => {
  const { raised, bears, held } = await carriedOver('block')
  assert.ok(
    Math.abs(raised - REACH) < SINK,
    `put on the block, it was raised ${mm(raised)} mm: its forearm put ${mm(REACH)} mm into it`,
  )
  assertSetOn(bears, 'block')
  assert.equal(held, 0, 'put on the block, its targets held: casts over 10 frames')
})

test('its targets carried past its teleport over a flat floor: put there at once, raised by none — then, its targets held, no cast', async () => {
  const { raised, held } = await carriedOver('nothing')
  assert.ok(Math.abs(raised) < SINK, `put over the floor, it was raised ${mm(raised)} mm`)
  assert.equal(held, 0, 'put over the floor, its targets held: casts over 10 frames')
})

test('its targets carried past its teleport onto a block a quarter of its weight its forearm is put into: put there at once, never raised onto it — it gives way', async () => {
  const { raised } = await carriedOver('light block')
  assert.ok(
    Math.abs(raised) < SINK,
    `put on a block a quarter of its weight, it was raised ${mm(raised)} mm onto it`,
  )
})
