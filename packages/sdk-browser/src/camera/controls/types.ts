/**
 * THE CAMERA-CONTROLLER CONTRACT. What a host holds when it asks the explorer for a camera
 * controller, and what a controller is allowed to know about the camera it poses.
 *
 * A controller poses the core's camera (`Camera`), through the few fields it reads and writes.
 *
 * `target`, `object.position`, `minDistance`, `maxDistance`, `enableZoom`, `update()`,
 * `addEventListener('change')` and `dispose()` are the ORBIT contract a world's `controls`
 * publishes (`session/world/camera.ts`); nothing outside that list is part of it. The other
 * controllers publish the same base plus what their own motion needs.
 */
import type { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import type { Vec3Input, Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import type { PivotGestures } from './gestures.ts'

/**
 * The camera a controller poses: its LOCAL position and orientation, and the vertical field and
 * zoom a pan needs to turn pixels into world units. A controller never resolves a world pose —
 * that is the business of `../world.ts`, and a controller writes exactly where the host
 * would have written by hand.
 */
export interface ControlCamera {
  position: Vector3
  /** Its orientation. */
  quaternion: Quaternion
  fov: number
  /** Makes `target`, a point in the frame its `position` is written in, the point it frames
   *  (`Camera.viewTarget`), or, given `null`, none: the controls that keep a pivot give it, the
   *  others none. */
  setViewTarget(target: Vec3Input | null): unknown
  /** Magnification, 1 when the host has none: a pan at zoom 2 moves half as far per pixel. */
  zoom?: number
  /** How much wider than its field the camera draws (`Camera.overscan`), 0 when the host has none: a pan moves by what it shows. */
  overscan?: number
  /** `'orthographic'` for a camera that draws a box: a pan then moves by the box, whatever the
   *  distance (`screenWorldLength`). */
  projection?: string
  /** An orthographic camera's box, top and bottom. */
  top?: number
  bottom?: number
  updateMatrixWorld(force?: boolean): void
}

/** A function called when a controller moves the camera. */
export type ChangeListener = () => void

/** What every controller publishes, whatever it does with the pointer. */
export interface CameraControlBase {
  /** The posed camera, exposed as the host reads it: `object.position` is live. */
  object: { position: Vector3 }
  /** Registers a `change` listener; the only event type a controller emits. */
  addEventListener(type: 'change', listener: ChangeListener): void
  removeEventListener(type: 'change', listener: ChangeListener): void
  /** Removes every listener installed on the surface, once; calling it twice is a no-op. */
  dispose(): void
  /**
   * `true` stops listening to the pointer, the wheel and the keys, and lets go of the keys held
   * and the pointers captured; `false` listens again. Nothing else is touched: the controller keeps
   * its pose and its motion, and resumes from them; the pointer lock is the surface's, which
   * `world.controls` lets go of when disabled or disposed (`look.ts`).
   */
  pause(paused: boolean): void
}

/** A controller that turns around a point it keeps: orbit, trackball, planar pan-zoom. */
export interface PivotCameraControls extends CameraControlBase {
  /** The point the camera turns around and the pivot a zoom moves towards. */
  target: Vector3
  /** Closest the camera may come. */
  minDistance: number
  /** Farthest the camera may go. */
  maxDistance: number
  /** Whether the wheel zooms. */
  enableZoom: boolean
  /** Whether dragging slides the view. */
  enablePan: boolean
  /** How fast dragging turns. */
  rotateSpeed: number
  /** How fast the wheel zooms. */
  zoomSpeed: number
  /** Which press does what (`gestures.ts`): `{ rotate, pan, dolly, fly }`, each a list of button and modifier chords; `null` the
   *  controller's own — the orbit and the trackball turn with the primary button and pan with Shift or any other, the pan-zoom pans
   *  with any. */
  gestures: PivotGestures | null
  /**
   * Rewrites the camera from the pose the host may have edited — `object.position` and
   * `target` — clamped by `minDistance`/`maxDistance`. Returns whether anything moved, and
   * emits `change` exactly when it did: a still scene schedules no work.
   */
  update(): boolean
}

/** A controller the host integrates over time: flight, first person. */
export interface SteeredCameraControls extends CameraControlBase {
  /** World units per second at full stick. */
  movementSpeed: number
  /**
   * Integrates the keys held and the look accumulated since the last call over `delta`
   * SECONDS. Returns whether anything moved, and emits `change` exactly when it did.
   */
  update(delta?: number): boolean
}
