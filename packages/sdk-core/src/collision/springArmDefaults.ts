import { atLeast, numberSetting, rulesOf } from '../contracts/settingRules.ts'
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

/** The shortest sub-step of a lag, seconds: what the arm floors `armLagMaxTimeStep` to. */
const LEAST_LAG_STEP = 1 / 200

/** The bounds of the arm's numbers, at Unreal's defaults: lengths, the probe's radius and the lags'
 *  speeds and distance of at least zero (Unreal's `ClampMin` where it has one,
 *  `SpringArmComponent.h`), a lag's sub-step of at least `LEAST_LAG_STEP`. What the LLM kit
 *  publishes of the arm (`SPRING_ARM_SCHEMA`, printed by the shared rules' maker). */
export const SPRING_ARM_RULES = /* @__PURE__ */ (() => {
  const zero = atLeast(0),
    d = SPRING_ARM_DEFAULTS
  return rulesOf([
    numberSetting('armLength', d.armLength, zero),
    numberSetting('armProbeRadius', d.armProbeRadius, zero),
    numberSetting('armLagSpeed', d.armLagSpeed, zero),
    numberSetting('armLagMaxDistance', d.armLagMaxDistance, zero),
    numberSetting('armRotationLagSpeed', d.armRotationLagSpeed, zero),
    numberSetting('armLagMaxTimeStep', d.armLagMaxTimeStep, atLeast(LEAST_LAG_STEP)),
  ])
})()
