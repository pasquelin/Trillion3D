import { families } from '../../host/families.ts'
import { pawnKind } from '../../../modules/pawn/pawnUse.ts'
import type { ControlSetting } from './controlsSettings.ts'
import type { ControlState, ControlsLoop } from './controlsSlot.ts'

export type { ControlsLoop } from './controlsSlot.ts'

/**
 * The loop of the controls in `state` (`ControlsLoop`): any controller stepped whole, as a world
 * with no pawn steps it; a pawn's — the character's included — by the pawn family's halves
 * (`PawnHands.fit`, `modules/pawn/pawnSteps.ts`), advanced then placed. While the pawn family is
 * on its way no frame waits for it: each draws on with no controller, the camera where it stands, and `rebuild`
 * makes the controller in the first frame once it has come — what it throws the frame's, never a
 * rejection. A frame never asks the family itself: a round that failed is told once, on the world's
 * `diagnostic.error`, and the next is started by a rebuild while the controls wait (`hear`,
 * `controlsSlot.ts`) or by a session's opening (`familyUse.ts`).
 */
export function createControlsLoop(
  state: ControlState,
  rebuild: () => void,
  settings: Record<ControlSetting, unknown>,
) {
  /** Any controller but a pawn's: stepped whole ahead of the frame. */
  const whole = (delta: number) => {
    if (state.enabled) state.current?.update?.(delta)
  }
  /** None while the pawn family is on its way; made once it has come, then stepped. Read, never
   *  asked: a frame starts no round of it. */
  const waiting = (delta: number) => {
    if (!families.pawn.arrived) return
    rebuild()
    if (!state.waiting) loop.update(delta)
  }
  const loop: ControlsLoop = {
    autoUpdate: true,
    get realTime() {
      return stepsRealTime(settings.realTime as boolean | null, state.kind)
    },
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

/** Whether controls of `kind` step by the real seconds (`world.controls.realTime`): as `realTime`
 *  says, or, `null`, a camera's controller does and a pawn's — the character, a vehicle, a possessed
 *  pawn — does not, as Unreal's debug camera alone ticks while its world is paused. */
const stepsRealTime = (realTime: boolean | null, kind: ControlState['kind']) =>
  realTime ?? !(pawnKind(kind) || kind === 'vehicle')
