import { CHARACTER_ARM_DEFAULTS, type SpringArmSettings } from './springArmSettings.ts'

/** Unreal's `USpringArmComponent` defaults, in metres: an arm of 3 m turning as its parent, a
 *  probe of 12 cm in the camera channel, no lag, sub-steps of 1/60 s — the character's
 *  (`CHARACTER_ARM_DEFAULTS`) but for those two. A possessed pawn's arm (`Pawn.arm`) starts from
 *  them (`armOf`, in the core): an arm written after a `possess`, before the pawn family has come,
 *  is that pawn's. */
export const SPRING_ARM_DEFAULTS: Readonly<SpringArmSettings> = Object.freeze({
  ...CHARACTER_ARM_DEFAULTS,
  armLength: 3,
  armFollowsLook: false,
})
