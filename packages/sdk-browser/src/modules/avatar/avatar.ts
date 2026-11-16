import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { VehicleDriver } from '../../../../sdk-core/src/physics/vehicle/engine.ts'
import type { ArmCameraSettings } from '../../../../sdk-core/src/collision/armCameraSettings.ts'

/** The player's move a avatar the page drives hears (`Avatar.drive`): the keys — W/S or the up and down
 *  arrows `forward`, D/A or the side arrows `right`, Space `jump`, C `crouch`, the two as `up` — or
 *  the game's `world.controls.input` in their place. */
export interface AvatarInput {
  /** Ahead, -1 (back) to 1. */
  forward: number
  /** To the right, -1 (left) to 1. */
  right: number
  /** Upward, -1 to 1: Space rises, C sinks; the game's `up`, else its `jump` less its `crouch`. */
  up: number
  /** Space held, or the game's `jump`. */
  jump: boolean
  /** C held, or the game's `crouch`. */
  crouch: boolean
}

/**
 * WHAT THE PLAYER CAN TAKE IN HAND (`world.controls.possess`), Unreal's: a body the camera's
 * arm follows, and what hears the player's input — a vehicle's pedals and wheel, or a page's own
 * driver. A avatar with neither is a body the camera follows and the input leaves alone.
 */
export interface Avatar {
  /** The node the camera's arm hangs from and follows, where the frame draws it — a vehicle's
   *  body, a body of the physics, any node —; the arm's probe passes through its own body. */
  readonly body: Object3D
  /** What the keys drive as pedals and a wheel (`vehicle.car`, `vehicle.motorcycle`,
   *  `vehicle.tracked`, any `drive(input)`): W or the up arrow the accelerator, S or the down arrow
   *  the brake, D/A or the side arrows the wheel, Space the handbrake; the game's `input` drives it
   *  so — `forward` the accelerator and, below 0, the brake, `right` the wheel, `jump` the
   *  handbrake. It hears its keys each time they change, and all released when let go. */
  readonly vehicle?: VehicleDriver | null
  /** A avatar the page moves itself (a boat, a drone, a script): hears the player's move each frame
   *  the controls step, and the seconds it lived. */
  drive?(input: Readonly<AvatarInput>, delta: number): void
  /** The avatar's own arm camera, Unreal's arm component's settings (`ARM_CAMERA_DEFAULTS` for the
   *  ones it leaves out), read when it is first possessed; while it is, `world.controls.arm…` reads
   *  and writes it, and it is kept for the next time. */
  readonly arm?: Partial<ArmCameraSettings>
  /** Told when the player takes it (Unreal's `PossessedBy`). */
  onPossessed?(): void
  /** Told when the player lets it go (Unreal's `UnPossessed`). */
  onUnpossessed?(): void
}

/** What `world.controls.possess` takes: the engine's character (the `'character'` controls), or a
 *  avatar of the page's. */
export type AvatarTarget = 'character' | Avatar
