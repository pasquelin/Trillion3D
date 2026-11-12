/**
 * The proofs of the rows on its feet (`ragdollActs.h` law 10, `ragdollReflexes.h` law 7): one leg,
 * a hop, the three gaits and a beam, each shown beside the same body left alone in its scene; held
 * back at a drop's edge it was tipped toward, beside the same body tipped the same, its teeter at
 * no weight. Run by `ragdollBehaviourActsBalance.test.ts`. Lengths in metres, measured on the test
 * humanoid.
 */
import {
  apart,
  ends,
  less,
  proof,
  reaches,
  UNASKED,
  type Proofs,
} from './ragdollBehaviourProof.fixture.ts'

/** Each row's proof, by its id. */
export const BALANCE_PROOFS: Proofs = {
  // On its left leg (the row's side), its right foot held up: its calf a dozen centimetres up.
  oneLeg: proof(reaches('calf', 'up', 1), 0.08),
  // Its pelvis rises with the hop: some 7 cm on the humanoid.
  hop: proof(reaches('pelvis', 'up'), 0.03),
  // Walked ahead in its row's 6 s, where the body left alone stands: worn out or limping, still at
  // a person's 0.2 m/s and more.
  staggerWalk: proof(ends('pelvis', 'front'), 0.5),
  exhaustedWalk: proof(ends('pelvis', 'front'), 1.2),
  limpWalk: proof(ends('pelvis', 'front'), 1.2),
  // Its feet in line on the beam, where the body left alone stands with them 0.2 m apart.
  beam: proof(less(apart('calf')), 0.1),
  // Tipped toward the drop at its toes, held back at the edge, its weight leant away from it; its
  // teeter at no weight, it steps on toward the drop, its pelvis after its foot, or over the edge.
  teeter: proof(less(reaches('pelvis', 'front')), 0.03, UNASKED),
}
