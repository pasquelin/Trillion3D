// A dodge (`ragdollActs.h` law 5) toward a drop: the step its throw asks is drawn back before the
// edge, too short to take (`ragdollEdge.cpp`), and held back there it teeters: thrown toward the
// drop, it leans back from the edge — its capture point comes back within its soles while it
// teeters — and stands on the platform, its centre on its feet's side of the sole nearer the
// drop. Lengths in metres, a frame one fixed step; its front -z, its right +x, the drop there.
import test from 'node:test'
import assert from 'node:assert/strict'
import { RAGDOLL_TUNING } from '../../../../sdk-core/src/physics/ragdoll/ragdollTuning.ts'
import { WAYS, withPerson } from './ragdollBehaviour.fixture.ts'
import { frames, n } from './ragdollBehaviourBody.fixture.ts'
import { ASIDE, nearSole, STILL, THROWN } from './ragdollBehaviourActsDodge.fixture.ts'
import { standingBody } from './ragdollBehaviourShot.fixture.ts'
import { ledge, motionOf, solesHeight, solesOf } from './ragdollBehaviourStand.fixture.ts'
import { massCentre } from './ragdollReflexes.fixture.ts'

/** The platform's top, m: a drop no step goes down (`teeter.drop`, 0.45 of a leg). */
const TOP = 2
/** The platform's edge to its right, m. Its right calf's end stands 0.1 m out, rounded by 0.05 m,
 *  the edge as far again past that rounding: drawn back before it, its sole whole on the platform,
 *  a step its way moves its ankle 0.05 m — less than the tenth of a leg a step at an edge is worth
 *  (`teeter.least`, 0.09 m) —, and none is taken: it teeters there. Thrown at a third of a leg a
 *  second (`THROWN`), its capture point comes some 0.13 m out, past its calf's end and within its
 *  rounding, and the act lasts its longest, 3 s. */
const EDGE = 0.2

test('a dodge toward a drop no step can take leans back from the edge while it lasts, and stands', async () => {
  const { world, ragdoll } = await standingBody({
    at: [0, TOP, 0],
    scene: (built) => void ledge(built, TOP, WAYS.right, EDGE),
    asset: withPerson,
  })
  const time = RAGDOLL_TUNING.dodge.time.maximum
  ragdoll.tuning = { dodge: { speed: THROWN, time } }
  world.run(frames(STILL))
  const from = massCentre(ragdoll)
  const ground = solesHeight(ragdoll)
  // How far its way the sole nearer the drop stands from its centre: its calf's end that way.
  const { stood } = nearSole(ragdoll, solesOf(ragdoll), from)
  const body = motionOf(ragdoll)
  ragdoll.act('dodge', { toward: ASIDE })
  let [teetered, back] = [-1, -1]
  for (let f = 0; f < frames(time); f++) {
    world.run(1)
    body.read()
    if (!ragdoll.is('teetering')) continue
    if (teetered < 0) teetered = f
    if (back < 0 && body.capture(ground).x - from.x < stood) back = f
  }
  const end = massCentre(ragdoll).x - from.x
  const told =
    `teetering from frame ${teetered}, its capture point within that sole from frame ${back}; ` +
    `its centre ${n(end)} m aside at the act's end, that sole ${n(stood)} m`
  assert.ok(teetered >= 0, `its step drawn back before the edge, it teetered: ${told}`)
  assert.ok(back >= 0, `teetering, its capture point came back within its soles: ${told}`)
  assert.ok(end < stood, `it ends the act on its feet's side of that sole: ${told}`)
  assert.ok(ragdoll.is('standing') && !ragdoll.is('fallen'), `it stands: ${told}`)
})
