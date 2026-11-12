// A grip whose two ends parted (`ragdollGrab.cpp` holdGrip, `commands.cpp` TELEPORT,
// `redriveHolders`): what the hands hold put elsewhere at once, each grip opens before the step
// and the hand reaches for it again, rather than its joint yanking the two back together — at
// rest or not. Realism: a crate snatched out of a person's hands leaves them; it does not drag
// the person after it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { RAGDOLL_STATUS as S } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import {
  block,
  HUMANOID,
  made,
  personJoints,
  STEP,
  tipOf,
  withHands,
} from './ragdollBehaviour.fixture.ts'
import { AHEAD, armsForward, DOWN, n, rankOf, reader } from './ragdollBehaviourBody.fixture.ts'

/** Frames the arms take to their pose; the longest it is left to come to rest holding the crate,
 *  s. */
const SETTLE = 60
const REST = 3
/** How far down the crate is put at once, m: past twice `grab.near` (0.062 m) from its grips. */
const MOVED = 0.5
/** How far its pelvis may move over the frames after, m: let go of the crate's 49 N, the stance
 *  sways back by a centimetre; yanked after 0.5 m, it would be pulled off its feet. */
const STEADY = 0.05
const AFTER = 5

test('a 5 kg crate gripped by both hands put 0.5 m lower at once: its grips open in that step, its pelvis moves under 5 cm', async () => {
  const world = await ragdollWorld()
  const { ragdoll, model, id } = made(world, [0, 0, 0], {
    asset: (a) => withHands(personJoints(a)),
    measures: { ...HUMANOID, arm: HUMANOID.arm + 0.18 },
  })
  ragdoll.reflexes = { getUp: 0 }
  ragdoll.mode = 'active'
  const animate = armsForward(model, DOWN, AHEAD)
  const meshes: Mesh[] = []
  const run = reader(world, id, meshes)
  run.run(SETTLE, undefined, animate)
  // A crate between the hands' middles, 2 cm narrower than the gap between them, on a stand.
  const [l, r] = ([-1, 1] as const).map((s) => {
    const k = rankOf(ragdoll, 'hand', s)
    return ragdoll.parts[k].position.clone().add(tipOf(ragdoll, k)).multiplyScalar(0.5)
  })
  const middle = l.clone().add(r).multiplyScalar(0.5),
    side = l.distanceTo(r) - 0.09,
    high = middle.y - side / 2
  const stand = block(world, [side, high, side], [middle.x, high / 2, middle.z])
  const crate = block(world, [side, side, side], middle.toArray(), 5)
  meshes.push(crate)
  for (const s of [-1, 1] as const)
    ragdoll.grab(middle.clone().add(new Vector3((s * side) / 2, 0, 0)), { object: crate, hands: s })
  run.run(Math.round(0.6 / STEP), undefined, animate)
  assert.ok(run.has(S.gripping), 'it never gripped the crate')
  world.scene.remove(stand)
  world.touch()
  for (let f = 0; f < Math.round(REST / STEP) && !ragdoll.settled; f++)
    run.run(1, undefined, animate)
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
