import type * as body from '../../../../sdk-core/src/collision/characterSettings.ts'
import type { CharacterArmSettings } from '../../camera/controls/characterArm.ts'
import type { CONTROL_SETTINGS } from './controls/controlsSettings.ts'

/** The character's settings of `world.controls`, kept like the others (`controls/controlsAccessors.ts`):
 *  the body's own, every default read from an adult human (`body.CharacterSettings`), the arm
 *  camera a camera seen from outside stands on (`CharacterArmSettings`), and the callbacks and the
 *  input the world reads, typed by the one table (`CONTROL_SETTINGS`). */
export interface CharacterSettings extends body.CharacterSettings, CharacterArmSettings {
  /** Character only: called on landing with the downward speed in m/s; `null` by default. */
  onLand: (typeof CONTROL_SETTINGS)['onLand']
  /** Character only: called when the body leaves the ground on a jump; `null` by default. */
  onJump: (typeof CONTROL_SETTINGS)['onJump']
  /**
   * Character only: what the game hands the body in place of the keys (`CharacterControlInput`:
   * `right`, `forward` along the head's yaw, `wishX`, `wishZ` along the world's axes, `up`,
   * `jump`, `crouch`), read at each update, the keys unread while it is set; `null` by default.
   * Setting it wakes a still world; written in place, it is read at the next frame.
   */
  input: (typeof CONTROL_SETTINGS)['input']
}
