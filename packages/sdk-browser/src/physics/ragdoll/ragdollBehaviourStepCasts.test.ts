// A step's casts over plain ground (`ragdollStep.cpp` landing and onGround, `ragdollEdge.cpp`
// pastEdge, `jolt_scene_cast_visits`): a step's landing is set on the ground by one cast as it
// begins and one at each frame its target follows the capture point; a landing found on ground is
// no edge, and the teeter asks no cast more. The reflexes' cost: a teeter with no edge to answer
// costs nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import { RAGDOLL_STATUS as S } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import { FRONT, made, personJoints } from './ragdollBehaviour.fixture.ts'
import { at, reader } from './ragdollBehaviourBody.fixture.ts'
import { foldPoses, shove } from './ragdollReflexes.fixture.ts'

/** The FNV-1a seed. */
const SEED = 2166136261
/** The shove on the trunk, N·s, that steps the humanoid once (`ragdollBalance.test.ts`), and the
 *  frames run after it: the step and its standing still after. */
const PUSH = 40
const AFTER = 90

/** The humanoid on flat ground, balance on, `teeter` at `teeter`, shoved into a step: the scene's
 *  casts and the digest of its poses over the frames after the shove, and when it stepped. */
async function stepCasts(teeter: number) {
  const world = await ragdollWorld()
  const { ragdoll, id } = made(world, [0, 0, 0], { asset: personJoints })
  ragdoll.reflexes = { teeter, getUp: 0 }
  ragdoll.mode = 'active'
  const run = reader(world, id)
  run.run(30)
  const casts = world.jolt.raw.exports.jolt_scene_cast_visits as () => number
  const before = casts()
  shove(ragdoll, FRONT, PUSH)
  let hash = SEED
  run.run(AFTER, () => void (hash = foldPoses([ragdoll], hash)))
  return {
    casts: casts() - before,
    digest: hash.toString(16),
    stepped: run.rose.get(S.stumbling),
    lost: run.rose.get(S.lost),
  }
}

test('a step over plain ground casts as many times with its teeter on as off, and moves bit for bit the same', async () => {
  const [on, off] = [await stepCasts(1), await stepCasts(0)]
  const told = `teeter on: ${on.casts} casts, stepped ${at(on.stepped)}; off: ${off.casts} casts, stepped ${at(off.stepped)}`
  assert.ok(on.stepped !== undefined && on.lost === undefined, `it stepped and stood: ${told}`)
  assert.equal(on.digest, off.digest, `the same step: ${told}`)
  assert.equal(on.casts, off.casts, `no cast more for a teeter with no edge: ${told}`)
})
