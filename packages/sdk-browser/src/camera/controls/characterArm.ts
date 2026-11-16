import type {
  ArmCollision,
  ArmLag,
  ArmReach,
  ArmTurn,
} from '../../../../sdk-core/src/collision/armCameraSettings.ts'

export { CHARACTER_ARM_DEFAULTS as ARM_DEFAULTS } from '../../../../sdk-core/src/collision/armCameraSettings.ts'

export interface CharacterArmSettings extends ArmReach, ArmTurn, ArmCollision, ArmLag {
  /** Metres the camera stands behind the arm's origin, along its rotation; 0, the character's default, is the eye itself, first person.
   *  @defaultValue 0 @unit metres */
  armLength: number
  /** Whether the arm turns as the player's look rather than as the body; true for the character by default. @defaultValue true */
  armFollowsLook: boolean
}
