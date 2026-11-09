/**
 * THE GESTURE TABLE OF THE PIVOT CONTROLLERS (`world.controls.gestures`): which press of a pointer button, with which modifiers, does
 * what — turn about the pivot (`rotate`), slide the view (`pan`), move toward the target by dragging (`dolly`), or fly while the button is
 * held (`fly`, the orbit's alone). A press takes the first gesture one of whose chords it matches, in the order `dolly`, `fly`, `rotate`,
 * `pan`, and keeps it until its button is let go; one that matches none does nothing. Every navigation scheme a 3D tool has — the
 * reference editor's Alt + left to orbit and Alt + right to dolly, Blender's middle button, a right button that flies — is a table.
 */

/** A press: a pointer button and the modifiers held with it. */
export interface GestureChord {
  /** The button, as `PointerEvent.button` numbers it: 0 primary (left), 1 auxiliary (middle), 2 secondary (right); absent, any. */
  button?: number
  /** Alt (Option): `true` held, `false` not held; absent, either. */
  alt?: boolean
  /** Shift: `true` held, `false` not held; absent, either. */
  shift?: boolean
  /** Control: `true` held, `false` not held; absent, either. */
  ctrl?: boolean
  /** Meta (Command, Windows): `true` held, `false` not held; absent, either. */
  meta?: boolean
}

/** What each gesture is pressed with: chords, any of which starts it; a gesture absent from a table is pressed with none. */
export interface PivotGestures {
  /** Turn about the pivot: the orbit about `pivot` (else `target`), the trackball about `target`. */
  rotate?: readonly GestureChord[]
  /** Slide the view across its plane. */
  pan?: readonly GestureChord[]
  /** Move toward `target` and back by dragging: up or right nearer, down or left farther, a surface's height about twenty
   *  notches of the wheel. */
  dolly?: readonly GestureChord[]
  /** The orbit only: fly while the button is held — the drag turns the view about the eye, W and S go forward and back, A and D
   *  sideways, E and Q up and down, at `movementSpeed` — and turn about the pivot again once it is let go. */
  fly?: readonly GestureChord[]
}

/** A gesture of the table. */
export type PivotGesture = keyof PivotGestures

/** The order a press is matched in: the chords that add a modifier or a button to another's first. */
const ORDER: readonly PivotGesture[] = ['dolly', 'fly', 'rotate', 'pan']

/** What a press carries: its button and its modifiers, as a `PointerEvent` does. */
type Press = Pick<PointerEvent, 'button' | 'altKey' | 'shiftKey' | 'ctrlKey' | 'metaKey'>

/** Whether `held` is what `wanted` asks of a modifier: either where it asks nothing. */
const fits = (wanted: boolean | undefined, held: boolean) => wanted === undefined || wanted === held

/** @internal Whether `press` is one of the presses `chord` names. */
export const chordMatches = (chord: GestureChord, press: Press) =>
  (chord.button === undefined || chord.button === press.button) &&
  fits(chord.alt, press.altKey) &&
  fits(chord.shift, press.shiftKey) &&
  fits(chord.ctrl, press.ctrlKey) &&
  fits(chord.meta, press.metaKey)

/** The gesture `press` starts under `table`: the first of `ORDER` one of whose chords it matches; none when no chord does. */
export function gestureOf(table: PivotGestures, press: Press): PivotGesture | null {
  for (const gesture of ORDER)
    if (table[gesture]?.some((chord) => chordMatches(chord, press))) return gesture
  return null
}

/** The orbit's and the trackball's own table: the primary button turns, Shift with it or any other button pans. */
export const TURN_GESTURES: PivotGestures = Object.freeze({
  rotate: Object.freeze([{ button: 0, shift: false }]),
  pan: Object.freeze([{}]),
})

/** The planar pan-zoom's own table: every button pans. */
export const SLIDE_GESTURES: PivotGestures = Object.freeze({ pan: Object.freeze([{}]) })

/** Notches of the wheel a drag of the surface's whole height is worth to a dolly. */
export const DOLLY_DRAG_NOTCHES = 20
