import { createOrbitCameraControls } from './orbitControls.ts'
import type { CameraControlBase, ControlCamera } from './types.ts'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import { readVec3, Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'

/**
 * A camera and a surface with no DOM behind them, so the five controllers are proved on a
 * plain Node runtime: the fixture counts the listeners installed and removed, and replays
 * pointer, wheel and key events by hand. It is the fixture of `cameraControls*.test.ts`.
 */
/** A pointer position in client pixels. */
type Point = { x: number; y: number }

export interface FixtureCamera extends ControlCamera {
  /** How many times the controller made the matrices current. */
  updates: number
  /** The point the controller last made the camera frame: `null` for none, or before any. */
  target: number[] | null
}

export function fixtureCamera(x = 0, y = 0, z = 10): FixtureCamera {
  return {
    position: new Vector3(x, y, z),
    quaternion: new Quaternion(),
    fov: 50,
    updates: 0,
    target: null,
    updateMatrixWorld(this: FixtureCamera) {
      this.updates++
    },
    setViewTarget(this: FixtureCamera, target) {
      this.target = target && readVec3(target)
    },
  }
}

type Recorded = { type: string; handler: EventListener; capture: boolean }

/** An event target that remembers what is still listening to it, and calls its capture
 *  listeners first, until one stops the event (`stopImmediatePropagation`). */
function recordingTarget() {
  const live: Recorded[] = []
  const target = {
    addEventListener(type: string, handler: EventListener, options?: AddEventListenerOptions) {
      live.push({ type, handler, capture: options?.capture === true })
    },
    removeEventListener(type: string, handler: EventListener) {
      const at = live.findIndex((entry) => entry.type === type && entry.handler === handler)
      if (at >= 0) live.splice(at, 1)
    },
  }
  const fire = (type: string, event: Record<string, unknown>) => {
    let stopped = false
    const payload = {
      preventDefault() {},
      stopImmediatePropagation: () => (stopped = true),
      ...event,
    } as unknown as Event
    const ordered = [...live].sort((a, b) => Number(b.capture) - Number(a.capture))
    for (const entry of ordered) if (!stopped && entry.type === type) entry.handler(payload)
  }
  return { target, live, fire }
}

export function fixtureSurface(height = 400) {
  const view = recordingTarget(),
    document = recordingTarget(),
    window = recordingTarget()
  let locked: unknown = null
  const captured = new Set<number>()
  const element = {
    ...view.target,
    clientHeight: height,
    clientWidth: height,
    // The drawing buffer, as square as the CSS box.
    width: height,
    height,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: height, height }),
    style: { touchAction: 'pan-y' },
    setPointerCapture(pointerId: number) {
      captured.add(pointerId)
    },
    releasePointerCapture(pointerId: number) {
      captured.delete(pointerId)
    },
    requestPointerLock() {
      locked = element
    },
    ownerDocument: {
      ...document.target,
      defaultView: window.target,
      get pointerLockElement() {
        return locked
      },
      exitPointerLock() {
        locked = null
      },
    },
  }
  return {
    element: element as unknown as HTMLElement,
    /** Listeners still installed across the surface, its document and its window. */
    listeners: () => view.live.length + document.live.length + window.live.length,
    /** The pointers the surface still holds captured. */
    captured,
    /** What the surface lets the page do with a touch of its own. */
    touchAction: () => element.style.touchAction,
    fire: view.fire,
    key: document.fire,
    blur: window.fire,
    lock: () => element.requestPointerLock(),
  }
}

/** A press, a straight drag of `(dx, dy)` pixels in one move, and a release. */
export function fixtureDrag(
  surface: ReturnType<typeof fixtureSurface>,
  dx: number,
  dy: number,
  event: Record<string, unknown> = {},
) {
  const start = { pointerId: 1, button: 0, clientX: 100, clientY: 100, shiftKey: false, ...event }
  surface.fire('pointerdown', start)
  surface.fire('pointermove', {
    ...start,
    clientX: start.clientX + dx,
    clientY: start.clientY + dy,
    movementX: dx,
    movementY: dy,
  })
  surface.fire('pointerup', start)
}

/** Two pointers pressed at `from`, moved one after the other to `to`, and released. */
export function fixturePinch(
  surface: ReturnType<typeof fixtureSurface>,
  from: readonly [Point, Point],
  to: readonly [Point, Point],
) {
  const ids = [1, 2] as const
  const fire = (type: string, at: readonly [Point, Point]) =>
    ids.forEach((pointerId, i) =>
      surface.fire(type, { pointerId, button: 0, clientX: at[i].x, clientY: at[i].y }),
    )
  fire('pointerdown', from)
  fire('pointermove', to)
  fire('pointerup', to)
}

/** Rounded, and `+ 0` so a negative zero reads as the zero a reader expects. */
export const round = (value: number, digits = 6) => Number(value.toFixed(digits)) + 0
/** Where a camera stands, rounded. */
export const at = ({ position }: { position: { x: number; y: number; z: number } }) =>
  [round(position.x), round(position.y), round(position.z)] as const

/** One camera `distance` away on +Z, one 400-pixel surface and the controller `make` makes of
 *  them, with its emissions counted. */
export function steered<T extends CameraControlBase>(
  make: (camera: FixtureCamera, surface: HTMLElement) => T,
  distance = 0,
) {
  const camera = fixtureCamera(0, 0, distance),
    surface = fixtureSurface(400)
  const controls = make(camera, surface.element)
  let changes = 0
  controls.addEventListener('change', () => changes++)
  return { camera, surface, controls, changes: () => changes }
}

/** An orbit `distance` away on +Z of a 400-pixel surface, with its emissions counted. */
export const fixtureOrbit = (distance = 10) => steered(createOrbitCameraControls, distance)
