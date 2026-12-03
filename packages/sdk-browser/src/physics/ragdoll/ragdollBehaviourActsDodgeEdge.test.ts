// A dodge (`ragdollActs.h` law 5) toward a drop: the step its throw asks is drawn back before the
// edge, too short to take (`ragdollEdge.cpp`), and held back there it teeters: thrown toward the
// drop, its capture point past the sole nearer it, it leans back from the edge — that point comes
// back within that sole while it teeters — and stands on the platform, its centre on its feet's
// side of that sole at the act's end. Lengths in metres, a frame one fixed step; its front -z, its
// right +x, the drop there.
import test from 'node:test'
import assert from 'node:assert/strict'
import { RAGDOLL_TUNING } from '../../../../sdk-core/src/physics/ragdoll/ragdollTuning.ts'
import { WAYS, withPerson } from './ragdollBehaviour.fixture.ts'
import { frames, n } from './ragdollBehaviourBody.fixture.ts'
import { ASIDE, dodging, nearSole, THROWN } from './ragdollBehaviourActsDodge.fixture.ts'
import { standingBody } from './ragdollBehaviourShot.fixture.ts'
import { ledge, motionOf } from './ragdollBehaviourStand.fixture.ts'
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

/** The humanoid made standing on the platform, `EDGE` from its edge. */
function onPlatform() {
  return standingBody({
    at: [0, TOP, 0],
    scene: (built) => void ledge(built, TOP, WAYS.right, EDGE),
    asset: withPerson,
  })
}

test('a dodge toward a drop no step can take leans back from the edge while it lasts, and stands', async () => {
  const time = RAGDOLL_TUNING.dodge.time.maximum
  const tuning = { dodge: { speed: THROWN, time } }
  const { world, ragdoll, from, ground, steps } = await dodging(tuning, onPlatform)
  // How far its way the sole nearer the drop stands from its centre: its calf's end that way.
  const { stood } = nearSole(ragdoll, steps.soles, from)
  const body = motionOf(ragdoll)
  ragdoll.act('dodge', { toward: ASIDE })
  // The frame it first teetered, the first its capture point stood past that sole, and the first
  // after that one it came back within that sole while it teetered.
  let [teetered, out, back] = [-1, -1, -1]
  for (let f = 0; f < frames(time); f++) {
    world.run(1)
    body.read()
    const aside = body.capture(ground).x - from.x
    if (out < 0 && aside > stood) out = f
    if (!ragdoll.is('teetering')) continue
    if (teetered < 0) teetered = f
    if (back < 0 && out >= 0 && aside < stood) back = f
  }
  const end = massCentre(ragdoll).x - from.x
  const told =
    `teetering from frame ${teetered}, its capture point past that sole from frame ${out}, ` +
    `within it from frame ${back}; its centre ${n(end)} m aside at the act's end, that sole ` +
    `${n(stood)} m`
  assert.ok(out >= 0, `thrown toward the drop, its capture point passed that sole: ${told}`)
  assert.ok(teetered >= 0, `its step drawn back before the edge, it teetered: ${told}`)
  assert.ok(back >= 0, `teetering, its capture point came back within its soles: ${told}`)
  assert.ok(end < stood, `it ends the act on its feet's side of that sole: ${told}`)
  assert.ok(ragdoll.is('standing') && !ragdoll.is('fallen'), `it stands: ${told}`)
})
