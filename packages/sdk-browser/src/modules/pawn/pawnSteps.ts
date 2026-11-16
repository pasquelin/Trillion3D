import type { Controller } from '../../session/world/controls/controlsSettings.ts'
import type { ControlState, ControlsLoop } from '../../session/world/controls/controlsSlot.ts'

/** Whether the body of the pawn in hand left the world it was seen in (`ControlState.seen`): taken
 *  out of the scene, as Unreal's pawn destroyed. */
function leftWorld(state: ControlState) {
  const body = state.pawn?.body
  if (!body) return false
  if (body._link) state.seen = true
  return !body._link && state.seen
}

/**
 * The pawn family's halves of the world's loop (`session/world/controls/controlsLoop.ts`), put in
 * place by `fit` for a controller that has them: a pawn's — the character's included — advanced
 * ahead of the frame, the character let go resting, and placed once the frame's animation and
 * physics drew what its arm hangs from. Only the controller that advanced in that frame is placed:
 * one taken in hand during the frame (a `possess` from a pawn's `drive`, from `onLand`, from a
 * mixer's event) leaves the camera where it stood until its first advance, at the next frame, has
 * set it up — as Unreal's possessed pawn ticks before its camera is used. Its eyes, by the same
 * rule, are read only once it has advanced: until then the streaming keeps the eyes of the pawn
 * before, or the camera where there was none — never a body not yet set up, standing at the origin.
 * A pawn whose body left the world is let go of (`lost`) before it steps.
 */
export function pawnSteps(
  state: ControlState,
  hold: { readonly parked: Controller | null },
  lost: () => void,
) {
  /** The controller that advanced in this frame and has not placed its camera yet. */
  let stepped: Controller | null = null
  /** The controller in place once it has advanced, whose eyes are read; the last eyes read, kept
   *  (`held`) for one taken in hand that has not advanced yet. */
  let ready: Controller | null = null,
    held = false
  const last = new Float64Array(3)
  const advance = (delta: number) => {
    if (leftWorld(state)) return lost()
    if (!state.enabled) return
    hold.parked?.rest?.(delta)
    stepped = ready = state.current
    stepped?.advance?.(delta)
  }
  const eyes = (out: Float64Array) => {
    if (ready?.eyes) held = ready.eyes(last)
    if (held) out.set(last)
    return held
  }
  const place = () => {
    const advanced = stepped
    stepped = null
    if (advanced && state.enabled) advanced.place?.()
  }
  /** The controller in place changed — or none is, the controls disposed —: the halves that fit
   *  it, nothing advanced yet, nothing held of the one before where none is in hand. */
  return (loop: ControlsLoop) => {
    const { current } = state
    stepped = ready = null
    if (current?.advance) loop.update = advance
    if (current?.place) loop.place = place
    if (current?.eyes) loop.eyes = eyes
    // No pawn in hand: the camera is the view target; the next one holds nothing from before.
    held &&= !!current?.eyes
  }
}
