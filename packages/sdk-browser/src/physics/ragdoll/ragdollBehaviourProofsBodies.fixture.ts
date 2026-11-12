/**
 * The proofs of the rows with another body (`ragdollActs.h` law 15): carried on a platform that
 * sets off, another's hand held, another lying dragged, another seized and thrown, pressed in a
 * crowd — each shown beside the same body in its scene, left alone. Run by
 * `ragdollBehaviourActsBodies.test.ts`. Lengths in metres, measured on the test humanoid.
 */
import { closes, goes, is, proof, theirs, type Proofs } from './ragdollBehaviourProof.fixture.ts'

/** Each row's proof, by its id. */
export const BODIES_PROOFS: Proofs = {
  // Borne by the platform that sets off under it, awake, it gathers its legs as it is carried — its
  // calves nearer its pelvis —; left alone, it lies on it as it fell, its legs out.
  carried: proof(closes('calf', 'pelvis'), 0.05),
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
