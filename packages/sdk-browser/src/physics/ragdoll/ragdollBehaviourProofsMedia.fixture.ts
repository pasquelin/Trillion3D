/**
 * The proofs of the rows in a medium (`ragdollActs.h` law 16), the world's water staged for them: a
 * swim carried some body lengths by its own strokes where the same body in the same water, its
 * swimming unlearnt, struggles in place, a walk into mud held there by legs too weak to pull out
 * of it where the same walk by legs that pull out wades on through the same mud, a bounce going up
 * and down off the bed where
 * the same trained body asked no bounce lands and stands on it. Run by
 * `ragdollBehaviourActsMedia.test.ts`. Lengths in metres, measured on the test humanoid.
 */
import {
  goes,
  less,
  proof,
  travels,
  UNASKED,
  type Proofs,
} from './ragdollBehaviourProof.fixture.ts'

/** The mud row's legs: too weak to pull a foot out of its mud, and strong enough always to. */
export const HELD = { pull: 0.05 }
export const PULLS_OUT = { pull: 2 }

/** Each row's proof, by its id. */
export const MEDIA_PROOFS: Proofs = {
  // Swum ahead for 15 s, its pelvis some body lengths from where it began, where the same body in
  // the same water for as long, its swimming unlearnt, struggles where the water leaves it.
  swim: proof(goes('pelvis'), 1.5, { plain: { skill: 0 } }),
  // Walked into mud to its shins by legs too weak to pull out of it, held where its feet sank, its
  // pelvis ends some 0.3 m and more short of where legs that pull out wade it on.
  mud: proof(less(goes('pelvis')), 0.3, { shown: HELD, plain: PULLS_OUT }),
  // Bouncing again and again, its pelvis travels a metre and more farther up and down than the same
  // trained body's, asked no bounce, landed and standing on the bed.
  trampoline: proof(travels('pelvis'), 1, UNASKED),
}
