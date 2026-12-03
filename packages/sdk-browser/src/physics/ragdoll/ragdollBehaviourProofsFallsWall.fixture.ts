/**
 * The proofs of the rows of a body by a wall (`ragdollActs.h` law 13): a slide down a wall behind
 * it to sit, and its hands put on a wall ahead to stop itself, each beside the same body shoved the
 * same way into the same wall, the act asked of it at no weight: as if left alone. Run by
 * `ragdollBehaviourActsFallsWall.test.ts`. Lengths in metres, speeds in metres a second, measured
 * on the test humanoid.
 */
import { ends, jolts, less, proof, UNASKED, type Proofs } from './ragdollBehaviourProof.fixture.ts'

/** Each row's proof, by its id. */
export const WALL_PROOFS: Proofs = {
  // Shoved back against the wall behind it, it slides down to sit there, its pelvis some 0.6 m lower
  // than the body asked nothing, which the wall props up on its feet.
  wallSlide: proof(less(ends('pelvis', 'up')), 0.4, UNASKED),
  // Staggering into the wall ahead, its hands take it, its elbows giving: its head is never stopped
  // against the wall at once, where the body asked nothing meets it with its face.
  wallPush: proof(less(jolts('head', 'front')), 0.5, UNASKED),
}
