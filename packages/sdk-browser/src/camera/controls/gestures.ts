import { fieldsOf, type Refuse } from '../../../../sdk-core/src/contracts/nameMatch.ts'

/**
 * THE GESTURE TABLE OF THE PIVOT CONTROLLERS (`world.controls.gestures`): which press of a pointer button, with which modifiers, does
 * what — turn about the pivot (`rotate`), slide the view (`pan`), move toward the target by dragging (`dolly`), or fly while the button is
 * held (`fly`, the orbit's alone). A press takes the gesture of the most constrained chord it matches — the one that names the most of
 * its button and modifiers, as the reference's chord that adds a modifier masks the other (`FInputChord::GetRelationship`) —, chords
 * as constrained taken in the order `dolly`, `fly`, `rotate`, `pan`, and keeps it until its button is let go; one that matches none does
 * nothing. Every navigation scheme a 3D tool has — the reference editor's Alt + left to orbit and Alt + right to dolly, Blender's middle
 * button with Shift to pan, a right button that flies — is a table.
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

/** The order chords as constrained are taken in (`gestureOf`). */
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

/** The chords of a gesture a table leaves out: none. */
const NO_CHORDS: readonly GestureChord[] = []

/** How much of a press `chord` names: its button and each modifier it asks held or not. */
const constraints = (chord: GestureChord) =>
  Number(chord.button !== undefined) +
  Number(chord.alt !== undefined) +
  Number(chord.shift !== undefined) +
  Number(chord.ctrl !== undefined) +
  Number(chord.meta !== undefined)

/** The gesture `press` starts under `table`: that of the most constrained chord it matches (`constraints`), the first of `ORDER` among
 *  chords as constrained; none when no chord does. Nothing is allocated. */
export function gestureOf(table: PivotGestures, press: Press): PivotGesture | null {
  let taken: PivotGesture | null = null,
    most = -1
  for (let rank = 0; rank < ORDER.length; rank++) {
    const gesture = ORDER[rank]!,
      chords = table[gesture] ?? NO_CHORDS
    for (let at = 0; at < chords.length; at++) {
      const chord = chords[at]!,
        named = constraints(chord)
      if (named > most && chordMatches(chord, press)) {
        taken = gesture
        most = named
      }
    }
  }
  return taken
}

/** The gestures of a table, as `PivotGestures` names them. */
const GESTURES = ['rotate', 'pan', 'dolly', 'fly'] as const satisfies readonly PivotGesture[]
/** The modifiers a chord may name, each `true` held or `false` not. */
const MODIFIERS = ['alt', 'shift', 'ctrl', 'meta'] as const
/** The fields of a chord. */
const CHORD_FIELDS = ['button', ...MODIFIERS] as const

/** `chord`, named `what`, checked: an object of a button — a whole number of 0 or more, as `PointerEvent.button` numbers it — and the
 *  modifiers, each `true` or `false`, every one optional. */
function checkChord(chord: unknown, what: string, refuse: Refuse) {
  const fields = fieldsOf(chord, CHORD_FIELDS, what, refuse)
  const { button } = fields
  if (button !== undefined && !(Number.isInteger(button) && (button as number) >= 0))
    refuse(
      `${what}.button must be a whole number of 0 or more (PointerEvent.button), got ${String(button)}`,
    )
  for (const key of MODIFIERS)
    if (fields[key] !== undefined && typeof fields[key] !== 'boolean')
      refuse(`${what}.${key} must be true or false, got ${String(fields[key])}`)
}

/** Checks `table` as a table of gestures (`PivotGestures`) where it is not `null` or left out — the controller's own: an object of
 *  `rotate`, `pan`, `dolly`, `fly`, each a list of chords (`GestureChord`), `refuse` naming the gesture, the chord and its field. */
export function checkGestures(table: unknown, refuse: Refuse) {
  if (table === null || table === undefined) return
  const gestures = fieldsOf(table, GESTURES, 'gestures', refuse)
  for (const gesture of GESTURES) {
    const chords = gestures[gesture]
    if (chords === undefined) continue
    if (!Array.isArray(chords)) refuse(`gestures.${gesture} must be a list of chords`)
    for (let at = 0; at < chords.length; at++)
      checkChord(chords[at], `gestures.${gesture}[${at}]`, refuse)
  }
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
