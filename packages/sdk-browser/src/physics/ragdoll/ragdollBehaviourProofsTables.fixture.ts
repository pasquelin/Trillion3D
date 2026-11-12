/**
 * Every family's table of proofs (`ragdollBehaviourProof.fixture.ts`), each run by its family's
 * test: what `ragdollBehaviourProofs.test.ts` checks the rows owed against, and the rows whose
 * proof shows them as they say, which the catalogue's runner (`ragdollBehaviourRows.test.ts`)
 * leaves to it. A family's own is added here, one line, as its file is.
 */
import { showsRow, type Proofs } from './ragdollBehaviourProof.fixture.ts'
import { ACT_PROOFS } from './ragdollBehaviourProofsActs.fixture.ts'
import { BALANCE_PROOFS } from './ragdollBehaviourProofsBalance.fixture.ts'
import { BALANCE_GROUND_PROOFS } from './ragdollBehaviourProofsBalanceGround.fixture.ts'
import { HANG_PROOFS } from './ragdollBehaviourProofsHang.fixture.ts'
import { FALLS_PROOFS } from './ragdollBehaviourProofsFalls.fixture.ts'
import { OBJECTS_PROOFS } from './ragdollBehaviourProofsObjects.fixture.ts'
import { WALL_PROOFS } from './ragdollBehaviourProofsFallsWall.fixture.ts'
import { GROUND_PROOFS } from './ragdollBehaviourProofsFallsGround.fixture.ts'
import { BODIES_PROOFS } from './ragdollBehaviourProofsBodies.fixture.ts'
import { HITS_PROOFS } from './ragdollBehaviourProofsHits.fixture.ts'
import { MEDIA_PROOFS } from './ragdollBehaviourProofsMedia.fixture.ts'
import { MEDIA_VEHICLE_PROOFS } from './ragdollBehaviourProofsMediaVehicle.fixture.ts'
import { MEDIA_TEAR_PROOFS } from './ragdollBehaviourProofsMediaTear.fixture.ts'

/** Every family's table. */
export const TABLES: readonly Proofs[] = [
  ACT_PROOFS,
  BALANCE_PROOFS,
  BALANCE_GROUND_PROOFS,
  HANG_PROOFS,
  FALLS_PROOFS,
  OBJECTS_PROOFS,
  WALL_PROOFS,
  GROUND_PROOFS,
  BODIES_PROOFS,
  HITS_PROOFS,
  MEDIA_PROOFS,
  MEDIA_VEHICLE_PROOFS,
  MEDIA_TEAR_PROOFS,
]

/** The ids of the rows a proof shows as they say (`showsRow`): checked there as the runner would. */
export const SHOWN_BY_PROOFS: ReadonlySet<string> = new Set(
  TABLES.flatMap((table) =>
    Object.entries(table)
      .filter(([, proof]) => showsRow(proof))
      .map(([id]) => id),
  ),
)
