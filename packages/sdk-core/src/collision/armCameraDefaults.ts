import { atLeast, nonNegativeSetting, numberSetting, rulesOf } from '../contracts/settingRules.ts'
import { CHARACTER_ARM_DEFAULTS, type ArmCameraSettings } from './armCameraSettings.ts'

/**
 *  A possessed avatar's arm (`Avatar.arm`) starts from
 *  them (`armOf`, in the core): an arm written after a `possess`, before the avatar family has come,
 *  is that avatar's. */
export const ARM_CAMERA_DEFAULTS: Readonly<ArmCameraSettings> = Object.freeze({
  ...CHARACTER_ARM_DEFAULTS,
  armLength: 3,
  armFollowsLook: false,
})

/** The shortest sub-step of a lag, seconds: what the arm floors `armLagMaxTimeStep` to. */
const LEAST_LAG_STEP = 1 / 200

/**
 * What the LLM kit
 *  publishes of the arm (`ARM_CAMERA_SCHEMA`, printed by the shared rules' maker), and what a write
 *  of the arm is held to, a number past them refused by name (`ARM_CHECKS`, in the browser). */
export const ARM_CAMERA_RULES = /* @__PURE__ */ (() => {
  const d = ARM_CAMERA_DEFAULTS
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
