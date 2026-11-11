/**
 * WHEN THE VIEW'S STREAMING UPDATE RUNS (`cells.ts`): the cells the sources wish are planned again
 * (`plan.ts`) only once what they read moved enough, not at every step of an eye or an axis.
 *
 * Each frame (`due`) the sources are reduced to a key: first what shapes what they wish — whether
 * the key is 3D, the camera's own target state, the shape's settings (`SOURCE_SHAPE`), whether a
 * blocking grid blocks, whether the HLOD actors are on, whether the camera is a source
 * (`worldStreamingCameraSource`) —, then the camera's pose (`writePose`). A pose is cut in the
 * world the camera stands in — before the frame of the scene's root, whatever a model is scaled
 * to —: its position into squares of `locationQuantization`, its two ground axes, and its height
 * too when the key is 3D, as it is on `hashSet`'s loose grids and on `spatialHash`'s when the
 * settings cull by height (`zCulling`, `keyIn3D`); its yaw into steps of `rotationQuantization`
 * degrees, and, in 3D, its pitch (no roll). A quantization of 0 keeps the exact value. The page's
 * sources cut their poses by the same `writePose` and the same rule (`sourceSet.ts`): one that
 * moved enough counts a move (`SourceSet.moves`).
 *
 * The update runs when the key differs from the last frame's, or when `moves` moved — what the
 * view's own frame counts: the scene root's world or a core parent's frame moved (`cellView.ts`,
 * `boxes.ts`), and the page's sources' moves —. The cells of a scene hang under nodes a host moves,
 * and the bounds the plan reads move with them while the view stands; without the term such a cell
 * is never wished (`cells.test.ts`, "a core parent or the scene root that moved wishes the cells it
 * brought into range"). It runs at every frame while it may not be skipped: the optimisation off
 * (`updateOptimization`, or both quantizations 0), or the last frame left work (`end`), or a load
 * blocking, or the initial load, or every `forceUpdateFrames`th frame. The first update after such
 * a frame always runs, whatever the key. A frame that skips it goes on with the last plan. Every
 * frame keeps its key: whether the sources stand where the last plan saw them is asked by that same
 * key, with no frame (`stale`, what a query of the streaming's completion reads).
 *
 * The position and the rotation a pose's key reads are its own when it lies farther than a quantum
 * from the world's origin (Euclidean for the position, the sum of the angles' magnitudes for the
 * rotation) and none otherwise, afresh at each frame: no position or rotation is kept from one
 * frame to the next. The yaw is always its own: its heading on the ground, which a view looking
 * straight up or down takes from its up vector (`aimOf`).
 *
 * Cost: O(1) per frame, nothing allocated.
 */
import { RAD2DEG } from '../../../../math/src/constants.ts'
import { directionYawPitch } from '../../../../math/src/vector/spherical.ts'
import { length3 } from '../../../../math/src/vector/vector.ts'
import {
  activatesCells,
  type WorldStreaming,
} from '../../../../sdk-core/src/contracts/worldStreamingOptions.ts'
import type { TablePartition } from '../../../../sdk-core/src/scene/core/tablePartition.ts'
import { SOURCE_SHAPE } from './sourceSettings.ts'
import { NO_AXIS } from './sourceShape.ts'

/** The settings that shape what the sources wish, each a number in the key (a switch 0 or 1). */
const SHAPING = [
  ...SOURCE_SHAPE,
  'blockOnSlowStreaming',
  'hlod',
  'priority',
  'useVelocity',
  'cameraSource',
] as const
/** Where the camera's pose starts in the key: after whether it is 3D, the target state and the
 *  shaping settings. */
const HEAD = 2 + SHAPING.length
/** What a pose's key holds: the position on the ground, the yaw, the height and the pitch. */
export const POSE_VALUES = 5
/** The key's length: its head, then the camera's pose. */
const KEY_LENGTH = HEAD + POSE_VALUES

/** `value` cut into steps of `step`, or `value` itself when the step is none. */
const cut = (value: number, step: number) => (step > 0 ? Math.floor(value / step) : value)

/** Whether the key of a partition of `scheme` under the settings `streaming` is 3D: on `hashSet`'s
 *  loose grids, and on `spatialHash`'s when the settings cull by height (`zCulling`). */
export const keyIn3D = (streaming: WorldStreaming, scheme: TablePartition['scheme']) =>
  scheme === 'hashSet' || streaming.zCulling

/** The pose of a source at `eye` looking along the unit `axis`, heading `aim` on the ground, all in
 *  the world, cut by the quantizations of `streaming` into `key` from `at` (`POSE_VALUES` of them),
 *  `threeD` or not (`keyIn3D`), `angles` its scratch. */
export function writePose(
  key: Float64Array,
  at: number,
  angles: Float64Array,
  streaming: WorldStreaming,
  threeD: boolean,
  eye: ArrayLike<number>,
  axis: ArrayLike<number>,
  aim: ArrayLike<number>,
) {
  const { locationQuantization: place, rotationQuantization: turn } = streaming
  // The rotation in degrees: yaw clockwise seen from above, 0 along -Z; pitch up.
  directionYawPitch(angles, axis[0], axis[1], axis[2])
  const pitch = angles[1] * RAD2DEG
  directionYawPitch(angles, aim[0], 0, aim[2])
  const yaw = -angles[0] * RAD2DEG
  // The rotation kept is its own past a quantum from none, the roll 0.
  const turned = Math.abs(yaw) + Math.abs(pitch) > turn
  const moved = length3(eye[0], eye[1], eye[2]) > place
  key[at] = cut(moved ? eye[0] : 0, place)
  key[at + 1] = cut(moved ? eye[2] : 0, place)
  key[at + 2] = cut(yaw, turn)
  key[at + 3] = threeD ? cut(moved ? eye[1] : 0, place) : 0
  key[at + 4] = threeD ? cut(turned ? pitch : 0, turn) : 0
}

/** The head of the key of the settings `streaming` into `key`: whether it is `threeD`, the camera's
 *  own target state, the shaping settings. */
function writeHead(key: Float64Array, streaming: WorldStreaming, threeD: boolean) {
  key[0] = threeD ? 1 : 0
  key[1] = activatesCells(streaming) ? 0 : 1
  for (let at = 0; at < SHAPING.length; at++) key[2 + at] = Number(streaming[SHAPING[at]])
}

/** The update of a partition of `scheme` under the settings `streaming` holds as they stand. */
export function createStreamingUpdate(streaming: WorldStreaming, scheme: TablePartition['scheme']) {
  const key = new Float64Array(KEY_LENGTH),
    last = new Float64Array(KEY_LENGTH),
    angles = new Float64Array(2)
  /** Whether the last frame was an update that may be skipped, whether it left no work, how many
   *  frames were seen, and the moves the last frame saw. */
  let known = false,
    quiet = false,
    counted = 0,
    movedAt = NaN
  /** The key of the settings `settings` and the camera at `eye`, looking along `axis`, heading `aim`,
   *  into `key`: the last frame's camera when none is given. */
  const write = (
    settings: WorldStreaming,
    eye?: ArrayLike<number>,
    axis?: ArrayLike<number>,
    aim?: ArrayLike<number>,
  ) => {
    const threeD = keyIn3D(settings, scheme)
    writeHead(key, settings, threeD)
    if (eye) writePose(key, HEAD, angles, settings, threeD, eye, axis ?? NO_AXIS, aim ?? NO_AXIS)
    else for (let at = HEAD; at < KEY_LENGTH; at++) key[at] = last[at]
  }
  return {
    /** Whether the update runs for the view at `eye` looking along the unit `axis`, heading `aim`
     *  on the ground (`aimOf`), all in the world's units, its frame and the page's sources having
     *  `moves` (`cellView.ts`, `SourceSet.moves`), unless a load is `blocked`: the key is kept as
     *  the frame's, a frame that may be skipped skipping the update while it holds the last one's. */
    due(
      eye: ArrayLike<number>,
      axis: ArrayLike<number> | undefined,
      aim: ArrayLike<number>,
      moves: number,
      blocked: boolean,
    ) {
      const every = streaming.forceUpdateFrames
      counted++
      const skippable =
        quiet &&
        !blocked &&
        !(every > 0 && counted % every === 0) &&
        streaming.updateOptimization &&
        (streaming.locationQuantization > 0 || streaming.rotationQuantization > 0)
      write(streaming, eye, axis, aim)
      let same = skippable && known && movedAt === moves
      for (let at = 0; same && at < KEY_LENGTH; at++) same = key[at] === last[at]
      last.set(key)
      movedAt = moves
      known = skippable
      return !same
    },
    /** Whether the sources under the settings `settings`, the camera at `eye` looking along the unit
     *  `axis`, heading `aim`, in the world — as the last frame stood when none is given —, are not
     *  what the last frame planned for: their key is not that frame's. Nothing kept. */
    stale(
      settings: WorldStreaming,
      eye?: ArrayLike<number>,
      axis?: ArrayLike<number>,
      aim?: ArrayLike<number>,
    ) {
      write(settings, eye, axis, aim)
      for (let at = 0; at < KEY_LENGTH; at++) if (key[at] !== last[at]) return true
      return false
    },
    /** The frame ends, leaving work (`busy`) or none: an update may be skipped from the next frame
     *  on once none is left. */
    end(busy: boolean) {
      quiet = !busy
    },
    /** The next frame's update runs, the view's wishes lost (`close`). */
    reset() {
      known = quiet = false
    },
  }
}
