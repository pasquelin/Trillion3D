/**
 * The proof of the row of a limb torn off (`ragdollTear.cpp`, `RAGDOLL_TUNING.tear`): a crash's blow
 * on its hand past what a person's wrist stands tears the hand off, where the same blow on flesh as
 * made — none tears — leaves it whole. Run by `ragdollBehaviourActsMediaTear.test.ts`.
 */
import { is, proof, type Proofs } from './ragdollBehaviourProof.fixture.ts'

/** Each row's proof, by its id. */
export const MEDIA_TEAR_PROOFS: Proofs = {
  breakable: proof(is('torn'), 1, { plain: { strength: 0 } }),
}
