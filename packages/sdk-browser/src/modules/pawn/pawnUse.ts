import type { WorldControls } from '../../session/world/camera.ts'
import { families } from '../../session/host/families.ts'

/** Whether the controller of `kind` is the pawn family's: the character, a possessed pawn. */
export const pawnKind = (kind: WorldControls) => kind === 'character' || kind === 'pawn'

/** The pawn family's round (`pawnCode.ts`), started unless it has come: one promise a round
 *  (`onDemand.ts`, `settled`), through once the family came or was refused — a refusal told once
 *  by the family, on the world's `diagnostic.error` —, never rejected. A round refused is over:
 *  the next ask starts a new one. No frame waits for it (`session/frameFamilies.ts`). */
export const pawnRound = () => (families.pawn.get(), families.pawn.settled())
