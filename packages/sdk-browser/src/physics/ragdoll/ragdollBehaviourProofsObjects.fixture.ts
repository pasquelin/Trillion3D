/**
 * The proofs of the rows with an object in its hands (`ragdollActs.h` law 12): a crate taken up and
 * carried, a crate walked along, what it carries thrown, a crate thrown at it caught, a weapon
 * swung — each shown beside the same body in its scene, left alone, or, for the crate thrown at it,
 * asked its catch at no weight. Run by
 * `ragdollBehaviourActsObjects.test.ts`. Lengths in metres, measured on the test humanoid.
 */
import { ends, fastest, is, proof, UNASKED, type Proofs } from './ragdollBehaviourProof.fixture.ts'

/** Each row's proof, by its id. */
export const OBJECTS_PROOFS: Proofs = {
  // Its crate lifted off the ground and held before its chest, half its height up: its right hand
  // on the crate's side ends higher than it hangs left alone — taken hold of and not lifted, it
  // would end down at the crate's top, a knee high.
  carryTwoHands: proof(ends('hand', 'up'), 0.1),
  // Its crate walked away before it, its pelvis farther ahead than the body left alone stands: at
  // 0.3 legs a second over the row's 6 s, less what taking hold of it took.
  pushPull: proof(ends('pelvis', 'front'), 0.3),
  // Thrown by its joints at a point 5 m off, its hand moves at a few metres a second at least —
  // what it throws leaves at what its hand gave it —; left alone, carrying it, its hand keeps
  // still.
  throwObject: proof(fastest('hand'), 3),
  // The crate thrown at it caught and held, where the same crate thrown at the same body, its catch
  // at no weight, is not.
  catchObject: proof(is('gripping'), 1, UNASKED),
  // Swung by its joints, its right hand moves at a few metres a second at least through its blow;
  // left alone, its hand keeps still.
  swing: proof(fastest('hand'), 3),
}
