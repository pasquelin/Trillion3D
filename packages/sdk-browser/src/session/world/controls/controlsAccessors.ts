import { CONTROL_SETTINGS, type ControlSetting } from './controlsSettings.ts'
import type { CharacterSettings } from '../characterAccessors.ts'
import { checkGestures } from '../../../camera/controls/gestures.ts'
import { refusal, type Refuse } from '../../../../../sdk-core/src/contracts/nameMatch.ts'
import { ARM_CHECKS, keptArmValue } from './armChecks.ts'

type Settings = typeof CONTROL_SETTINGS

/** The settings of `world.controls` every controller but the character reads: limits, speeds and
 *  the look, at the controllers' own defaults, each typed by the one table (`CONTROL_SETTINGS`). */
export interface ControlSettings {
  /** Closest a pivot controller brings the camera to `target`. */
  minDistance: Settings['minDistance']
  /** Farthest a pivot controller takes the camera from `target`. */
  maxDistance: Settings['maxDistance']
  /** Orbit only: smallest polar angle, in radians from straight up. */
  minPolarAngle: Settings['minPolarAngle']
  /** Orbit only: largest polar angle; `Math.PI / 2` keeps the camera above the ground. */
  maxPolarAngle: Settings['maxPolarAngle']
  /** Orbit only: start of the arc of azimuth allowed, in radians from +Z towards +X. */
  minAzimuthAngle: Settings['minAzimuthAngle']
  /** Orbit only: end of that arc; it may be smaller than `minAzimuthAngle`. */
  maxAzimuthAngle: Settings['maxAzimuthAngle']
  /** Orbit only: radians per second it turns around `target` on its own, until the first
   *  press or wheel notch; 0 by default. */
  autoRotate: Settings['autoRotate']
  /** Flight, first person and the orbit's held flight (`gestures.fly`): world units per second at full stick; 1 by default. */
  movementSpeed: Settings['movementSpeed']
  /** Flight, first person and character: radians the view turns per pixel the pointer moves;
   *  `null` (the default) is half a turn per canvas height (`trackLook`). */
  lookSpeed: Settings['lookSpeed']
  /** First person and character: lowest the head looks, in radians (0 is the horizon, negative down). */
  minPitch: Settings['minPitch']
  /** First person and character: highest the head looks, in radians above the horizon. */
  maxPitch: Settings['maxPitch']
  /** Flight only: whether the pointer turns the view; false and the keys alone steer. */
  pointerLook: Settings['pointerLook']
  /** Flight only: radians per second the keys roll, and pitch and yaw unless set apart. */
  rollSpeed: Settings['rollSpeed']
  /** Flight only: radians per second the keys pitch; `null` (the default) is `rollSpeed`. */
  pitchSpeed: Settings['pitchSpeed']
  /** Flight only: radians per second the keys yaw; `null` (the default) is `rollSpeed`. */
  yawSpeed: Settings['yawSpeed']
  /** Flight only: seconds a turn key takes to full deflection and back; 0 is instant. */
  inputResponse: Settings['inputResponse']
  /** Flight only: pitch stick in [-1, 1] (nose up), added to the arrow keys; 0 by default. */
  pitchInput: Settings['pitchInput']
  /** Flight only: yaw stick in [-1, 1] (left), added to the arrow keys; 0 by default. */
  yawInput: Settings['yawInput']
  /** Flight only: roll stick in [-1, 1] (left), added to Q and E; 0 by default. */
  rollInput: Settings['rollInput']
  /** Orbit and trackball: how fast dragging turns; 1 by default. */
  rotateSpeed: Settings['rotateSpeed']
  /** Pivot controllers: how fast the wheel and the pinch zoom; 1 by default. */
  zoomSpeed: Settings['zoomSpeed']
  /** Pivot controllers: whether the wheel zooms; true by default. */
  enableZoom: Settings['enableZoom']
  /** Pivot controllers: whether dragging slides the view; true by default. */
  enablePan: Settings['enablePan']
  /** Flight only: flies forward at `movementSpeed` with no key, W faster, S to a halt. */
  autoForward: Settings['autoForward']
  /** Pivot controllers: which press does what — `{ rotate, pan, dolly, fly }`, each a list of chords of a button (`PointerEvent.button`)
   *  and the modifiers held (`alt`, `shift`, `ctrl`, `meta`: `true` held, `false` not, absent either); a press takes the gesture of the
   *  most constrained chord it matches, `dolly`, `fly`, `rotate`, `pan` in that order among chords as constrained. `null`, the default,
   *  is the controller's own: the primary button turns, Shift with it or any other pans (the pan-zoom pans with any). `fly` is the
   *  orbit's alone. */
  gestures: Settings['gestures']
  /** Orbit only: the point a turn turns about, apart from `target`, which turns with the eye and stays on the line of sight; `null`, the
   *  default, turns about `target`. */
  pivot: Settings['pivot']
  /** Orbit only: whether each press sets `pivot` to the point under the pointer, or to `null` (the target) over nothing. The point is
   *  known at the press itself: while the pointer moves over the canvas with no button held, the world casts a ray under it (one in
   *  flight, `world.raycast`), and the press takes the last answer — a GPU ray is never answered at once. Off by default: no ray is
   *  cast. */
  pivotAtPointer: Settings['pivotAtPointer']
  /** Whether the controller steps by the real seconds rather than the world's: it moves while the
   *  world's clock is paused (`world.clock.paused`) and at the real pace whatever its dilation, as
   *  Unreal's debug camera ticks even when paused and ignores the time dilation
   *  (`bTickEvenWhenPaused`, `bIgnoreTimeDilation`). `null`, the default, is its kind's: true for a
   *  camera's controller (`'orbit'`, `'fly'`, `'firstPerson'`, `'trackball'`, `'panZoom'`), false for a
   *  pawn's (`'character'`, `'vehicle'`, a possessed `'pawn'`), which stands and slows with its world.
   *  @defaultValue null */
  realTime: Settings['realTime']
}

/** Checks `realTime`: true, false or `null`, its kind's. */
function checkRealTime(value: unknown, refuse: Refuse) {
  if (value !== null && typeof value !== 'boolean')
    refuse(`realTime must be true, false or null, got ${String(value)}`)
}

/** Checks `pivot` as the orbit's pivot where it is not `null` or left out — the target: a point of finite `x`, `y` and `z`, which a
 *  turn reads (`turnTarget`). */
function checkPivot(pivot: unknown, refuse: Refuse) {
  if (pivot === null || pivot === undefined) return
  const point = pivot as { x?: unknown; y?: unknown; z?: unknown }
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y) || !Number.isFinite(point.z))
    refuse(`pivot must be a point of finite x, y and z, or null, got ${String(pivot)}`)
}

/** The settings a write is checked for before anything takes it, each refused by name: the controllers read them only at a press, where
 *  a table or a point that is not one would throw far from the write — or the spring arm's, read in a frame (`armChecks.ts`). */
const CHECKED: Partial<Record<ControlSetting, (value: unknown, refuse: Refuse) => void>> = {
  gestures: checkGestures,
  pivot: checkPivot,
  realTime: checkRealTime,
  ...ARM_CHECKS,
}
const refuse = refusal('world.controls')

/**
 * The settings of `world.controls`, one accessor each: a read returns what the handle keeps
 * (`read`), a write goes through `setting`, which keeps it — an arm's point as a frozen copy
 * (`keptArmValue`) — and hands it to the controller in place, once checked where the setting is
 * (`CHECKED`): refused, nothing changes.
 */
export function controlSettingAccessors(
  read: (name: ControlSetting) => unknown,
  setting: <K extends ControlSetting>(name: K, value: Settings[K]) => void,
) {
  const accessors = {} as ControlSettings & CharacterSettings
  for (const name of Object.keys(CONTROL_SETTINGS) as ControlSetting[]) {
    const check = CHECKED[name]
    Object.defineProperty(accessors, name, {
      get: () => read(name),
      set: (value: Settings[typeof name]) => {
        check?.(value, refuse)
        setting(name, keptArmValue(name, value) as Settings[typeof name])
      },
      enumerable: true,
      configurable: true,
    })
  }
  return accessors
}
