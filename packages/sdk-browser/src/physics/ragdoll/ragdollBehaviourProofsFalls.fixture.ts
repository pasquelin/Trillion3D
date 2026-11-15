/**
 * The proofs of the rows of a fall from a height (`ragdollReflexes.h` laws 9, 15 and 16): a landing
 * rolled out of, a trunk righted in the air, the fall's reactions as one, a long fall taken as a
 * trained person takes it and a high one's windmill, each beside the same body from the same
 * let-go, untrained, still or slack. Run by `ragdollBehaviourActsFalls.test.ts`. Lengths in metres,
 * angles in radians, measured on the test humanoid.
 */
import { is, less, proof, travels, UNASKED, type Proofs } from './ragdollBehaviourProof.fixture.ts'
import { headStrikes, tiltsLanding } from './ragdollBehaviourProofLanding.fixture.ts'

/** Each row's proof, by its id. */
export const FALLS_PROOFS: Proofs = {
  // Dropped a height moving on, rolled out of its landing and up again, where the untrained body
  // collapses.
  landRoll: proof(is('standing'), 1, { plain: { skill: 0 } }),
  // Let go on its side from one and a half heights (0.74 s), twisted and righted within 60° of
  // upright as it falls, landed, rolled out of and up, where the same trained body with no air law
  // — no righting, tuck nor twist — lands on its side and lies: the high case's righting is
  // `ragdollBehaviourActsFallsAir.test.ts`'s.
  catRight: proof(is('standing'), 1, { plain: { right: 0, tuck: 0, trunkTwist: 0 } }),
  // Its reactions whole, its hands brace and its limbs writhe: its hand travels a good deal more
  // than in a dead fall's.
  fallReaction: proof(travels('hand'), 0.4, { plain: { reactions: 0 } }),
  // Let go tilted from one and a half heights moving on, righted, landed, rolled out of: its head
  // never strikes the ground, where the untrained body's does.
  smartFall: proof(less(headStrikes), 1, { plain: { skill: 0 } }),
  // Let go from four heights pitching forward at 1.2 rad/s: its arms and legs take that turn, its
  // trunk some 0.3 rad nearer upright as it lands than the same body circling nothing.
  highFall: proof(less(tiltsLanding), 0.2, UNASKED),
}
