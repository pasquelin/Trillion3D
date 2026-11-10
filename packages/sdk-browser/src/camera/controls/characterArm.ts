import {
  yawPitchQuaternion,
  rotateByQuaternion,
} from '../../../../math/src/quaternion/quaternion.ts'
import { decayFactor } from '../../../../math/src/scalar/reals.ts'
import { length3 } from '../../../../math/src/vector/vector.ts'
import type { CharacterBody } from '../../../../sdk-core/src/collision/characterSettings.ts'

/**
 * THE CHARACTER SEEN FROM OUTSIDE, on Unreal's spring arm (`SpringArmComponent.cpp`
 * UpdateDesiredArmLocation): the camera stands `armLength` behind a pivot at the eye, along the
 * view, moved by `armOffset` in the arm's frame. The pivot lags the eye by `armLagSpeed`, at most
 * `armLagMaxDistance` behind (a teleport snaps it); the arm turns with the head, or holds
 * `armPitch` — a top view — while the head still turns it about the vertical. With physics a
 * sphere of `armProbeRadius` is swept from the eye to the camera in the camera channel, through
 * the character's own capsule, and the camera stops where it meets what blocks: the module answers
 * the sweep between two frames, so a frame draws the clear share the last answer gave.
 */
export interface CharacterArmSettings {
  /** Character only: metres the camera stands behind the eye, on an arm along the view; 0 (the
   *  default) is the eye itself, first person. @defaultValue 0 */
  armLength: number
  /** Character only: the camera moved off the arm's end in the arm's frame, `[right, up, back]`
   *  metres (Unreal's `SocketOffset`): `[0.5, 0, 0]` looks over the right shoulder; none by default.
   *  @defaultValue [0, 0, 0] */
  armOffset: readonly [number, number, number]
  /** Character only: the arm's pitch, radians, negative looking down; `null` (the default) is the
   *  head's, a number holds it: `-Math.PI / 3` is a top view the head turns about the vertical.
   *  @defaultValue null */
  armPitch: number | null
  /** Character only, with physics: whether the arm shortens so that the camera stops short of what
   *  blocks the camera channel; true by default. @defaultValue true */
  armCollision: boolean
  /** Character only: radius of the sphere swept along the arm, metres: how far off a wall the
   *  camera stops; 0.12 by default (Unreal's `ProbeSize`). @defaultValue 0.12 */
  armProbeRadius: number
  /** Character only: how fast the arm's pivot catches up with the eye, per second; 0 (the default)
   *  follows at once, 10 is Unreal's camera lag. @defaultValue 0 */
  armLagSpeed: number
  /** Character only: farthest the pivot lags behind the eye, metres; 0 (the default) holds none.
   *  @defaultValue 0 */
  armLagMaxDistance: number
}

/** The arm's defaults: none, first person; Unreal's probe of 12 cm, collision on, no lag. */
export const ARM_DEFAULTS: Readonly<CharacterArmSettings> = Object.freeze({
  armLength: 0,
  armOffset: [0, 0, 0] as const,
  armPitch: null,
  armCollision: true,
  armProbeRadius: 0.12,
  armLagSpeed: 0,
  armLagMaxDistance: 0,
})

/** Under this distance, metres, a lagging pivot is on the eye: the camera comes to rest. */
const SETTLED = 1e-4

/** The pivot `lagged` brought toward `pivot` over `delta` seconds at `settings`' lag. */
function lag(
  lagged: Float64Array,
  pivot: ArrayLike<number>,
  delta: number,
  s: CharacterArmSettings,
) {
  const keep = s.armLagSpeed > 0 ? decayFactor(s.armLagSpeed, delta) : 0
  for (let k = 0; k < 3; k++) lagged[k] = pivot[k] + (lagged[k] - pivot[k]) * keep
  const behind = length3(lagged[0] - pivot[0], lagged[1] - pivot[1], lagged[2] - pivot[2])
  const most = s.armLagMaxDistance > 0 ? s.armLagMaxDistance : Infinity
  const scale = behind < SETTLED ? 0 : Math.min(1, most / behind)
  for (let k = 0; k < 3; k++) lagged[k] = pivot[k] + (lagged[k] - pivot[k]) * scale
}

/** The arm of a character's controls, reading `settings` live; `changed` is told when an answer
 *  of the probe moves the camera. */
export function createCharacterArm(settings: CharacterArmSettings, changed: () => void) {
  const lagged = new Float64Array(3),
    end = new Float64Array(3),
    reach = new Float64Array(3)
  let fresh = true,
    clear = 1,
    /** The body a sweep is asked of and not answered yet: one at a time, asked again of another. */
    asked: CharacterBody | null = null
  const heard = (share: number) => {
    asked = null
    if (share === clear) return
    clear = share
    changed()
  }
  return {
    /** The pivot jumped — a teleport, an arm just stretched —: the lag starts again there. */
    snap() {
      fresh = true
    },
    /**
     * Writes into `position` and `orientation` the camera on the arm from the eye `pivot`, the head's
     * `turn` and `yaw`, `delta` seconds after the last; asks `body` to sweep it where it collides.
     */
    pose(
      pivot: ArrayLike<number>,
      turn: Float64Array,
      yaw: number,
      delta: number,
      body: CharacterBody,
      out: { position: Float64Array; orientation: Float64Array },
    ) {
      if (fresh) lagged.set(pivot)
      else lag(lagged, pivot, delta, settings)
      fresh = false
      const {
        armOffset: [x, y, z],
        armPitch,
      } = settings
      if (armPitch === null) out.orientation.set(turn)
      else yawPitchQuaternion(out.orientation, yaw, armPitch)
      rotateByQuaternion(reach, out.orientation, x, y, z + settings.armLength)
      for (let k = 0; k < 3; k++) end[k] = lagged[k] + reach[k]
      const probing = settings.armCollision && !!body.probe
      if (!probing) clear = 1
      if (probing && asked !== body) {
        asked = body
        body.probe!(pivot, end, settings.armProbeRadius, heard)
      }
      for (let k = 0; k < 3; k++) out.position[k] = pivot[k] + (end[k] - pivot[k]) * clear
    },
  }
}
