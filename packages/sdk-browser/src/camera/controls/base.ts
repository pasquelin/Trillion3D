import type { CameraControlBase } from './types.ts'
import { createListeners } from '../../../../sdk-core/src/runtime/listeners.ts'
import { releaseAll } from '../../../../sdk-core/src/runtime/releasable.ts'

/**
 * The socle every camera controller is built on: the `change` emitter the host listens to,
 * and the register of DOM listeners `dispose()` undoes.
 *
 * WHY A REGISTER. A controller installs its listeners on three surfaces — the canvas, the
 * document that owns it, the window that owns that document — and a host disposes it long
 * after. Anything installed through `listen` is removed by `dispose`, once, with the very
 * arguments it was installed with; nothing else may call `addEventListener`, and
 * `controls.test.ts` counts both sides to prove none is left behind.
 *
 * WHY `emit` IS NOT A FRAME. A controller emits only when the pose actually changed. A still
 * scene therefore schedules nothing: the host's `invalidate` is called on motion alone.
 */
export interface ControlBase {
  listen<T extends Event>(
    target: EventTarget,
    type: string,
    handler: (event: T) => void,
    options?: AddEventListenerOptions,
  ): void
  /**
   * A teardown `dispose()` runs once, for the state that is not a listener: the surface's
   * `touch-action`, the pointers still captured. Same register, same guarantee.
   */
  undo(action: () => void): void
  /** Runs `action` each time the controller is paused: the input state it holds is let go. */
  onPause(action: () => void): void
  emit(): void
  /** The three methods every controller re-publishes as-is. */
  api: Omit<CameraControlBase, 'object'>
}

export function createControlBase(): ControlBase {
  const removals: Array<() => void> = []
  const changes = createListeners(),
    pauses: Array<() => void> = []
  let gone = false,
    paused = false
  const undo = (action: () => void) => {
    removals.push(action)
  }
  return {
    listen(target, type, handler, options) {
      // A paused controller hears nothing: every listener of the register is muted at once.
      const bound = ((event: Event) => paused || handler(event as never)) as EventListener
      target.addEventListener(type, bound, options)
      undo(() => target.removeEventListener(type, bound, options))
    },
    undo,
    onPause: (action) => void pauses.push(action),
    emit() {
      changes.emit()
    },
    api: {
      addEventListener(type, listener) {
        if (type === 'change') changes.subscribe(listener)
      },
      removeEventListener(type, listener) {
        if (type === 'change') changes.unsubscribe(listener)
      },
      pause(on) {
        if (paused === on) return
        paused = on
        if (on) for (const action of pauses) action()
      },
      dispose() {
        if (gone) return
        gone = true
        releaseAll(removals)
        changes.clear()
      },
    },
  }
}

/**
 * The gate that keeps a still scene still: it remembers the numbers last emitted and calls
 * `emit` only when one of them changed. Every controller ends its motion here, so a host's
 * `invalidate` is bound to a pose that actually moved and never to a frame that merely passed.
 */
export function createChangeGate(base: ControlBase, size: number) {
  const sent = new Float64Array(size)
  let known = false
  return (values: ArrayLike<number>) => {
    let moved = !known
    for (let i = 0; i < size; i++) moved = moved || sent[i] !== values[i]
    if (!moved) return false
    for (let i = 0; i < size; i++) sent[i] = values[i]
    known = true
    base.emit()
    return true
  }
}

/** The height of the surface a controller reads its drags against, in CSS pixels; 1 for a surface
 *  laid out at none, so a drag never divides by zero. */
export const surfaceHeight = (surface: HTMLElement) => surface.clientHeight || 1

/**
 * A controller's own state, read by members made once for every controller (`CHARACTER_READS`,
 * `VEHICLE_READS`): held on the controller under a key of its own — out of `Object.keys`, a spread
 * and JSON, and read through a proxy of it —, never by a closure each controller makes in its
 * literal: V8 keeps such an accessor in the shape it shares between the controllers, spread from
 * the control base's literal, and with it the first controller and its closed world for as long as
 * the page.
 */
export function controllerState<S>() {
  const key = Symbol()
  return {
    /** The state `api` was bound to. */
    of: (api: object) => (api as Record<symbol, S>)[key],
    /** Binds `api` to `state`, before any member reads it. */
    bind(api: object, state: S) {
      Object.defineProperty(api, key, { value: state })
    },
  }
}

/** A member read live, listed by `Object.keys` as a member of a literal is. */
export const live = (get: (this: object) => unknown) => ({
  get,
  enumerable: true,
  configurable: true,
})
