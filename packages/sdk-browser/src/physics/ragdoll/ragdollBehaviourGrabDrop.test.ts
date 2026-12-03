// What a grab holds, and on what (`ragdoll.cpp` dropRagdollOf, `ragdollTargets.cpp` forgetBody,
// setTarget): a grip on another ragdoll's part opens when that ragdoll leaves the world, and a
// side with no arm takes no grab. Realism: what a hand holds can be taken away — the hand opens;
// an arm that is not there reaches for nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { RagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import {
  RAGDOLL_HAND,
  RAGDOLL_STATUS as S,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { personJoints, target } from './ragdollBehaviour.fixture.ts'
import { at } from './ragdollBehaviourBody.fixture.ts'
import { standingBody } from './ragdollBehaviourShot.fixture.ts'
import { forearmGripped } from './ragdollGrip.fixture.ts'
import { NO_REFLEXES } from './ragdollReflexes.fixture.ts'

/** Frames it steps on after. */
const STEPS_ON = 120

test("gripping another ragdoll's forearm, that ragdoll removed: the grip opens as it is taken out, and it steps on 2 s", async () => {
  // The other animated, its arms out.
  const { a, b, run } = await forearmGripped(false)
  b.ragdoll.dispose()
  const removed = run.frame
  // The step that takes the other out opens the grip; a body asleep then tells it a step later.
  run.run(2)
  assert.ok(!run.has(S.gripping), 'its grip still closed after what it held was taken out')
  run.run(STEPS_ON, (frame) => {
    for (const part of a.ragdoll.parts) {
      const { x, y, z } = part.position
      assert.ok(
        Number.isFinite(x + y + z),
        `${at(frame - removed)} after: a part at ${[x, y, z].join(', ')}`,
      )
    }
  })
})

/** `asset` without its left arm: its left upper arm and forearm left out, every other part hanging
 *  from the same part as before. */
function noLeftArm(asset: RagdollAsset): RagdollAsset {
  const kept = asset.parts.filter(
    (part) => !(part.side < 0 && (part.role === 'upperArm' || part.role === 'lowerArm')),
  )
  return {
    parts: kept.map((part) => ({
      ...part,
      parent: part.parent < 0 ? -1 : kept.indexOf(asset.parts[part.parent]),
    })),
  }
}

/** A point 0.4 m before where its left shoulder would be. */
const LEFT_AHEAD = [-0.18, 1.4, -0.35]
/** Frames it is watched after the grab. */
const WATCHED = 60

test('on a body with no left arm, a left-hand grab is taken by none: no grip, its controller never runs', async () => {
  const { world, id, run } = await standingBody({
    asset: (a) => noLeftArm(personJoints(a)),
    reflexes: NO_REFLEXES,
  })
  const visits = world.jolt.raw.exports.jolt_reflex_visits as () => number
  const before = visits()
  target(world, id, 'grab', RAGDOLL_HAND.left | RAGDOLL_HAND.on, LEFT_AHEAD)
  run.run(WATCHED)
  assert.equal(visits() - before, 0, 'its reflexes ran for a grab no arm takes')
  assert.ok(!run.rose.has(S.gripping), `it gripped at ${at(run.rose.get(S.gripping))}`)
})
