import type { WorldControls } from '../../session/world/camera.ts'
import { families } from '../../session/host/families.ts'

/** Whether the controller of `kind` is the pawn family's: the character, a possessed pawn. */
export const pawnKind = (kind: WorldControls) => kind === 'character' || kind === 'pawn'

/** Asks for the pawn family (`pawnCode.ts`), `through` once its round is — come or failed, its
 *  refusal told on the world's `diagnostic.error`: the frames of a world whose controls wait for it
 *  wait for it too, as for any family they draw with (`session/frameFamilies.ts`), and ask it again
 *  after a round that failed. */
export const fetchPawns = (through: () => void) => void families.pawn.load().then(through, through)
