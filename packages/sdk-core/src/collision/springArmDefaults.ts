import { atLeast, nonNegativeSetting, numberSetting, rulesOf } from '../contracts/settingRules.ts'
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
 *  publishes of the arm (`SPRING_ARM_SCHEMA`, printed by the shared rules' maker), and what a write
 *  of the arm is held to, a number past them refused by name (`ARM_CHECKS`, in the browser). */
export const SPRING_ARM_RULES = /* @__PURE__ */ (() => {
  const d = SPRING_ARM_DEFAULTS
  return rulesOf({
    armLength: nonNegativeSetting('armLength', d.armLength),
    armProbeRadius: nonNegativeSetting('armProbeRadius', d.armProbeRadius),
    armLagSpeed: nonNegativeSetting('armLagSpeed', d.armLagSpeed),
    armLagMaxDistance: nonNegativeSetting('armLagMaxDistance', d.armLagMaxDistance),
    armRotationLagSpeed: nonNegativeSetting('armRotationLagSpeed', d.armRotationLagSpeed),
    armLagMaxTimeStep: {
      ...numberSetting('armLagMaxTimeStep', d.armLagMaxTimeStep, atLeast(LEAST_LAG_STEP)),
      takes: 'a finite number of seconds of at least 1/200',
    },
  })
})()
