import { families } from '../../host/families.ts'
import type { ControlState, ControlsLoop } from './controlsSlot.ts'

export type { ControlsLoop } from './controlsSlot.ts'

/**
 * The loop of the controls in `state` (`ControlsLoop`): any controller stepped whole, as a world
 * with no pawn steps it; a pawn's — the character's included — by the pawn family's halves
 * (`PawnHands.fit`, `pawnSteps.ts`), advanced then placed. `rebuild` makes the controller a family
 * on its way waited for, in the first frame once it has come — what it throws the frame's, never a
 * rejection.
 */
export function createControlsLoop(state: ControlState, rebuild: () => void) {
  /** Any controller but a pawn's: stepped whole ahead of the frame. */
  const whole = (delta: number) => {
    if (state.enabled) state.current?.update?.(delta)
  }
  /** None while the pawn family is on its way; made once it has come, then stepped. */
  const waiting = (delta: number) => {
    if (!families.pawn.get()) return
    rebuild()
    if (!state.waiting) loop.update(delta)
  }
  const loop: ControlsLoop = {
    autoUpdate: true,
    update: whole,
    place: undefined,
    eyes: undefined,
    fit() {
      loop.update = state.waiting ? waiting : whole
      loop.place = loop.eyes = undefined
      state.hands?.fit(loop)
    },
    get waiting() {
      return state.waiting
    },
  }
  return loop
}
