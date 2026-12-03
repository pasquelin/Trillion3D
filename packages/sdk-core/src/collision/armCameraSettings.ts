import type { CollisionChannel } from '../physics/body/engine.ts'
import type { Object3D } from '../world/object/object3d.ts'

/**
 * THE ARM CAMERA A CAMERA STANDS ON, for the character and for any avatar `world.controls.possess` takes
 * (`sdk-browser/src/modules/avatar/armCamera.ts`). The arm hangs from a pivot — the character's eye,
 * an avatar's body, a node (`armParent`) — moved by `armPivot` in that frame and by `armTargetOffset` in
 * the world: that is its origin. It turns as the look or as its parent, axis by axis (`armFollowsLook`, `armInherit…`), its
 * rotation lagging by `armRotationLagSpeed`; its origin lags by `armLagSpeed`, at most
 * `armLagMaxDistance` behind, in sub-steps of `armLagMaxTimeStep`. The camera stands `armLength`
 * back along that rotation from the lagged origin, moved by `armOffset` in the arm's frame. With
 * physics a sphere of `armProbeRadius` is swept in `armProbeChannel` from the origin to the camera,
 * through the avatar's own bodies — every one under its node —, and the camera stops where it meets
 * what answers `stop` to that channel: the module answers the sweep between two frames, so a frame
 * draws the clear share the last answer gave.
 * Lengths in metres, angles in radians, speeds per second, times in seconds. Its fields fall in
 * four categories: the camera's place (`ArmReach`), its turn (`ArmTurn`), its collision
 * (`ArmCollision`), its lag (`ArmLag`).
 */
export interface ArmCameraSettings extends ArmReach, ArmTurn, ArmCollision, ArmLag {}

/** Where the arm hangs and how far the camera stands. */
export interface ArmReach {
  /** Metres the camera stands behind the arm's origin, along its rotation;
   *  0 (the character's default) is the origin itself, first person.
   *  @defaultValue 3 @unit metres */
  armLength: number
  /** The camera moved off the arm's end in the arm's frame, `[right, up, back]` metres:
   *  `[0.5, 0, 0]` looks over the right shoulder; none by default.
   *  @defaultValue [0, 0, 0] @unit metres */
  armOffset: readonly [number, number, number]
  /** The arm's origin moved in the world, `[x, y, z]` metres, turning with nothing:
   *  an aim above the head that the arm does not swing; none by default.
   *  @defaultValue [0, 0, 0] @unit metres */
  armTargetOffset: readonly [number, number, number]
  /** Where the arm hangs, a point in its parent's frame, metres:
   *  `null` (the default) is the character's eye — lowered with a crouched body — or an avatar's
   *  body's origin; for a character, the frame is its feet turned by its yaw alone, so a point
   *  before the eyes stays there whatever the pitch, and lowers by as much as the eye on a crouch.
   *  @defaultValue null @unit metres */
  armPivot: readonly [number, number, number] | null
  /** The node the arm hangs from in place of the body: a bone of the character's model
   *  (`model.bone('head')`), a socket, any node, read where the frame draws it, after the
   *  animation; `null` (the default) is the body. A node seen in the world and taken out of it lets
   *  the arm fall back to the body; put back, it is hung from again.
   */
  armParent: Object3D | null
}

/** What the arm turns as. */
export interface ArmTurn {
  /** The arm's pitch, radians, negative looking down: a number holds it whatever is inherited —
   *  `-Math.PI / 3` is a top view the look still turns about the vertical —; `null` (the default)
   *  takes the pitch as `armInheritPitch` says.
   * @defaultValue null @unit radians */
  armPitch: number | null
  /** Whether the arm turns as the player's look rather than as its parent;
   * true for the character, false for an avatar by default.
   *  @defaultValue false */
  armFollowsLook: boolean
  /** Whether the arm takes its pitch from the look or its parent; false holds it level, or at
   * `armPitch`. True by default. @defaultValue true */
  armInheritPitch: boolean
  /** Whether the arm takes its yaw from the look or its parent; false holds it facing −z. True by
   * default. @defaultValue true */
  armInheritYaw: boolean
  /** Whether the arm takes its roll from the look or its parent; false holds it upright. True by
   * default. @defaultValue true */
  armInheritRoll: boolean
}

/** What stops the camera short of a wall. */
export interface ArmCollision {
  /** With physics: whether the arm shortens so that the camera stops short of what answers `stop`
   * to `armProbeChannel`; true by default. @defaultValue true */
  armCollision: boolean
  /** Radius of the sphere swept along the arm, metres: how far off a wall the camera stops; 0.12
   *  by default. @defaultValue 0.12 @unit metres */
  armProbeRadius: number
  /** The collision channel the arm's sphere is swept in: what answers it `stop` stops the camera;
   *  `'camera'` by default. @defaultValue "camera" */
  armProbeChannel: CollisionChannel
}

/** How the arm lags behind what it follows. */
export interface ArmLag {
  /** Whether the arm's origin lags behind its pivot, in first person too; turned on, it starts from
   *  where the arm stood the frame before. False by default. @defaultValue false */
  armLag: boolean
  /** With `armLag`: how fast the origin catches up, per second; 10 by default, 0 at once.
   *  @defaultValue 10 */
  armLagSpeed: number
  /** With `armLag`: farthest the origin lags behind its pivot, metres; 0 (the default) holds none.
   *  @defaultValue 0 @unit metres */
  armLagMaxDistance: number
  /** Whether the arm's rotation lags behind the look or its parent;
   * false by default. @defaultValue false */
  armRotationLag: boolean
  /** With `armRotationLag`: how fast the rotation catches up, per second; 10 by default, 0 at once.
   *  @defaultValue 10 */
  armRotationLagSpeed: number
  /** Whether a long frame's lag is lived in sub-steps of at most `armLagMaxTimeStep`, each chasing a
   *  target that runs from where the lag held the arm to where it is wanted;
   * true by default. @defaultValue true */
  armLagSubstepping: boolean
  /** The longest sub-step of a lag, seconds, at least 1/200 at each write;
   *  1/60 by default.
   *  @defaultValue 0.016666666666666666 @unit seconds */
  armLagMaxTimeStep: number
  /** Whether a lagging arm draws, through the world's guides, its pivot in green, where its lag
   *  holds it in yellow and the line between, red while `armLagMaxDistance` holds it;
   * false by default. @defaultValue false */
  armDrawLagMarkers: boolean
}

/** The character's arm: the defaults (`ARM_CAMERA_DEFAULTS`, `armCameraDefaults.ts`), but of no length
 *  and turning as the look — a first-person camera at the eye. The table `world.controls.arm…` read before anything is written. */
export const CHARACTER_ARM_DEFAULTS: Readonly<ArmCameraSettings> = Object.freeze({
  armLength: 0,
  // Frozen: the arrays every arm starts from are never written in place.
  armOffset: Object.freeze([0, 0, 0] as const),
  armTargetOffset: Object.freeze([0, 0, 0] as const),
  armPivot: null,
  armParent: null,
  armPitch: null,
  armFollowsLook: true,
  armInheritPitch: true,
  armInheritYaw: true,
  armInheritRoll: true,
  armCollision: true,
  armProbeRadius: 0.12,
  armProbeChannel: 'camera',
  armLag: false,
  armLagSpeed: 10,
  armLagMaxDistance: 0,
  armRotationLag: false,
  armRotationLagSpeed: 10,
  armLagSubstepping: true,
  armLagMaxTimeStep: 1 / 60,
  armDrawLagMarkers: false,
})
