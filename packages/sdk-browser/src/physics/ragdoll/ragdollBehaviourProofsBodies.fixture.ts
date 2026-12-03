/**
 * The proofs of the rows with another body (`ragdollActs.h` law 15): carried on a platform that
 * sets off, another's hand held, another lying dragged, another seized and thrown, pressed in a
 * crowd — each shown beside the same body in its scene, left alone. Run by
 * `ragdollBehaviourActsBodies.test.ts`. Lengths in metres, measured on the test humanoid.
 */
import { tuned } from './ragdollBehaviourBody.fixture.ts'
import {
  closes,
  goes,
  is,
  legsFolded,
  proof,
  theirs,
  type Proofs,
} from './ragdollBehaviourProof.fixture.ts'

/** The gather a carried awake body's act asks of its legs (`carried.hips`, `carried.knees`), rad. */
export const GATHER = legsFolded(tuned('carried.hips'), tuned('carried.knees'))

/** Each row's proof, by its id. */
export const BODIES_PROOFS: Proofs = {
  // Borne by the platform that sets off under it, awake, it gathers its legs as its act asks, its
  // hips and knees each within some 0.3 rad of the gather on the mean; left alone, it lies on it as
  // it fell — its knees crumpled some 2.2 rad under it, its hips straight.
  carried: proof(GATHER, 0.3),
  // The other's hand taken and held; left alone, it holds nothing.
  holdHands: proof(is('gripping'), 1),
  // The other dragged by its wrists across the ground — 0.3 legs a second backwards once it holds
  // them —; left alone, it lies where it fell.
  carryBody: proof(theirs(goes('pelvis')), 0.3),
  // Thrown, the other has fallen; left alone, it stands.
  grabAndThrow: proof(theirs(is('fallen')), 1),
  // Pressed, its hands held before its chest, nearer it than the arms the body left alone holds out
  // in the same press.
  crowd: proof(closes('hand', 'chest'), 0.2),
}
