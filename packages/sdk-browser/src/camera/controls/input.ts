import type { ControlBase } from './base.ts'
import { length2 } from '../../../../math/src/vector/vector.ts'

/**
 * The input every camera controller reads: pointers, wheel, keys. Written once here so the
 * five controllers differ by what they DO with a drag, never by how they receive it.
 *
 * POINTERS. `pointerdown` captures the pointer on the surface, so a drag that leaves the
 * canvas keeps arriving; `pointerup` and `pointercancel` release it. A locked pointer is never
 * captured (it has no position to leave the canvas with), and a capture the browser refuses —
 * a pointer already gone, a lock taken meanwhile — is skipped, never thrown. One pointer reports a
 * drag with the button that started it; two report a pinch — the ratio of the distance
 * between them and the pixel motion of their midpoint — which is how a touch surface zooms
 * and pans at once. Nothing is polled: a controller that receives no event does no work.
 *
 * TOUCH. The surface claims the gesture with `touch-action: none`, else the browser scrolls and
 * cancels the pointer stream mid-drag; `dispose()` puts the host's value back and gives up every
 * capture still held.
 */
export interface DragHandlers {
  /** One pointer moved by `(dx, dy)` pixels, `button` being the one that started the drag. */
  drag(dx: number, dy: number, button: number, event: PointerEvent): void
  /** Two pointers: `ratio` above one means they moved apart; `(dx, dy)` is their midpoint. */
  pinch?(ratio: number, dx: number, dy: number): void
  /** A pointer went down; `first` when it is the only one held, the press a drag is read from. */
  down?(event: PointerEvent, first: boolean): void
  up?(): void
}

type Point = { x: number; y: number }

/** Captures or releases `pointerId` on `surface` when the browser allows it, silently otherwise. */
function capture(surface: HTMLElement, pointerId: number, on: boolean) {
  if (on && surface.ownerDocument?.pointerLockElement) return
  try {
    if (on) surface.setPointerCapture?.(pointerId)
    else surface.releasePointerCapture?.(pointerId)
  } catch {
    // `InvalidStateError` or `NotFoundError`: the pointer is locked or no longer active.
  }
}

/** The mean place of `pointers`. */
function midpointOf(pointers: ReadonlyMap<number, Point>): Point {
  let x = 0,
    y = 0
  for (const point of pointers.values()) {
    x += point.x
    y += point.y
  }
  return { x: x / pointers.size, y: y / pointers.size }
}

/** The span between the two `pointers`. */
function distanceOf(pointers: ReadonlyMap<number, Point>) {
  const [a, b] = [...pointers.values()]
  return length2(a.x - b.x, a.y - b.y)
}

export function trackPointers(surface: HTMLElement, base: ControlBase, handlers: DragHandlers) {
  const pointers = new Map<number, Point>()
  let button = 0,
    span = 0
  const midpoint = () => midpointOf(pointers)
  const distance = () => distanceOf(pointers)
  const scrolling = surface.style.touchAction
  surface.style.touchAction = 'none'
  const letGo = () => {
    for (const pointerId of pointers.keys()) capture(surface, pointerId, false)
    if (pointers.size) handlers.up?.()
    pointers.clear()
    span = 0
  }
  base.undo(() => {
    surface.style.touchAction = scrolling
    letGo()
  })
  base.onPause(letGo)
  base.listen<PointerEvent>(surface, 'pointerdown', (event) => {
    if (pointers.size === 0) button = event.button
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (pointers.size === 2) span = distance()
    capture(surface, event.pointerId, true)
    event.preventDefault()
    handlers.down?.(event, pointers.size === 1)
  })
  base.listen<PointerEvent>(surface, 'pointermove', (event) => {
    const previous = pointers.get(event.pointerId)
    if (!previous) return
    const before = pointers.size > 1 ? midpoint() : previous
    const beforeX = before.x,
      beforeY = before.y
    previous.x = event.clientX
    previous.y = event.clientY
    const dx = event.clientX - beforeX,
      dy = event.clientY - beforeY
    // A move that moved nothing is not a gesture: it must not wake a still scene.
    if (pointers.size === 1 && (dx || dy)) handlers.drag(dx, dy, button, event)
    else if (pointers.size === 2) {
      const after = midpoint(),
        next = distance()
      handlers.pinch?.(span > 0 ? next / span : 1, after.x - beforeX, after.y - beforeY)
      span = next
    }
  })
  const release = (event: PointerEvent) => {
    if (!pointers.delete(event.pointerId)) return
    capture(surface, event.pointerId, false)
    if (pointers.size < 2) span = 0
    if (pointers.size === 0) handlers.up?.()
  }
  base.listen<PointerEvent>(surface, 'pointerup', release)
  base.listen<PointerEvent>(surface, 'pointercancel', release)
  // A secondary-button drag is a pan, so the menu the platform would open must not.
  base.listen<Event>(surface, 'contextmenu', (event) => event.preventDefault())
  return pointers
}

/**
 * Wheel notches, sign kept: one line or one page counts as much as the pixel deltas a
 * trackpad sends, so a mouse and a trackpad zoom by comparable steps.
 */
export function trackWheel(
  surface: HTMLElement,
  base: ControlBase,
  onSteps: (steps: number) => void,
) {
  base.listen<WheelEvent>(
    surface,
    'wheel',
    (event) => {
      event.preventDefault()
      const steps = event.deltaMode === 0 ? event.deltaY / 100 : event.deltaY
      if (steps) onSteps(steps)
    },
    { passive: false },
  )
}

/** The inputs a key types into: not a checkbox, a slider or a button, which keep the
 *  focus after a click and would swallow every key that drives — a car parked at 0 km/h. */
const TYPED = /^(text|search|email|url|tel|password|number|date|datetime-local|month|time|week)$/

/** Whether an event's target takes typed keys itself: a field, a list or an editor. */
function editable(target: EventTarget | null) {
  const element = target as { tagName?: string; type?: string; isContentEditable?: boolean } | null
  const tag = element?.tagName ?? ''
  if (tag === 'INPUT') return TYPED.test(element?.type || 'text')
  return /^(TEXTAREA|SELECT)$/.test(tag) || !!element?.isContentEditable
}

/**
 * The keys held down, by `KeyboardEvent.code` so a layout cannot change the mapping. The
 * listeners sit on the document that owns the surface: a key pressed while the canvas has no
 * focus still steers, as a viewer expects, and `dispose()` takes them back off. The keys of
 * `used` — the ones the controller steers with — keep their default action from the page (Space
 * and the arrows would scroll it). A key typed into a field, a list or an editor is the field's;
 * a checkbox, a slider or a button that kept the focus after a click takes no typing.
 */
export function trackKeys(
  surface: HTMLElement,
  base: ControlBase,
  onChange: () => void,
  used: readonly (KeyAxis | readonly string[])[],
  /** Heard at every press, auto-repeats included: a controller that steps by a press. */
  onPress?: (code: string) => void,
) {
  const pressed = new Set<string>(),
    steering = new Set(used.flat(2))
  const document = surface.ownerDocument
  base.listen<KeyboardEvent>(document, 'keydown', (event) => {
    if (event.metaKey || event.ctrlKey || editable(event.target)) return
    if (steering.has(event.code)) event.preventDefault()
    onPress?.(event.code)
    if (pressed.has(event.code)) return
    pressed.add(event.code)
    onChange()
  })
  base.listen<KeyboardEvent>(document, 'keyup', (event) => {
    if (pressed.delete(event.code)) onChange()
  })
  // A window that loses focus never sends the `keyup`: the key would stay held forever. Nor
  // does a paused controller hear it.
  const release = () => {
    if (!pressed.size) return
    pressed.clear()
    onChange()
  }
  base.listen<Event>(document.defaultView ?? document, 'blur', release)
  base.onPause(release)
  return pressed
}

/** The two key groups of one axis: what drives it positive, what drives it negative. */
export type KeyAxis = [string[], string[]]

/** W and S, D and A by `KeyboardEvent.code`: forward and sideways, for a flight or a walk. */
export const ADVANCE_KEYS: KeyAxis = [['KeyW'], ['KeyS']],
  STRAFE_KEYS: KeyAxis = [['KeyD'], ['KeyA']]

/** The same two axes with the arrows beside the letters: a body or a vehicle driven by either
 *  hand. */
export const ADVANCE_ARROW_KEYS: KeyAxis = [
    ['KeyW', 'ArrowUp'],
    ['KeyS', 'ArrowDown'],
  ],
  STRAFE_ARROW_KEYS: KeyAxis = [
    ['KeyD', 'ArrowRight'],
    ['KeyA', 'ArrowLeft'],
  ]

/** Whether a key of `group` is held. */
export function heldAny(pressed: Set<string>, group: readonly string[]) {
  for (let at = 0; at < group.length; at++) if (pressed.has(group[at]!)) return true
  return false
}

/** `+1` when the first group is held, `-1` for the second, `0` for both or neither. */
export const axisOf = (pressed: Set<string>, positive: string[], negative: string[]) =>
  Number(heldAny(pressed, positive)) - Number(heldAny(pressed, negative))
