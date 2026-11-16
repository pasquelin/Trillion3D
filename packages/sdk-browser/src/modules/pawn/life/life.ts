import type { ControlState } from '../../../session/world/controls/controlsSlot.ts'
import type { PawnLife } from '../../../session/world/worldModules.ts'
import { leftWorld, pawnKind } from '../pawnUse.ts'

/** What the pawn module turns of a world's controls (`pawnSwitch`). */
export interface PawnSwitch {
  start(): void
  stop(): void
}

/**
 * THE PAWN MODULE'S LIFE IN A WORLD (`PawnLife`): each turn told to the world's controls
 * (`PawnSwitch`), bound to them as they are made (`bind`, `WorldModules.bindPawn`) — after the
 * world's modules, before any word on the module is written, so the start the module heard as they
 * were made had nothing to make.
 */
export function createPawnLife(): PawnLife {
  let controls: PawnSwitch | undefined
  return {
    start: () => controls?.start(),
    stop: () => controls?.stop(),
    bind(next) {
      controls = next
    },
  }
}

/**
 * THE PAWN MODULE'S WORD ON A WORLD'S CONTROLS (`ControlState.pawnsOff`). The stop gives back what
 * the pawn family made in them: a pawn in hand has its input released and its arm's sweep given
 * back (`PawnHands.release`), the character let go while a pawn is in hand is disposed
 * (`PawnHands.end`), that part forgotten, and the controller of the character or the pawn in place
 * disposed — its listeners off the canvas —, the loop holding nothing of it (`fit`); the kind, the
 * pawn in hand — told nothing, still in hand — and every setting kept, the camera where it stood.
 * Meanwhile the controls make no controller of the character nor of a pawn and wait for none
 * (`controlsSlot.ts`, `take`), so nothing of the family is fetched. The start makes the controller
 * of the kind in place again (`rebuild`), as if made then — the family's part made again with it,
 * the family fetched and its controller made once it came where it has not —, and asks its first
 * frame; a pawn whose body left the world while the module was off is let go of first, as its step
 * would have (`lost`): told `onUnpossessed`, the controls back to the kind before, no controller nor
 * sweep made for it. Controls of any other kind are left as they are: a turn neither makes nor
 * disposes them.
 */
export function pawnSwitch(
  state: ControlState,
  rebuild: () => void,
  fit: () => void,
  invalidate: () => void,
  lost: () => void,
): PawnSwitch {
  return {
    stop() {
      if (state.pawnsOff) return
      state.pawnsOff = true
      const { hands, pawn } = state
      state.hands = null
      if (pawn) hands?.release(pawn)
      hands?.end()
      if (!pawnKind(state.kind)) return
      state.current?.dispose()
      state.current = null
      state.waiting = false
      fit()
    },
    start() {
      if (!state.pawnsOff) return
      state.pawnsOff = false
      if (!pawnKind(state.kind)) return
      if (leftWorld(state)) return lost()
      rebuild()
      if (state.enabled) invalidate()
    },
  }
}
