/**
 * The proofs of the rows in a vehicle (`ragdollActs.h` law 17), each in the same car driven into
 * the same wall (`ragdollScenery.ts`): strapped, its chest held where the same
 * body left unstrapped flies on over the dashboard; unstrapped, thrown out of its seat — no longer
 * borne by it, its fall's own reflexes taking it —, it ends fallen where the same body strapped stays
 * seated. Run by `ragdollBehaviourActsMediaVehicle.test.ts`. Lengths in metres, measured on the test
 * humanoid.
 */
import { is, less, proof, reaches, type Proofs } from './ragdollBehaviourProof.fixture.ts'

/** Each row's proof, by its id. */
export const MEDIA_VEHICLE_PROOFS: Proofs = {
  // Strapped, its chest comes no farther forward than its straps' slack and stretch let it; left
  // alone — unstrapped —, it goes on over the dashboard and out of the car.
  seatBelt: proof(less(reaches('chest', 'front')), 0.3),
  // Unstrapped, thrown out of its seat and fallen beyond it; strapped, it stays seated — a seated
  // body is never fallen.
  ejected: proof(is('fallen'), 1, { beside: 'seatBelt', plain: {} }),
}
