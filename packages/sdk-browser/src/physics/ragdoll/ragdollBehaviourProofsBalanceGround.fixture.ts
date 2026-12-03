/**
 * The proofs of the rows of what stands under its feet (`ragdollReflexes.h` law 14) a group of the
 * tuning starts or sets, each beside the same body on the same ground under the same shove, the
 * row's own law at its none: on ice its soles slip and it spreads its arms, minding its footing
 * (`felt` 0: its soles hold); a step caught on a low lip is answered by a step lifted over it (`felt`
 * 0: its foot stopped unfelt); on a slope its feet lie on the ground (`slope` 0: each keeps the turn
 * it was planted at); shoved toward a kerb narrower than its foot, it sets no foot on it (`onto` 0:
 * it steps onto what its ankle's cast met). The last two on the humanoid on feet (`shod`), whose
 * soles the laws lay and measure. Run by `ragdollBehaviourActsBalanceGround.test.ts`.
 * Lengths in metres, measured on the test humanoid.
 */
import {
  less,
  proof,
  reaches,
  solesTilt,
  standsOn,
  type Proofs,
} from './ragdollBehaviourProof.fixture.ts'
import { shod } from './ragdollBehaviourShot.fixture.ts'

/** A kerb a fifth of a leg deep — narrower than the footed humanoid's foot, a quarter of a metre
 *  from heel to toes —, as high as `stepUp`'s, its near face a twentieth of a leg past its soles'
 *  front: where a shove's step sets its ankle down. */
const LIP = { kind: 'step', rise: 0.06, run: 0.2, ahead: 0.05 } as const

/** Each row's proof, by its id. */
export const BALANCE_GROUND_PROOFS: Proofs = {
  // Its soles slipped, its arms go out some 45° (`slip.arms`): its right hand some 0.25 m farther
  // right, where on the same ice, its soles holding, they hang.
  iceSlip: proof(reaches('hand', 'right'), 0.1, { plain: { felt: 0 } }),
  // Its left step caught on the lip, its right answers lifted over it, `trip.lift` times a step's
  // lift: its calf some 13 cm up, some 6 cm over any step the unfelt lip leaves it.
  tripLow: proof(reaches('calf', 'up'), 0.03, { plain: { felt: 0 } }),
  // Its feet laid on the 0.26 rad slope, where kept at the turn they were planted at they lie some
  // level, on their heels or their toes.
  slopeAndStep: proof(solesTilt, 0.05, { plain: { slope: 0 }, on: { asset: shod } }),
  // A sole that would stand on the kerb but for its heel or its toes is no step up: it stands on it
  // not a tenth of a second, where the same body stepping onto what its ankle met stands there.
  stepUp: proof(less(standsOn(LIP)), 0.1, {
    plain: { onto: 0 },
    on: { asset: shod, needs: [LIP] },
  }),
}
