import type {
  ArmCollision,
  ArmLag,
  ArmReach,
  ArmTurn,
} from '../../../../sdk-core/src/collision/springArmSettings.ts'

export { CHARACTER_ARM_DEFAULTS as ARM_DEFAULTS } from '../../../../sdk-core/src/collision/springArmSettings.ts'

/** The character's spring arm, the engine's one arm (`SpringArmSettings`): `world.controls.arm…`,
 *  at `ARM_DEFAULTS`, a first-person camera at the eye — its two fields whose default is not
 *  Unreal's declared again with the character's. */
export interface CharacterArmSettings extends ArmReach, ArmTurn, ArmCollision, ArmLag {
  /** Metres the camera stands behind the arm's origin, along its rotation (Unreal's
   *  `TargetArmLength`); 0, the character's default, is the eye itself, first person.
   *  @defaultValue 0 @unit metres */
  armLength: number
  /** Whether the arm turns as the player's look rather than as the body (Unreal's
   *  `bUsePawnControlRotation`); true for the character by default. @defaultValue true */
  armFollowsLook: boolean
}
