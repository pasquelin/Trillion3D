// The slide down a wall (`ragdollActs.h` law 13, `ragdollActsWall.cpp`), its legs, on the test
// humanoid shoved back against a wall nearer behind it than its row's: its soles too near the
// wall for a seat, its hips are never asked lower than its knees' stop lets them come nor pushed
// back up, and its seat stays on the wall. Lengths in metres, a frame one fixed step; its front
// -z, the wall's face across z.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ragdollBehaviour } from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { centreOf } from './ragdollBehaviour.fixture.ts'
import { frames, n, rankOf } from './ragdollBehaviourBody.fixture.ts'
import { needOf, staged, stagingOf, wallFace } from './ragdollBehaviourStand.fixture.ts'

/** Its seat on the wall: its pelvis's surface no farther off it than this, m. */
const SEAT_ON = 0.08
/** A wall nearer behind it than its row's, legs: its soles too near it for a seat — 0.18 m on the
 *  test humanoid, past what its body reaches behind its place as staged (0.159 m, `Scenery.reach`):
 *  staged where it is set. */
const NEAR = -0.2
/** Within this, its wall stands where it is set, m: a nanometre. */
const SAME = 1e-9

test('its soles too near the wall for a seat, its seat stays on the wall', async () => {
  const row = ragdollBehaviour('wallSlide')
  const wall = { ...needOf(row, 'wall'), ahead: NEAR }
  const { world, ragdoll } = await staged({ ...row, needs: [{ kind: 'floor' }, wall] })
  const { face, side } = wallFace(world)
  const s = stagingOf(world)!.scenery
  const put = s.at.z - NEAR * s.body.leg
  assert.ok(Math.abs(face - put) < SAME, `its wall's face at ${n(face)} m, set at ${n(put)} m`)
  const pelvis = rankOf(ragdoll, 'pelvis')
  ragdoll.show('wallSlide', { weight: 1 })
  for (let f = 0; f < frames(row.within); f++) world.run(1)
  const off = (centreOf(ragdoll, pelvis).z - face) * side - ragdoll.asset.parts[pelvis].radius
  assert.ok(off < SEAT_ON, `its seat on the wall: its pelvis ends ${n(off)} m off it`)
})
