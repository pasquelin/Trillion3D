/**
 * The proofs of the rows of a body on the ground (`ragdollActs.h` law 14): up again by its own
 * muscles with no clip, and a crawl along the ground, each beside the same body down the same way,
 * asked nothing. Run by `ragdollBehaviourActsFallsGround.test.ts`. Lengths in metres, measured on
 * the test humanoid.
 */
import { goes, is, proof, UNASKED, type Proofs } from './ragdollBehaviourProof.fixture.ts'

/** Each row's proof, by its id. */
export const GROUND_PROOFS: Proofs = {
  // Shoved down onto its face, it is back on its feet within the row's time, where the body shoved
  // down the same, its rise asked at no weight and its get-up off, lies on.
  riseUnaided: proof(is('standing'), 1, UNASKED),
  // Lying at rest, it crawls a few tenths of a metre a second: its pelvis ends half a metre or more
  // from where it lay, where the body left alone lies on where it was.
  crawl: proof(goes('pelvis'), 0.5),
}
