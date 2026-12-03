/**
 * The proofs of the rows of hits, bullets and blows a page tunes (`ragdollReflexes.h` laws 6, 11
 * and 14): a bullet's own reaction, a moving body's blow felt, a sole a blow sweeps — each shown
 * beside the same row with that reaction off. Run by `ragdollBehaviourActsHits.test.ts`. Lengths in
 * metres, measured on the test humanoid.
 */
import { is, proof, reaches, travels, type Proofs } from './ragdollBehaviourProof.fixture.ts'

/** Each row's proof, by its id. */
export const HITS_PROOFS: Proofs = {
  // Its wound's give: its shot right forearm hangs from its elbow a second and gathers over two,
  // its hand lower than with no give, where its stagger's yield is gone in a few tenths.
  bullets: proof(reaches('hand', 'down'), 0.1, { plain: { give: 0 } }),
  // The crate's blow felt as a hit, told (`struck`, the row's event): its chest and all hanging from
  // it give, its head swaying farther about its pelvis than with the blow not felt, never told —
  // the crate's push the same.
  bump: proof(travels('head'), 0.03, { plain: { felt: 0 } }),
  // Its sole swept off its plant by the blow on its shin, it falls; the same blow, its sole not
  // swept, it stumbles and stands.
  legSweep: proof(is('fallen'), 1, { plain: { sweep: 0 } }),
}
