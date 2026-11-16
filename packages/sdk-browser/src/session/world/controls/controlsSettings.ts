/**
 * What `world.controls` keeps and drives: the settings it hands to every controller it makes,
 * and the shape of those controllers as it sees them.
 */
import { HEAD_DEFAULTS } from '../../../camera/controls/look.ts'
import { FLY_DEFAULTS } from '../../../camera/controls/flyControls.ts'
import { PIVOT_DEFAULTS } from '../../../camera/controls/pivot.ts'
import { ORBIT_DEFAULTS } from '../../../camera/controls/orbitControls.ts'
import { HUMAN_BODY } from '../../../../../sdk-core/src/collision/characterSettings.ts'
import { ARM_DEFAULTS } from '../../../camera/controls/characterArm.ts'
import type { CharacterControlInput } from '../../../camera/controls/characterGiven.ts'
import type { Vector3 } from '../../../../../sdk-core/src/world/math/vector3.ts'
import type { worldControls } from '../camera.ts'
import type { ArmControls } from '../../../modules/pawn/armControls.ts'

/** The limits and speeds the handle keeps for its controller, at the controllers' own defaults. */
export const CONTROL_SETTINGS = {
  ...PIVOT_DEFAULTS,
  ...ORBIT_DEFAULTS,
  movementSpeed: 1,
  ...HEAD_DEFAULTS,
  ...FLY_DEFAULTS,
  ...HUMAN_BODY,
  ...ARM_DEFAULTS,
  // The handle's own: whether a press sets the orbit's pivot to the point under the pointer (`pointerPivot.ts`).
  pivotAtPointer: false,
  // Whether the controller steps on the real seconds, `null` its kind's (`stepsRealTime`).
  realTime: null as boolean | null,
  onLand: null as ((impact: number) => void) | null,
  onJump: null as (() => void) | null,
  input: null as CharacterControlInput | null,
}
export type ControlSetting = keyof typeof CONTROL_SETTINGS

/** A controller as the world drives it: a pivot one carries a `target`, a steered one integrates
 *  over a delta in `update`, one on a spring arm advances and places its camera apart
 *  (`ArmControls`). */
export type Controller = NonNullable<ReturnType<typeof worldControls>> & {
  target?: Vector3
  update?: (delta?: number) => boolean
} & Partial<ArmControls>
