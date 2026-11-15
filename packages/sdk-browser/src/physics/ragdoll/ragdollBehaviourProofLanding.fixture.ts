/**
 * The measures a row's proof reads of how a body comes down (`Measure`,
 * `ragdollBehaviourProof.fixture.ts`): how far its trunk tilts from upright as it lands and at most
 * over the showing, and how fast its head strikes the ground. Lengths in metres, angles in radians,
 * measured on the test humanoid.
 */
import { maxOf, minOf } from '../../../../math/src/sequence/lists.ts'
import type { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { angleOf, STEP, UP } from './ragdollBehaviour.fixture.ts'
import { rankOf } from './ragdollBehaviourBody.fixture.ts'
import type { Measure, Shown } from './ragdollBehaviourProof.fixture.ts'

/** How near the ground — its top at 0 — a part's capsule centre comes as the body lands on it, m:
 *  some capsule's radius. */
const LANDS = 0.15
/** The frame the body first comes down on the ground: a part's centre within `LANDS` of it; its
 *  last, if never. */
function landing(s: Shown) {
  const at = s.frames.findIndex((f) => minOf(f.map((centre) => centre.y)) < LANDS)
  return at < 0 ? s.frames.length - 1 : at
}
/** How far its trunk — from its pelvis to its chest, rank `chest` — tilts from upright in frame `f`,
 *  rad. */
const tiltIn = (f: readonly Vector3[], chest: number) => angleOf(f[chest].clone().sub(f[0]), UP)
/** How far its trunk tilts from upright as it comes down, rad. */
export const tiltsLanding: Measure = {
  what: 'its trunk tilts as it lands',
  of: (s) => tiltIn(s.frames[landing(s)], rankOf(s.ragdoll, 'chest')),
}
/** The most its trunk tilts from upright over the showing, rad: a body that keeps upright, little. */
export const tilts: Measure = {
  what: 'its trunk tilts at most',
  of(s) {
    const chest = rankOf(s.ragdoll, 'chest')
    return maxOf(s.frames.map((f) => tiltIn(f, chest)))
  },
}
/** The fastest its head moves within `LANDS` of the ground — as it strikes it —, m/s; 0 if it never
 *  comes there. */
export const headStrikes: Measure = {
  what: 'its head strikes the ground',
  of(s) {
    const k = rankOf(s.ragdoll, 'head')
    let most = 0
    for (let f = 1; f < s.frames.length; f++) {
      const [now, before] = [s.frames[f][k], s.frames[f - 1][k]]
      if (now.y < LANDS) most = Math.max(most, now.distanceTo(before) / STEP)
    }
    return most
  },
}
