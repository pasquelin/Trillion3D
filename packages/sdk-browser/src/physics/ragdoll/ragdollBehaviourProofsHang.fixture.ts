/**
 * The proofs of the rows by its hands (`ragdollActs.h` law 11): a dangle's swing stilled, a mantle
 * up onto a ledge, grips that tire and let go, a ladder climbed — each shown beside the same body
 * in its scene, left alone or shoved as it is. Run by `ragdollBehaviourActsHang.test.ts`. Lengths
 * in metres, measured on the test humanoid.
 */
import {
  ends,
  is,
  less,
  proof,
  reaches,
  travels,
  UNASKED,
  type Proofs,
} from './ragdollBehaviourProof.fixture.ts'

/** Each row's proof, by its id. */
export const HANG_PROOFS: Proofs = {
  // Shoved as it hangs, its pelvis swings a shorter way in the row's 6 s than with no dangle asked.
  dangle: proof(less(travels('pelvis')), 0.3, UNASKED),
  // Up on the ledge, its pelvis some 2 m over where it hangs left alone.
  ledgeHang: proof(ends('pelvis', 'up'), 1),
  // Its grips spent, it fell, where left alone it hangs on.
  gripFatigue: proof(is('fallen'), 1),
  // Climbed some rungs, its pelvis higher than the body that stands at the ladder's foot.
  ladder: proof(reaches('pelvis', 'up'), 0.5),
}
