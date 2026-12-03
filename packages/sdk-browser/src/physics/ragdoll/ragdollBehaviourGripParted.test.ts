// A grip whose two ends parted (`ragdollGrab.cpp` holdGrip, `commands.cpp` TELEPORT,
// `redriveHolders`): what the hands hold put elsewhere at once, each grip opens before the step
// and the hand reaches for it again, rather than its joint yanking the two back together — at
// rest or not. Realism: a crate snatched out of a person's hands leaves them; it does not drag
// the person after it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { RAGDOLL_STATUS as S } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { n } from './ragdollBehaviourBody.fixture.ts'
import { crateBetweenHands } from './ragdollBehaviourObjects.fixture.ts'

/** The longest it is left to come to rest holding the crate, s. */
const REST = 3
/** How far down the crate is put at once, m: past twice `grab.near` (0.062 m) from its grips. */
const MOVED = 0.5
/** How far its pelvis may move over the frames after, m: let go of the crate's 49 N, the stance
 *  sways back by a centimetre; yanked after 0.5 m, it would be pulled off its feet. */
const STEADY = 0.05
const AFTER = 5

test('a 5 kg crate gripped by both hands put 0.5 m lower at once: its grips open in that step, its pelvis moves under 5 cm', async () => {
  // A crate between the hands' middles, 2 cm narrower than the gap between them, on a stand.
  const { world, ragdoll, run, animate, meshes, unstand } = await crateBetweenHands(5, {
    apart: 0.02,
  })
  const crate = meshes[0]
  assert.ok(run.has(S.gripping), 'it never gripped the crate')
  unstand()
  run.until(() => ragdoll.settled, REST, animate)
  const rested = ragdoll.settled ? 'at rest' : 'awake'
  const pelvis = ragdoll.parts[0].position.clone()
  const at = run.poses[0].position.clone().add(new Vector3(0, -MOVED, 0))
  world.writer.teleport(crate.physics!._index, at.toArray(), run.poses[0].quaternion.toArray())
  const moved = run.frame
  let swayed = 0
  run.run(
    AFTER,
    () => {
      swayed = Math.max(swayed, ragdoll.parts[0].position.distanceTo(pelvis))
    },
    animate,
  )
  const opened = run.fell.get(S.gripping)
  assert.ok(
    opened !== undefined && opened - moved <= 1,
    `${rested}, its grips opened ${opened === undefined ? 'never' : `${opened - moved} frames after`}`,
  )
  assert.ok(swayed <= STEADY, `${rested}, its pelvis moved ${n(swayed)} m`)
})
