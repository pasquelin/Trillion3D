import type { WorldControls } from '../../session/world/camera.ts'
import { families } from '../../session/host/families.ts'

/** Whether the controller of `kind` is the pawn family's: the character, a possessed pawn. */
export const pawnKind = (kind: WorldControls) => kind === 'character' || kind === 'pawn'

/** Asks for the pawn family (`pawnCode.ts`), `arrived` once it has come. No frame waits for it
 *  meanwhile (`session/frameFamilies.ts`); a round that failed is told once by the family itself, on
 *  the world's `diagnostic.error`, and neither held nor asked again here: the next is the page's,
 *  setting its controls again. */
export const fetchPawns = (arrived: () => void) =>
  void families.pawn.load().then(arrived, () => {})
